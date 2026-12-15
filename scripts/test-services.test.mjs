// scripts/test-services.mjs with a fake clock, fake `docker` and fake process table: nothing here
// touches the real Docker or the shared lease folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  COMPOSE_PROJECT,
  acquire,
  ensureReaper,
  holdServices,
  makeDocker,
  nextStep,
  readLeases,
  reaper,
  runWith,
  settings,
  withLock,
  writeLease,
} from './test-services.mjs';

const script = join(
  dirname(fileURLToPath(import.meta.url)),
  'test-services.mjs',
);
const scratch = [];
after(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
});
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'test-services-'));
  scratch.push(dir);
  return dir;
}
const MIN = 60_000;

/** A fake process table: pids in `live` are alive. */
function processes(...pids) {
  const live = new Set(pids);
  return { live, alive: (pid) => live.has(pid) };
}

/** A fake clock whose sleep moves time on instead of waiting. */
function clock(start = 1_000_000) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
}

/**
 * A fake `docker`: records every call; Docker is running when `state.docker`, the TipMe services
 * when `state.services`, and `state.others` lists other running containers.
 */
function fakeDocker(state = {}) {
  const s = { docker: true, services: true, others: [], ...state };
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    const line = args.join(' ');
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    if (cmd === 'open' || line.startsWith('desktop start')) {
      s.docker = true;
      return ok();
    }
    if (!s.docker) return { status: 1, stdout: '', stderr: 'not running' };
    if (line.startsWith('desktop stop')) {
      s.docker = false;
      return ok();
    }
    if (line.startsWith('info')) return ok('27.0.0');
    if (line.includes(' up ')) {
      s.services = true;
      return ok();
    }
    if (line.includes(' stop ')) {
      s.services = false;
      return ok();
    }
    if (line.includes(' ps ')) return ok(s.services ? 'a\nb\n' : '');
    if (line.startsWith('ps')) {
      const names = [
        ...(s.services ? ['tipme-postgres-1', 'tipme-redis-1'] : []),
        ...s.others,
      ];
      return ok(names.map((n) => `${n}\n`).join(''));
    }
    return { status: 1, stdout: '', stderr: `unexpected ${line}` };
  };
  return { s, calls, exec };
}

const localEnv = (extra = {}) => ({ HOME: '/home/x', ...extra });

// ---------------------------------------------------------------- settings

test('settings: on by default for the local compose services, with 10 and 30 minute idles', () => {
  const got = settings(localEnv());
  assert.equal(got.auto, true);
  assert.equal(got.idleMs, 10 * MIN);
  assert.equal(got.dockerIdleMs, 30 * MIN);
  assert.equal(got.dir, '/home/x/.cache/tipme/test-services');
});

test('settings: does nothing on CI, when turned off, or when the services are not the local ones', () => {
  assert.equal(settings(localEnv({ CI: 'true' })).auto, false);
  assert.equal(settings(localEnv({ CI: '1' })).auto, false);
  assert.equal(settings(localEnv({ TIPME_SERVICES_AUTO: '0' })).auto, false);
  assert.equal(
    settings(
      localEnv({ DATABASE_URL: 'postgres://u:p@db.example.com:5432/tipme' }),
    ).auto,
    false,
  );
  assert.equal(
    settings(localEnv({ DATABASE_URL: 'postgres://u:p@127.0.0.1:6543/x' }))
      .auto,
    false,
  );
  assert.equal(
    settings(localEnv({ REDIS_URL: 'redis://cache.example.com:6379' })).auto,
    false,
  );
  for (const env of [
    { CI: 'true' },
    { TIPME_SERVICES_AUTO: '0' },
    { DATABASE_URL: 'postgres://u:p@db.example.com/x' },
  ])
    assert.match(settings(localEnv(env)).reason, /\S/);
});

