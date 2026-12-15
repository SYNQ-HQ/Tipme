#!/usr/bin/env node
// Starts the local test services (Docker Desktop, then the compose `postgres` and `redis`) when a
// local test run needs them, and stops them once nobody has used them for a while, so they stop
// holding memory on a 16 GB Mac. Several agents share the same two containers, so it is built
// around leases: docs/runbooks/test-services.md.
//
//   node scripts/test-services.mjs status          what is running, who holds a lease
//   node scripts/test-services.mjs with -- <cmd>   start the services, run <cmd> under a lease
//   node scripts/test-services.mjs up              start the services (no lease; the reaper may
//                                                  stop them after the idle grace)
//   node scripts/test-services.mjs acquire [--pid N] / release <lease>
//   node scripts/test-services.mjs down            stop them now, only if no live lease
//
// A lease is a file in ~/.cache/tipme/test-services/leases naming the processes using the services;
// one whose processes are all dead is stale and removed (so a killed run never pins the services).
// One detached reaper per Mac watches the leases: after TIPME_SERVICES_IDLE_MIN (10) minutes with
// none it stops postgres and redis gracefully (`docker compose stop`, never kill/rm/down), and after
// TIPME_DOCKER_IDLE_MIN (30; 0 = never) it quits Docker Desktop, unless any other container runs.
// Every start/stop decision is made under one lock (an atomic mkdir), so two agents never race.
// Does nothing on CI, with TIPME_SERVICES_AUTO=0, or when DATABASE_URL/REDIS_URL point elsewhere.
import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { constants, homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = join(dirname(script), '..');
const MIN = 60_000;

/** The compose project the containers belong to (tipme-postgres-1), whatever worktree runs this. */
export const COMPOSE_PROJECT = 'tipme';
const SERVICES = ['postgres', 'redis'];
// Seconds `docker compose stop` waits for a clean shutdown (Postgres's image stops on SIGINT, a
// fast shutdown that takes seconds) before Docker would force it. Long, so it never comes to that.
const STOP_TIMEOUT_S = 120;
const DOCKER_START_MS = 3 * MIN;
// A lease file that cannot be read is someone writing it, unless it is older than this.
const UNREADABLE_GRACE_MS = MIN;
const LOCK_WAIT_MS = 10 * MIN;
const realSleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ------------------------------------------------------------------ settings

function truthy(value) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  return text !== '' && text !== '0' && text !== 'false';
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** True when `url` is unset or names this Mac on `port`: the compose services, not a remote one. */
export function isLocalUrl(url, port) {
  if (url === undefined || String(url).trim() === '') return true;
  try {
    const parsed = new URL(url);
    return (
      LOCAL_HOSTS.has(parsed.hostname) && Number(parsed.port || port) === port
    );
  } catch {
    return false;
  }
}

function minutes(env, name, fallback) {
  const text = env[name];
  if (text === undefined || String(text).trim() === '') return fallback * MIN;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(
      `${name} must be a number of minutes (0 or more), not "${text}".`,
    );
  return value * MIN;
}

/**
 * What this run should do. `auto` false means touch nothing (CI, turned off, or not the local
 * compose services), with `reason` saying why.
 */
export function settings(env = process.env) {
  const out = {
    auto: true,
    reason: '',
    idleMs: minutes(env, 'TIPME_SERVICES_IDLE_MIN', 10),
    dockerIdleMs: minutes(env, 'TIPME_DOCKER_IDLE_MIN', 30),
    pollMs: 30_000,
    dir:
      env.TIPME_SERVICES_DIR ||
      join(env.HOME || homedir(), '.cache/tipme/test-services'),
  };
  const off = (reason) => ({ ...out, auto: false, reason });
  if (truthy(env.CI)) return off('CI=true: CI brings its own services');
  if (String(env.TIPME_SERVICES_AUTO ?? '').trim() === '0')
    return off('TIPME_SERVICES_AUTO=0');
  if (!isLocalUrl(env.DATABASE_URL, 5432))
    return off(
      'DATABASE_URL is not the local compose Postgres (127.0.0.1:5432)',
    );
  if (!isLocalUrl(env.REDIS_URL, 6379))
    return off('REDIS_URL is not the local compose Redis (127.0.0.1:6379)');
  return out;
}

// ------------------------------------------------------------------ processes and leases

/** Whether a process exists. EPERM means it exists but is someone else's. */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

const leaseDir = (dir) => join(dir, 'leases');

function writeJson(path, value) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, path);
}

