import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  planTrim,
  resolveCacheDir,
  scanCache,
  trimTurboCache,
} from './trim-turbo-cache.mjs';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 9, 12);
const GIB = 1024 ** 3;
const SCRIPT = fileURLToPath(
  new URL('./trim-turbo-cache.mjs', import.meta.url),
);
const REPO = fileURLToPath(new URL('..', import.meta.url));

// Real paths: the trim refuses a cache reached through a symlink, and macOS's tmpdir is one.
function scratch() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tipme-turbo-trim-')));
  const cache = join(root, '.turbo', 'cache');
  mkdirSync(cache, { recursive: true });
  return { root, cache };
}

// One turbo cache entry: the archive plus its meta and manifest, all last used `ageDays` ago.
// `bytes` sets the archive's size; large sizes are sparse, so they cost no disk.
function entry(cache, hash, { ageDays, bytes = 10, files } = {}) {
  const names = files ?? [
    `${hash}.tar.zst`,
    `${hash}-meta.json`,
    `${hash}-manifest.json`,
  ];
  for (const name of names) {
    const path = join(cache, name);
    writeFileSync(path, Buffer.alloc(1));
    if (name.endsWith('.tar.zst')) truncateSync(path, bytes);
    const when = new Date(NOW - ageDays * DAY);
    utimesSync(path, when, when);
  }
}

function run(cache, env = {}, options = {}) {
  const lines = [];
  const errors = [];
  const result = trimTurboCache({
    env: { TURBO_CACHE_DIR: cache, ...env },
    now: NOW,
    ...options,
    log: (line) => lines.push(line),
    error: (line) => errors.push(line),
  });
  return { result, lines, errors };
}

const left = (cache) => readdirSync(cache).sort();