test('settings: local URLs, CI=false and the idle overrides keep it on', () => {
  const got = settings(
    localEnv({
      CI: 'false',
      DATABASE_URL:
        'postgres://tipme_local:pw@localhost:5432/tipme_local?sslmode=disable',
      REDIS_URL: 'redis://127.0.0.1:6379/3',
      TIPME_SERVICES_IDLE_MIN: '2.5',
      TIPME_DOCKER_IDLE_MIN: '0',
      TIPME_SERVICES_DIR: '/tmp/leases',
    }),
  );
  assert.equal(got.auto, true);
  assert.equal(got.idleMs, 2.5 * MIN);
  assert.equal(got.dockerIdleMs, 0);
  assert.equal(got.dir, '/tmp/leases');
});

test('settings: a bad idle value is refused rather than read as zero', () => {
  assert.throws(
    () => settings(localEnv({ TIPME_SERVICES_IDLE_MIN: 'soon' })),
    /TIPME_SERVICES_IDLE_MIN/,
  );
  assert.throws(
    () => settings(localEnv({ TIPME_DOCKER_IDLE_MIN: '-1' })),
    /TIPME_DOCKER_IDLE_MIN/,
  );
});

// ---------------------------------------------------------------- leases

test('leases: a lease whose processes are all dead is stale, ignored and removed', () => {
  const dir = tempDir();
  const ps = processes(10, 21);
  writeLease(dir, { pids: [10], command: 'live one', now: 1 });
  const stale = writeLease(dir, { pids: [11], command: 'dead one', now: 2 });
  // The wrapper was killed but the test it started still runs: still in use.
  writeLease(dir, { pids: [20, 21], command: 'orphaned child', now: 3 });
  const { live, stale: gone } = readLeases(dir, ps);
  assert.deepEqual(live.map((l) => l.command).sort(), [
    'live one',
    'orphaned child',
  ]);
  assert.deepEqual(
    gone.map((l) => l.command),
    ['dead one'],
  );
  assert.equal(existsSync(stale), false);
  assert.equal(readdirSync(join(dir, 'leases')).length, 2);
});

test('leases: an unreadable lease file is treated as live until it is old', () => {
  const dir = tempDir();
  mkdirSync(join(dir, 'leases'), { recursive: true });
  writeFileSync(join(dir, 'leases', 'half-written'), '{"pi');
  const { live } = readLeases(dir, processes());
  assert.equal(live.length, 1);
});

// ---------------------------------------------------------------- lock

test('lock: a second holder waits until the first lets go', async () => {
  const dir = tempDir();
  const order = [];
  let release;
  const first = withLock(
    dir,
    () =>
      new Promise((done) => {
        order.push('first in');
        release = () => {
          order.push('first out');
          done();
        };
      }),
  );
  await new Promise((r) => setTimeout(r, 20));
  const second = withLock(dir, () => order.push('second in'), {
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 10))),
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(order, ['first in']);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ['first in', 'first out', 'second in']);
  assert.equal(existsSync(join(dir, 'lock')), false);
});

test('lock: a lock left by a dead process is broken; a live one times out', async () => {
  const dir = tempDir();
  mkdirSync(join(dir, 'lock'), { recursive: true });
  writeFileSync(join(dir, 'lock', 'owner'), JSON.stringify({ pid: 99, at: 0 }));
  const c = clock();
  assert.equal(
    await withLock(dir, () => 'got it', { ...processes(), ...c }),
    'got it',
  );

  mkdirSync(join(dir, 'lock'), { recursive: true });
  writeFileSync(
    join(dir, 'lock', 'owner'),
    JSON.stringify({ pid: 98, at: c.now() }),
  );
  await assert.rejects(
    withLock(dir, () => 'never', { ...processes(98), ...c, timeoutMs: 5000 }),
    /lock/,
  );
});