/** Writes a lease for `pids` and returns its path. */
export function writeLease(dir, { pids, command, now = Date.now() }) {
  mkdirSync(leaseDir(dir), { recursive: true });
  const id = `${pids[0]}-${Math.random().toString(36).slice(2, 10)}`;
  const path = join(leaseDir(dir), id);
  writeJson(path, { pids, command, startedAt: new Date(now).toISOString() });
  return path;
}

/** Adds a process (the command a wrapper started) to a lease, so the lease lives while it does. */
export function addLeasePid(path, pid) {
  const lease = JSON.parse(readFileSync(path, 'utf8'));
  writeJson(path, { ...lease, pids: [...lease.pids, pid] });
}

export function removeLease(path) {
  rmSync(path, { force: true });
}

/**
 * The leases in `dir`: `live` ones (any of their processes alive) and `stale` ones, which are
 * removed. A file that can't be read yet counts as live for a minute (it is being written).
 */
export function readLeases(dir, { alive = pidAlive, now = Date.now } = {}) {
  const live = [];
  const stale = [];
  let names = [];
  try {
    names = readdirSync(leaseDir(dir)).filter((name) => !name.endsWith('.tmp'));
  } catch {
    return { live, stale };
  }
  for (const name of names) {
    const path = join(leaseDir(dir), name);
    let lease;
    try {
      lease = { id: name, path, ...JSON.parse(readFileSync(path, 'utf8')) };
    } catch {
      let age = 0;
      try {
        age = now() - statSync(path).mtimeMs;
      } catch {
        continue;
      }
      if (age < UNREADABLE_GRACE_MS)
        live.push({ id: name, path, pids: [], command: '(being written)' });
      else rmSync(path, { force: true });
      continue;
    }
    if ((lease.pids ?? []).some((pid) => alive(pid))) live.push(lease);
    else {
      stale.push(lease);
      rmSync(path, { force: true });
    }
  }
  return { live, stale };
}

// ------------------------------------------------------------------ lock

/**
 * Runs `fn` holding the one lock for `dir` (an atomic mkdir, with the owner's pid inside). A lock
 * whose owner is dead is broken; waiting longer than `timeoutMs` for a live owner throws.
 */