test('entries last used more than 3 days ago go; newer ones stay', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 10 });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 4 });
    entry(cache, 'cccccccccccccccc', { ageDays: 2 });
    const { result, lines } = run(cache);
    assert.deepEqual(left(cache), [
      'cccccccccccccccc-manifest.json',
      'cccccccccccccccc-meta.json',
      'cccccccccccccccc.tar.zst',
    ]);
    assert.equal(result.removedEntries, 2);
    assert.equal(result.keptEntries, 1);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /removed 2 entries/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('last use is the later of access and change time', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 10 });
    // Read yesterday (a cache hit), written ten days ago: still in use.
    const archive = join(cache, 'aaaaaaaaaaaaaaaa.tar.zst');
    utimesSync(archive, new Date(NOW - DAY), new Date(NOW - 10 * DAY));
    run(cache);
    assert.equal(left(cache).length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('TURBO_TRIM_DAYS overrides the age limit', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 2 });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 0.5 });
    run(cache, { TURBO_TRIM_DAYS: '1' });
    assert.deepEqual(
      left(cache).map((name) => name.slice(0, 16)),
      Array(3).fill('bbbbbbbbbbbbbbbb'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('over the size cap, the oldest entries go first until the total is under it', () => {
  const { root, cache } = scratch();
  try {
    const size = Math.floor(0.4 * GIB);
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 1, bytes: size });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 0.5, bytes: size });
    entry(cache, 'cccccccccccccccc', { ageDays: 2, bytes: size });
    entry(cache, 'dddddddddddddddd', { ageDays: 0.1, bytes: size });
    // 1.6 GB in all; a 1 GB cap must drop the two oldest (c, then a).
    const { result } = run(cache, { TURBO_TRIM_MAX_GB: '1' });
    assert.deepEqual(
      [...new Set(left(cache).map((name) => name.slice(0, 16)))],
      ['bbbbbbbbbbbbbbbb', 'dddddddddddddddd'],
    );
    assert.equal(result.removedEntries, 2);
    assert.ok(result.keptBytes <= GIB);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an entry goes whole: no meta, manifest or temp file is left behind', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', {
      ageDays: 10,
      files: [
        'aaaaaaaaaaaaaaaa.tar.zst',
        'aaaaaaaaaaaaaaaa-meta.json',
        'aaaaaaaaaaaaaaaa-manifest.json',
        'aaaaaaaaaaaaaaaa-manifest.json.tmp',
        'aaaaaaaaaaaaaaaa.tar.zst.a1b2c3.tmp',
        'aaaaaaaaaaaaaaaa-meta.json.a1b2c3.tmp',
      ],
    });
    // Only the archive is recent, so the whole entry is recent and stays whole.
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 10 });
    utimesSync(
      join(cache, 'bbbbbbbbbbbbbbbb.tar.zst'),
      new Date(NOW - DAY),
      new Date(NOW - DAY),
    );
    run(cache);
    assert.deepEqual(left(cache), [
      'bbbbbbbbbbbbbbbb-manifest.json',
      'bbbbbbbbbbbbbbbb-meta.json',
      'bbbbbbbbbbbbbbbb.tar.zst',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('files that are not cache entries, folders and symlinks are left alone', () => {
  const { root, cache } = scratch();
  try {
    const outside = join(root, 'precious.txt');
    writeFileSync(outside, 'keep me');
    const old = new Date(NOW - 30 * DAY);
    utimesSync(outside, old, old);
    // Lookalikes: a turbo hash followed by something turbo never writes.
    const lookalikes = [
      'aaaaaaaaaaaaaaaa-notes.txt',
      'aaaaaaaaaaaaaaaa.tar',
      'aaaaaaaaaaaaaaaa.tar.zst.bak',
      'aaaaaaaaaaaaaaaaa.tar.zst',
      'aaaaaaaaaaaaaaaa',
    ];
    for (const name of [
      '.DS_Store',
      'README',
      'notes-aaaaaaaaaaaaaaaa.txt',
      ...lookalikes,
    ]) {
      writeFileSync(join(cache, name), 'x');
      utimesSync(join(cache, name), old, old);
    }
    mkdirSync(join(cache, 'eeeeeeeeeeeeeeee'));
    symlinkSync(outside, join(cache, 'ffffffffffffffff.tar.zst'));
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    run(cache);
    assert.deepEqual(
      left(cache),
      [
        '.DS_Store',
        'README',
        'eeeeeeeeeeeeeeee',
        'ffffffffffffffff.tar.zst',
        'notes-aaaaaaaaaaaaaaaa.txt',
        ...lookalikes,
      ].sort(),
    );
    assert.ok(existsSync(outside));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('on CI it does nothing: actions/cache restores and saves .turbo/cache there', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    const { result, lines } = run(cache, { CI: 'true' });
    assert.equal(result.skipped, 'CI');
    assert.equal(left(cache).length, 3);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /skipped/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('it refuses a folder that is not .turbo/cache, or a cache folder that is a symlink', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    const wrong = join(root, 'cache');
    mkdirSync(wrong);
    entry(wrong, 'bbbbbbbbbbbbbbbb', { ageDays: 30 });
    const linked = join(root, 'elsewhere', '.turbo');
    mkdirSync(linked, { recursive: true });
    symlinkSync(cache, join(linked, 'cache'));
    for (const dir of [wrong, root, join(linked, 'cache')]) {
      const { result, errors } = run(dir);
      assert.equal(result.refused, true, dir);
      assert.equal(errors.length, 1, dir);
    }
    assert.equal(left(wrong).length, 3);
    assert.equal(left(cache).length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing cache folder is not an error', () => {
  const { root } = scratch();
  try {
    const { result, errors } = run(join(root, 'nope', '.turbo', 'cache'));
    assert.equal(result.removedEntries, 0);
    assert.deepEqual(errors, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bad limits fall back to the defaults with a warning', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 2 });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 5 });
    const { errors } = run(cache, {
      TURBO_TRIM_DAYS: 'soon',
      TURBO_TRIM_MAX_GB: '-1',
    });
    assert.equal(errors.length, 2);
    assert.equal(left(cache).length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('limits below an hour or 1 GB, and non-decimal numbers, fall back to the defaults', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 0.5 });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 5 });
    for (const env of [
      { TURBO_TRIM_DAYS: '0.01' },
      { TURBO_TRIM_DAYS: '0x10' },
      { TURBO_TRIM_DAYS: '1e-9' },
      { TURBO_TRIM_DAYS: '0' },
      { TURBO_TRIM_MAX_GB: '0.5' },
      { TURBO_TRIM_MAX_GB: '0x10' },
      { TURBO_TRIM_MAX_GB: ' 2' },
    ]) {
      const { errors } = run(cache, env);
      assert.equal(errors.length, 1, JSON.stringify(env));
      assert.match(errors[0], /ignoring/, JSON.stringify(env));
    }
    // a was used 12 hours ago: the 3-day default keeps it.
    assert.equal(left(cache).length, 3);
    // One hour and 1 GB are allowed, and so are decimals.
    for (const env of [
      { TURBO_TRIM_DAYS: String(1 / 24 + 0.001) },
      { TURBO_TRIM_MAX_GB: '1.5' },
    ]) {
      const { errors } = run(cache, env);
      assert.deepEqual(errors, [], JSON.stringify(env));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('in a linked worktree the cache is the main worktree’s .turbo/cache, as turbo resolves it', () => {
  // git answers with real paths, and macOS's tmpdir sits behind a symlink.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tipme-turbo-wt-')));
  try {
    const git = (cwd, ...args) =>
      execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
    const main = join(root, 'main');
    mkdirSync(main);
    git(main, 'init', '-q');
    git(
      main,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'init',
    );
    const linked = join(root, 'linked');
    git(main, 'worktree', 'add', '-q', linked);
    const env = { PATH: process.env.PATH, HOME: root };
    assert.equal(
      resolveCacheDir({ cwd: linked, env }),
      join(main, '.turbo', 'cache'),
    );
    assert.equal(
      resolveCacheDir({ cwd: main, env }),
      join(main, '.turbo', 'cache'),
    );
    // TURBO_CACHE_DIR wins, and a relative one is taken from the repository root.
    assert.equal(
      resolveCacheDir({
        cwd: linked,
        env: { ...env, TURBO_CACHE_DIR: 'x/.turbo/cache' },
      }),
      join(linked, 'x', '.turbo', 'cache'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the pre-push hook trims the cache last without ever blocking the push', async () => {
  const { readFileSync } = await import('node:fs');
  const hook = readFileSync(
    new URL('./hooks/pre-push', import.meta.url),
    'utf8',
  );
  const lines = hook.trim().split('\n');
  const at = lines.findIndex((line) =>
    line.includes('scripts/trim-turbo-cache.mjs'),
  );
  assert.ok(at > lines.findIndex((line) => line.includes('pnpm test:e2e')));
  assert.match(lines[at], /\|\| true\s*$/);
  const { scripts } = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  assert.equal(scripts['cache:trim'], 'node scripts/trim-turbo-cache.mjs');
});

test('the size cap removes the oldest first and stops as soon as the rest fits', () => {
  const entries = [
    { hash: 'b', bytes: 4, lastUsed: 2 },
    { hash: 'a', bytes: 4, lastUsed: 1 },
    { hash: 'c', bytes: 4, lastUsed: 3 },
  ];
  const { remove, keep } = planTrim(entries, {
    now: 4,
    maxAgeMs: 100,
    maxBytes: 5,
  });
  assert.deepEqual(
    remove.map((e) => e.hash),
    ['a', 'b'],
  );
  assert.deepEqual(
    keep.map((e) => e.hash),
    ['c'],
  );
});

test('a file that vanishes between listing and reading (turbo renaming a temp file) is skipped', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 10 });
    let listed = 0;
    const list = (dir) => {
      listed += 1;
      return [
        ...readdirSync(dir),
        'aaaaaaaaaaaaaaaa-manifest.json.tmp',
        'bbbbbbbbbbbbbbbb.tar.zst.x1.tmp',
      ];
    };
    const entries = scanCache(cache, { list });
    assert.equal(listed, 1);
    assert.deepEqual(
      entries.map((e) => [e.hash, e.files.length]),
      [['aaaaaaaaaaaaaaaa', 3]],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('meta, manifest and temp files go before the archive, which goes last', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', {
      ageDays: 10,
      files: [
        'aaaaaaaaaaaaaaaa.tar.zst',
        'aaaaaaaaaaaaaaaa-meta.json',
        'aaaaaaaaaaaaaaaa-manifest.json',
        'aaaaaaaaaaaaaaaa-manifest.json.tmp',
      ],
    });
    const order = [];
    run(
      cache,
      {},
      {
        unlink: (path) => {
          order.push(basename(path));
          rmSync(path);
        },
      },
    );
    assert.equal(order.length, 4);
    assert.equal(order.at(-1), 'aaaaaaaaaaaaaaaa.tar.zst');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a half-removed entry counts only what is left as kept', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 10, bytes: 10 });
    const { result, errors } = run(
      cache,
      {},
      {
        unlink: (path) => {
          if (path.endsWith('.tar.zst'))
            throw Object.assign(new Error('denied'), { code: 'EACCES' });
          rmSync(path);
        },
      },
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0], /could not remove aaaaaaaaaaaaaaaa\.tar\.zst/);
    assert.deepEqual(left(cache), ['aaaaaaaaaaaaaaaa.tar.zst']);
    assert.equal(result.removedEntries, 0);
    assert.equal(result.keptEntries, 1);
    assert.equal(result.keptBytes, 10);
    assert.equal(result.removedBytes, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('it refuses a cache reached through a symlinked parent, and normalises the path first', () => {
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    // The whole project folder behind a symlink.
    symlinkSync(root, join(root, 'alias'));
    // Only .turbo behind a symlink.
    mkdirSync(join(root, 'proj'));
    symlinkSync(join(root, '.turbo'), join(root, 'proj', '.turbo'));
    for (const dir of [
      join(root, 'alias', '.turbo', 'cache'),
      join(root, 'proj', '.turbo', 'cache'),
    ]) {
      const { result, errors } = run(dir);
      assert.equal(result.refused, true, dir);
      assert.equal(errors.length, 1, dir);
    }
    assert.equal(left(cache).length, 3);
    // A path that only resolves to .turbo/cache is accepted once normalised.
    const { result } = run(`${root}/x/../.turbo/cache/.`);
    assert.equal(result.refused, undefined);
    assert.equal(result.removedEntries, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('run as a command, it trims even from a path with a space or a % in it, or through a symlink', () => {
  const { root, cache } = scratch();
  try {
    const spaced = join(root, 'with space %41');
    mkdirSync(spaced);
    copyFileSync(SCRIPT, join(spaced, 'trim.mjs'));
    const linkDir = join(root, 'link dir');
    mkdirSync(linkDir);
    symlinkSync(SCRIPT, join(linkDir, 'trim.mjs'));
    for (const script of [
      join(spaced, 'trim.mjs'),
      join(linkDir, 'trim.mjs'),
    ]) {
      entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
      const ran = spawnSync(process.execPath, [script], {
        env: { PATH: process.env.PATH, TURBO_CACHE_DIR: cache },
        encoding: 'utf8',
      });
      assert.equal(ran.status, 0, script);
      assert.match(ran.stdout, /removed 1 entries/, script);
      assert.deepEqual(left(cache), [], script);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the hook’s trim line, run for real, trims and exits 0 even when the script is missing', async () => {
  const { readFileSync } = await import('node:fs');
  const hook = readFileSync(
    new URL('./hooks/pre-push', import.meta.url),
    'utf8',
  );
  const line = hook
    .split('\n')
    .find((text) => text.includes('scripts/trim-turbo-cache.mjs'));
  const { root, cache } = scratch();
  try {
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    const env = { PATH: process.env.PATH, TURBO_CACHE_DIR: cache };
    const ran = spawnSync('bash', ['-c', line], {
      cwd: REPO,
      env,
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0);
    assert.match(ran.stdout, /removed 1 entries/);
    assert.deepEqual(left(cache), []);
    // Where the script does not exist, the push still goes ahead.
    const missing = spawnSync('bash', ['-c', line], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.equal(missing.status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