test('lock: the lock is let go when the work throws', async () => {
  const dir = tempDir();
  await assert.rejects(
    withLock(dir, () => {
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal(existsSync(join(dir, 'lock')), false);
});

// ---------------------------------------------------------------- grace timing

test('nextStep: waits out the idle grace, stops the services, then waits for the Docker idle', () => {
  const base = { idleMs: 10 * MIN, dockerIdleMs: 30 * MIN };
  assert.equal(
    nextStep({ ...base, live: 2, now: 0, idleSince: null, stopped: false })
      .action,
    'busy',
  );
  assert.deepEqual(
    nextStep({ ...base, live: 0, now: 5, idleSince: null, stopped: false }),
    { action: 'wait', idleSince: 5 },
  );
  assert.equal(
    nextStep({
      ...base,
      live: 0,
      now: 10 * MIN - 1,
      idleSince: 0,
      stopped: false,
    }).action,
    'wait',
  );
  assert.equal(
    nextStep({ ...base, live: 0, now: 10 * MIN, idleSince: 0, stopped: false })
      .action,
    'stop-services',
  );
  assert.equal(
    nextStep({ ...base, live: 0, now: 29 * MIN, idleSince: 0, stopped: true })
      .action,
    'wait',
  );
  assert.equal(
    nextStep({ ...base, live: 0, now: 30 * MIN, idleSince: 0, stopped: true })
      .action,
    'quit-docker',
  );
  assert.equal(
    nextStep({
      ...base,
      dockerIdleMs: 0,
      live: 0,
      now: 10 * MIN,
      idleSince: 0,
      stopped: true,
    }).action,
    'exit',
  );
});

// ---------------------------------------------------------------- docker

test('docker: uses the tipme compose project from any worktree, and stops gracefully, never kills', () => {
  const d = fakeDocker();
  const docker = makeDocker({
    exec: d.exec,
    root: '/repo/wt',
    platform: 'darwin',
  });
  docker.stopServices();
  const stop = d.calls.find((c) => c.includes(' stop '));
  assert.match(
    stop,
    new RegExp(
      `^docker compose -p ${COMPOSE_PROJECT} -f /repo/wt/docker-compose.yml stop -t \\d+ postgres redis$`,
    ),
  );
  assert.ok(!d.calls.some((c) => /\bkill\b|\brm\b|\bdown\b|--force/.test(c)));
});

test('docker: up starts Docker Desktop when it is not running, then only postgres and redis', async () => {
  const d = fakeDocker({ docker: false, services: false });
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  });
  await docker.up();
  assert.ok(d.calls.some((c) => c.startsWith('docker desktop start')));
  const up = d.calls.find((c) => c.includes(' up '));
  assert.match(up, / up -d .*--wait .*postgres redis$/);
  assert.ok(!up.includes('jaeger'));
  assert.equal(d.s.services, true);
});

test('docker: up leaves running services alone and never recreates containers', async () => {
  const d = fakeDocker();
  await makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  }).up();
  assert.ok(!d.calls.some((c) => c.includes(' up ')), d.calls.join('\n'));

  const cold = fakeDocker({ services: false });
  await makeDocker({
    exec: cold.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  }).up();
  assert.ok(
    cold.calls.find((c) => c.includes(' up ')).includes('--no-recreate'),
  );
});

test('docker: falls back to opening the app when the desktop command is missing', async () => {
  const d = fakeDocker({ docker: false });
  const exec = (cmd, args) =>
    args[0] === 'desktop'
      ? { status: 1, stdout: '', stderr: 'unknown command' }
      : d.exec(cmd, args);
  await makeDocker({ exec, root: '/r', platform: 'darwin', ...clock() }).up();
  assert.ok(d.calls.includes('open -a Docker'));
});

test('docker: up gives up with a clear message when Docker never answers', async () => {
  const exec = () => ({ status: 1, stdout: '', stderr: 'no' });
  await assert.rejects(
    makeDocker({ exec, root: '/r', platform: 'darwin', ...clock() }).up(),
    /Docker did not start/,
  );
});

test('docker: other running containers are reported, so Docker is left alone', () => {
  const d = fakeDocker({ services: false, others: ['someone-else'] });
  const docker = makeDocker({ exec: d.exec, root: '/r', platform: 'darwin' });
  assert.deepEqual(docker.runningContainers(), ['someone-else']);
});

// ---------------------------------------------------------------- reaper

/** Runs the reaper to its end with a fake clock; `onTick` may change leases or docker as time passes. */
async function runReaper({
  dir,
  d,
  ps,
  idleMin = 10,
  dockerIdleMin = 30,
  onTick,
}) {
  const c = clock(0);
  const sleep = async (ms) => {
    await c.sleep(ms);
    onTick?.(c.now());
  };
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...c,
  });
  await reaper({
    dir,
    docker,
    alive: ps.alive,
    now: c.now,
    sleep,
    idleMs: idleMin * MIN,
    dockerIdleMs: dockerIdleMin * MIN,
    pollMs: MIN,
    log: () => {},
  });
  return c.now();
}