export async function withLock(
  dir,
  fn,
  {
    alive = pidAlive,
    now = Date.now,
    sleep = realSleep,
    timeoutMs = LOCK_WAIT_MS,
  } = {},
) {
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, 'lock');
  const owner = join(lock, 'owner');
  const start = now();
  for (;;) {
    try {
      mkdirSync(lock);
      writeFileSync(owner, JSON.stringify({ pid: process.pid, at: now() }));
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    let holder;
    try {
      holder = JSON.parse(readFileSync(owner, 'utf8'));
    } catch {
      holder = undefined;
    }
    let lockAge = 0;
    try {
      lockAge = Date.now() - statSync(lock).mtimeMs;
    } catch {
      continue; // just let go: try again at once
    }
    // No owner file yet: someone is between mkdir and write, unless it has been that way a while.
    const dead = holder ? !alive(holder.pid) : lockAge > 10_000;
    if (dead) {
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (now() - start > timeoutMs)
      throw new Error(
        `timed out waiting for the test-services lock (${lock}), held by pid ${holder?.pid ?? 'unknown'}`,
      );
    await sleep(200);
  }
  try {
    return await fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ docker

function defaultExec(cmd, args, { timeout = 10 * MIN } = {}) {
  const run = spawnSync(cmd, args, { encoding: 'utf8', timeout });
  return {
    status: run.error ? 127 : run.status,
    stdout: run.stdout ?? '',
    stderr: run.stderr ?? String(run.error ?? ''),
  };
}

const lines = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** The Docker commands this tool uses, all through `exec` so tests can stand in for Docker. */
export function makeDocker({
  exec = defaultExec,
  root: repo = root,
  platform = process.platform,
  now = Date.now,
  sleep = realSleep,
} = {}) {
  // -p: a worktree's folder name would otherwise be the project, and its own empty containers.
  const compose = (args) =>
    exec('docker', [
      'compose',
      '-p',
      COMPOSE_PROJECT,
      '-f',
      join(repo, 'docker-compose.yml'),
      ...args,
    ]);
  const docker = {
    running: () =>
      exec('docker', ['info', '--format', '{{.ServerVersion}}']).status === 0,
    servicesUp: () => {
      const run = compose(['ps', '--status', 'running', '-q', ...SERVICES]);
      return run.status === 0 && lines(run.stdout).length === SERVICES.length;
    },
    /** Names of every running container, TipMe's included. */
    runningContainers: () => {
      const run = exec('docker', ['ps', '--format', '{{.Names}}']);
      if (run.status !== 0) throw new Error(`docker ps failed: ${run.stderr}`);
      return lines(run.stdout);
    },
    async startDocker() {
      if (platform === 'darwin') {
        // Docker Desktop's own CLI (4.37+); the app itself when that is missing.
        if (exec('docker', ['desktop', 'start', '--detach']).status !== 0)
          exec('open', ['-a', 'Docker']);
      }
      const start = now();
      while (!docker.running()) {
        if (now() - start > DOCKER_START_MS)
          throw new Error(
            'Docker did not start within 3 minutes. Start Docker Desktop by hand, or set TIPME_SERVICES_AUTO=0 to skip this step.',
          );
        await sleep(2000);
      }
    },
    async up() {
      if (!docker.running()) await docker.startDocker();
      // Running already: leave them be. `up` from a branch whose docker-compose.yml differs would
      // otherwise recreate the containers under another agent's run; --no-recreate guards the rest.
      if (docker.servicesUp()) return;
      const run = compose([
        'up',
        '-d',
        '--no-recreate',
        '--wait',
        '--wait-timeout',
        '180',
        ...SERVICES,
      ]);
      if (run.status !== 0)
        throw new Error(`docker compose up failed: ${run.stderr.trim()}`);
    },
    /** Graceful stop: SIGINT/SIGTERM and a long wait. Never kill, rm or down. */
    stopServices() {
      const run = compose(['stop', '-t', String(STOP_TIMEOUT_S), ...SERVICES]);
      if (run.status !== 0)
        throw new Error(`docker compose stop failed: ${run.stderr.trim()}`);
    },
    quitDocker() {
      if (platform !== 'darwin') return false;
      if (exec('docker', ['desktop', 'stop']).status === 0) return true;
      return exec('osascript', ['-e', 'quit app "Docker"']).status === 0;
    },
  };
  return docker;
}

// ------------------------------------------------------------------ reaper

/** The reaper's next move, from how many live leases there are and how long none have been. */
export function nextStep({
  live,
  now,
  idleSince,
  stopped,
  idleMs,
  dockerIdleMs,
}) {
  if (live > 0) return { action: 'busy' };
  const since = idleSince ?? now;
  const idle = now - since;
  if (!stopped)
    return {
      action: idle >= idleMs ? 'stop-services' : 'wait',
      idleSince: since,
    };
  if (dockerIdleMs <= 0) return { action: 'exit' };
  return {
    action: idle >= dockerIdleMs ? 'quit-docker' : 'wait',
    idleSince: since,
  };
}

/**
 * Watches the leases until it has stopped the services (and Docker, if set), then exits. Every
 * stop is decided again under the lock, after re-reading the leases.
 */
export async function reaper({
  dir,
  docker,
  alive = pidAlive,
  now = Date.now,
  sleep = realSleep,
  idleMs,
  dockerIdleMs,
  pollMs,
  log = console.log,
  onLocked,
}) {
  if (!docker.running()) {
    log('Docker is not running: nothing to stop.');
    return;
  }
  let idleSince = null;
  let stopped = false;
  const stillFree = () => {
    onLocked?.();
    return readLeases(dir, { alive, now }).live.length === 0;
  };
  for (;;) {
    const { live } = readLeases(dir, { alive, now });
    const step = nextStep({
      live: live.length,
      now: now(),
      idleSince,
      stopped,
      idleMs,
      dockerIdleMs,
    });
    if (step.action === 'busy') {
      idleSince = null;
      stopped = false;
    } else if (step.action === 'wait') {
      idleSince = step.idleSince;
    } else if (step.action === 'stop-services') {
      idleSince = step.idleSince;
      const done = await withLock(
        dir,
        () => {
          if (!stillFree()) return false;
          if (docker.running() && docker.servicesUp()) {
            log(
              `no lease for ${idleMs / MIN} min: stopping ${SERVICES.join(' and ')}`,
            );
            docker.stopServices();
            log('stopped');
          }
          return true;
        },
        { alive, now, sleep },
      );
      if (done) stopped = true;
      else idleSince = null;
    } else if (step.action === 'quit-docker') {
      const outcome = await withLock(
        dir,
        () => {
          if (!stillFree()) return 'busy';
          if (!docker.running()) return 'done';
          const others = docker.runningContainers();
          if (others.length) {
            log(
              `leaving Docker running: other containers are up (${others.join(', ')})`,
            );
            return 'done';
          }
          log(
            `no lease for ${dockerIdleMs / MIN} min and no container running: quitting Docker Desktop`,
          );
          if (!docker.quitDocker()) log('could not quit Docker Desktop');
          return 'done';
        },
        { alive, now, sleep },
      );
      if (outcome === 'done') return;
      idleSince = null;
      stopped = false;
    } else {
      return;
    }
    await sleep(pollMs);
  }
}

/** Starts the detached reaper, logging to the lease folder. Returns its pid. */
function startReaperProcess(dir) {
  const logPath = join(dir, 'reaper.log');
  try {
    if (statSync(logPath).size > 1_000_000) rmSync(logPath);
  } catch {
    // no log yet
  }
  const fd = openSync(logPath, 'a');
  const child = spawn(process.execPath, [script, 'reaper'], {
    detached: true,
    stdio: ['ignore', fd, fd],
    env: { ...process.env, TIPME_SERVICES_DIR: dir },
  });
  closeSync(fd);
  child.unref();
  return child.pid;
}

/** Starts the reaper unless one is already alive. */
export async function ensureReaper({
  dir,
  start = () => startReaperProcess(dir),
  alive = pidAlive,
}) {
  return withLock(
    dir,
    () => {
      const pidFile = join(dir, 'reaper.pid');
      let pid;
      try {
        pid = Number(readFileSync(pidFile, 'utf8'));
      } catch {
        pid = undefined;
      }
      if (pid && alive(pid)) return pid;
      const started = start();
      writeFileSync(pidFile, String(started));
      return started;
    },
    { alive },
  );
}

// ------------------------------------------------------------------ leases for runs

/**
 * Takes a lease for `pids`, then makes sure the services are up (both under the lock, so a reaper
 * cannot stop them in between), then makes sure a reaper is watching.
 */
export async function acquire({
  dir,
  pids,
  command,
  docker = makeDocker(),
  alive = pidAlive,
  startReaper,
}) {
  const path = await withLock(
    dir,
    async () => {
      const lease = writeLease(dir, { pids, command });
      try {
        await docker.up();
      } catch (error) {
        removeLease(lease);
        throw error;
      }
      return lease;
    },
    { alive },
  );
  await ensureReaper({
    dir,
    alive,
    ...(startReaper ? { start: startReaper } : {}),
  });
  return {
    path,
    addPid: (pid) => addLeasePid(path, pid),
    release: () => removeLease(path),
  };
}

function spawnAndWait(argv, onSpawn) {
  return new Promise((done) => {
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      for (const [signal, handler] of handlers) process.off(signal, handler);
      done(code);
    };
    const child = spawn(argv[0], argv.slice(1), { stdio: 'inherit' });
    // Ctrl-C reaches the whole process group, the command too: wait for it to finish. Other
    // signals (Playwright stopping a web server, `kill`) are passed on.
    const handlers = [
      ['SIGINT', () => {}],
      ['SIGTERM', () => child.kill('SIGTERM')],
      ['SIGHUP', () => child.kill('SIGHUP')],
    ];
    for (const [signal, handler] of handlers) process.on(signal, handler);
    child.on('error', (error) => {
      console.error(
        `test-services: could not run ${argv[0]}: ${error.message}`,
      );
      finish(127);
    });
    child.on('spawn', () => onSpawn?.(child));
    child.on('close', (code, signal) =>
      finish(signal ? 128 + (constants.signals[signal] ?? 0) : (code ?? 1)),
    );
  });
}

/**
 * Runs `argv` under a lease (or plainly, when `auto` is off) and returns its exit code. The lease
 * goes when the command ends, however it ends.
 */
export async function runWith(
  argv,
  { dir, auto, docker, alive, startReaper, onSpawn } = {},
) {
  if (!auto) return spawnAndWait(argv);
  const lease = await acquire({
    dir,
    pids: [process.pid],
    command: argv.join(' '),
    docker,
    alive,
    startReaper,
  });
  try {
    return await spawnAndWait(argv, (child) => {
      lease.addPid(child.pid);
      onSpawn?.(child);
    });
  } finally {
    lease.release();
  }
}

/**
 * For a script that needs the services for the rest of its life: starts them and holds a lease
 * for this process. Returns a release function (also run on exit; a killed process's lease is
 * stale anyway). A no-op when the tool is off.
 */
export async function holdServices({
  env = process.env,
  docker,
  startReaper,
} = {}) {
  const config = settings(env);
  if (!config.auto) return () => {};
  const lease = await acquire({
    dir: config.dir,
    pids: [process.pid],
    command: process.argv.slice(1).join(' '),
    docker: docker ?? makeDocker(),
    startReaper,
  });
  const release = () => {
    process.off('exit', release);
    lease.release();
  };
  process.on('exit', release);
  return release;
}

// ------------------------------------------------------------------ command line

function printStatus(config) {
  const say = (label, value) => console.log(`${label.padEnd(14)} ${value}`);
  say('auto', config.auto ? 'on' : `off (${config.reason})`);
  say(
    'idle',
    `services stop after ${config.idleMs / MIN} min with no lease; Docker Desktop quits after ${config.dockerIdleMs ? `${config.dockerIdleMs / MIN} min` : 'never (TIPME_DOCKER_IDLE_MIN=0)'}`,
  );
  say('lease folder', config.dir);
  const docker = makeDocker();
  const running = docker.running();
  say('docker', running ? 'running' : 'not running');
  if (running)
    say(
      'services',
      docker.servicesUp() ? 'postgres and redis up' : 'not both up',
    );
  const { live, stale } = readLeases(config.dir);
  say('leases', live.length ? '' : 'none');
  for (const lease of live)
    console.log(
      `  ${lease.id}  since ${lease.startedAt}  pids ${lease.pids.join(',')}  ${lease.command}`,
    );
  if (stale.length) say('removed', `${stale.length} stale lease(s)`);
  let reaperPid;
  try {
    reaperPid = Number(readFileSync(join(config.dir, 'reaper.pid'), 'utf8'));
  } catch {
    reaperPid = undefined;
  }
  say(
    'reaper',
    reaperPid && pidAlive(reaperPid) ? `pid ${reaperPid}` : 'not running',
  );
}

async function main(argv) {
  const [command, ...rest] = argv;
  const config = settings();
  const docker = makeDocker();
  const off = () => {
    console.error(`test-services: off (${config.reason}); doing nothing.`);
    return 0;
  };
  switch (command) {
    case 'status':
      printStatus(config);
      return 0;
    case 'with': {
      const at = rest.indexOf('--');
      const cmd = at >= 0 ? rest.slice(at + 1) : rest;
      if (cmd.length === 0)
        throw new Error('usage: test-services.mjs with -- <command…>');
      return runWith(cmd, { dir: config.dir, auto: config.auto, docker });
    }
    case 'up':
      if (!config.auto) return off();
      await withLock(config.dir, () => docker.up());
      await ensureReaper({ dir: config.dir });
      console.log('postgres and redis are up');
      return 0;
    case 'acquire': {
      if (!config.auto) return off();
      const at = rest.indexOf('--pid');
      const pid = at >= 0 ? Number(rest[at + 1]) : process.ppid;
      const lease = await acquire({
        dir: config.dir,
        pids: [pid],
        command: `acquire (pid ${pid})`,
        docker,
      });
      console.log(lease.path);
      return 0;
    }
    case 'release': {
      if (!rest[0])
        throw new Error('usage: test-services.mjs release <lease path or id>');
      const leases = resolve(leaseDir(config.dir));
      const path = resolve(leases, rest[0]);
      if (dirname(path) !== leases) throw new Error(`not a lease: ${rest[0]}`);
      removeLease(path);
      return 0;
    }
    case 'down':
      if (!config.auto) return off();
      return withLock(config.dir, () => {
        const { live } = readLeases(config.dir);
        if (live.length) {
          console.error(`not stopping: ${live.length} live lease(s):`);
          for (const lease of live)
            console.error(`  ${lease.id}  ${lease.command}`);
          return 1;
        }
        if (docker.running() && docker.servicesUp()) docker.stopServices();
        console.log('postgres and redis are stopped');
        return 0;
      });
    case 'reaper': {
      const stamp = () => new Date().toISOString();
      const pidFile = join(config.dir, 'reaper.pid');
      try {
        await reaper({
          dir: config.dir,
          docker,
          idleMs: config.idleMs,
          dockerIdleMs: config.dockerIdleMs,
          pollMs: config.pollMs,
          log: (line) => console.log(`${stamp()} [${process.pid}] ${line}`),
        });
      } finally {
        await withLock(config.dir, () => {
          try {
            if (Number(readFileSync(pidFile, 'utf8')) === process.pid)
              rmSync(pidFile);
          } catch {
            // already gone
          }
        });
      }
      return 0;
    }
    default:
      console.error(
        'usage: node scripts/test-services.mjs status | with -- <command…> | up | acquire [--pid N] | release <lease> | down',
      );
      return 2;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`test-services: ${error.message}`);
    process.exitCode = 1;
  }
}