test('reaper: stops the services only after the grace with no live lease, then quits Docker', async () => {
  const dir = tempDir();
  const d = fakeDocker();
  const ps = processes(5);
  writeLease(dir, { pids: [5], command: 'e2e', now: 0 });
  let stoppedAt;
  let quitAt;
  const end = await runReaper({
    dir,
    d,
    ps,
    onTick: (t) => {
      if (t === 3 * MIN) ps.live.delete(5); // the run ends at minute 3
      if (stoppedAt === undefined && !d.s.services) stoppedAt = t;
      if (quitAt === undefined && !d.s.docker) quitAt = t;
    },
  });
  assert.ok(
    stoppedAt >= 13 * MIN && stoppedAt <= 14 * MIN,
    `stopped at ${stoppedAt / MIN}`,
  );
  assert.equal(d.s.docker, false);
  assert.ok(end >= 33 * MIN, `ended at ${end / MIN}`);
  assert.ok(d.calls.some((c) => c.startsWith('docker desktop stop')));
  assert.ok(!d.calls.some((c) => c.includes('--force')));
});

test('reaper: a lease taken during the grace keeps the services up', async () => {
  const dir = tempDir();
  const d = fakeDocker();
  const ps = processes(7);
  let second;
  await runReaper({
    dir,
    d,
    ps,
    dockerIdleMin: 0,
    onTick: (t) => {
      if (t === 5 * MIN)
        second = writeLease(dir, { pids: [7], command: 'b', now: t });
      if (t === 40 * MIN) ps.live.delete(7);
      if (t < 50 * MIN)
        assert.equal(d.s.services, true, `stopped at ${t / MIN} min`);
    },
  });
  assert.ok(second);
  assert.equal(d.s.services, false);
  assert.equal(
    d.s.docker,
    true,
    'TIPME_DOCKER_IDLE_MIN=0 leaves Docker running',
  );
});

test('reaper: re-checks the leases under the lock before stopping', async () => {
  const dir = tempDir();
  const d = fakeDocker();
  const ps = processes(8);
  const c = clock(0);
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...c,
  });
  let raced = false;
  let stoppedAt;
  await reaper({
    dir,
    docker,
    alive: ps.alive,
    now: c.now,
    sleep: async (ms) => {
      await c.sleep(ms);
      if (c.now() === 20 * MIN) ps.live.delete(8);
      if (stoppedAt === undefined && !d.s.services) stoppedAt = c.now();
    },
    // An agent took a lease just before the reaper took the lock to stop.
    onLocked: () => {
      if (raced) return;
      raced = true;
      writeLease(dir, { pids: [8], command: 'late', now: c.now() });
    },
    idleMs: 10 * MIN,
    dockerIdleMs: 0,
    pollMs: MIN,
    log: () => {},
  });
  assert.ok(raced);
  assert.ok(stoppedAt >= 30 * MIN, `stopped at ${stoppedAt / MIN} min`);
});

test('reaper: leaves Docker running when something else is using it', async () => {
  const dir = tempDir();
  const d = fakeDocker({ others: ['owners-own-db'] });
  await runReaper({ dir, d, ps: processes() });
  assert.equal(d.s.services, false);
  assert.equal(d.s.docker, true);
  assert.ok(!d.calls.some((c) => c.startsWith('docker desktop stop')));
});

test('reaper: exits without stopping anything when Docker is already off', async () => {
  const dir = tempDir();
  const d = fakeDocker({ docker: false, services: false });
  await runReaper({ dir, d, ps: processes() });
  assert.ok(!d.calls.some((c) => c.includes(' stop ')));
});

test('ensureReaper: starts one reaper, not a second while the first lives', async () => {
  const dir = tempDir();
  const started = [];
  const ps = processes();
  const start = () => {
    const pid = 500 + started.length;
    started.push(pid);
    ps.live.add(pid);
    return pid;
  };
  await ensureReaper({ dir, start, alive: ps.alive });
  await ensureReaper({ dir, start, alive: ps.alive });
  assert.deepEqual(started, [500]);
  ps.live.delete(500);
  await ensureReaper({ dir, start, alive: ps.alive });
  assert.deepEqual(started, [500, 501]);
});

// ---------------------------------------------------------------- acquire / with / hold

test('acquire: writes the lease before starting the services, and starts the reaper', async () => {
  const dir = tempDir();
  const d = fakeDocker({ services: false });
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  });
  let reaperStarted = 0;
  const lease = await acquire({
    dir,
    pids: [process.pid],
    command: 'test',
    docker,
    alive: () => true,
    startReaper: () => {
      reaperStarted += 1;
      return 4242;
    },
  });
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 1);
  assert.equal(d.s.services, true);
  assert.equal(reaperStarted, 1);
  lease.release();
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 0);
});

test('with: on CI it only runs the command and passes its exit code through', () => {
  const run = spawnSync(
    process.execPath,
    [script, 'with', '--', process.execPath, '-e', 'process.exit(7)'],
    {
      env: {
        ...process.env,
        CI: 'true',
        TIPME_SERVICES_DIR: join(tempDir(), 'never'),
        PATH: '/nonexistent',
      },
      encoding: 'utf8',
    },
  );
  assert.equal(run.status, 7, run.stderr);
});

test('with: TIPME_SERVICES_AUTO=0 is the old behaviour (no Docker, no lease folder)', () => {
  const dir = join(tempDir(), 'never');
  const run = spawnSync(
    process.execPath,
    [script, 'with', '--', process.execPath, '-e', 'console.log("ran")'],
    {
      env: {
        ...process.env,
        CI: '',
        TIPME_SERVICES_AUTO: '0',
        TIPME_SERVICES_DIR: dir,
      },
      encoding: 'utf8',
    },
  );
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.trim(), 'ran');
  assert.equal(existsSync(dir), false);
});

test('with: holds a lease while the command runs and lets go after it fails', async () => {
  const dir = tempDir();
  const d = fakeDocker();
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  });
  const seen = [];
  const code = await runWith(
    [process.execPath, '-e', 'setTimeout(() => process.exit(3), 100)'],
    {
      dir,
      auto: true,
      docker,
      startReaper: () => 1,
      onSpawn: () =>
        seen.push(readLeases(dir, { alive: () => true }).live.length),
    },
  );
  assert.equal(code, 3);
  assert.deepEqual(seen, [1]);
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 0);
});

test('with: a command that cannot start exits 127 and lets go of its lease', async () => {
  const dir = tempDir();
  const d = fakeDocker();
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  });
  const code = await runWith(['/nonexistent/command'], {
    dir,
    auto: true,
    docker,
    startReaper: () => 1,
  });
  assert.equal(code, 127);
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 0);
});

test('with: lets go of its lease when the services cannot start', async () => {
  const dir = tempDir();
  const docker = {
    up: async () => {
      throw new Error('Docker did not start');
    },
  };
  await assert.rejects(
    runWith([process.execPath, '-e', ''], {
      dir,
      auto: true,
      docker,
      startReaper: () => 1,
    }),
    /Docker did not start/,
  );
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 0);
});

test('holdServices: no-op when off; otherwise a lease for this process until release', async () => {
  const dir = tempDir();
  const off = await holdServices({ env: { CI: 'true', HOME: dir } });
  off();
  assert.equal(existsSync(join(dir, '.cache')), false);

  const d = fakeDocker();
  const docker = makeDocker({
    exec: d.exec,
    root: '/r',
    platform: 'darwin',
    ...clock(),
  });
  const release = await holdServices({
    env: { HOME: '/x', TIPME_SERVICES_DIR: dir },
    docker,
    startReaper: () => 1,
  });
  const { live } = readLeases(dir, { alive: () => true });
  assert.equal(live.length, 1);
  assert.deepEqual(live[0].pids, [process.pid]);
  release();
  assert.equal(readLeases(dir, { alive: () => true }).live.length, 0);
});
