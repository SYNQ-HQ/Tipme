import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveCacheDir, trimTurboCache } from './trim-turbo-cache.mjs';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 9, 12);

function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'tipme-turbo-trim-'));
  const cache = join(root, '.turbo', 'cache');
  mkdirSync(cache, { recursive: true });
  return { root, cache };
}

// One turbo cache entry: the archive plus its meta and manifest, all last used `ageDays` ago.
function entry(cache, hash, { ageDays, bytes = 10, files } = {}) {
  const names = files ?? [
    `${hash}.tar.zst`,
    `${hash}-meta.json`,
    `${hash}-manifest.json`,
  ];
  for (const name of names) {
    const path = join(cache, name);
    writeFileSync(path, Buffer.alloc(name.endsWith('.tar.zst') ? bytes : 1));
    const when = new Date(NOW - ageDays * DAY);
    utimesSync(path, when, when);
  }
}

function run(cache, env = {}) {
  const lines = [];
  const errors = [];
  const result = trimTurboCache({
    env: { TURBO_CACHE_DIR: cache, ...env },
    now: NOW,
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
    const mb = 1024 * 1024;
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 1, bytes: 4 * mb });
    entry(cache, 'bbbbbbbbbbbbbbbb', { ageDays: 0.5, bytes: 4 * mb });
    entry(cache, 'cccccccccccccccc', { ageDays: 2, bytes: 4 * mb });
    entry(cache, 'dddddddddddddddd', { ageDays: 0.1, bytes: 4 * mb });
    // 16 MB in all; a 10 MB cap must drop the two oldest (c, then a).
    const { result } = run(cache, { TURBO_TRIM_MAX_GB: String(10 / 1024) });
    assert.deepEqual(
      [...new Set(left(cache).map((name) => name.slice(0, 16)))],
      ['bbbbbbbbbbbbbbbb', 'dddddddddddddddd'],
    );
    assert.equal(result.removedEntries, 2);
    assert.ok(result.keptBytes <= 10 * mb);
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
    for (const name of ['.DS_Store', 'README', 'notes-aaaaaaaaaaaaaaaa.txt']) {
      writeFileSync(join(cache, name), 'x');
      utimesSync(join(cache, name), old, old);
    }
    mkdirSync(join(cache, 'eeeeeeeeeeeeeeee'));
    symlinkSync(outside, join(cache, 'ffffffffffffffff.tar.zst'));
    entry(cache, 'aaaaaaaaaaaaaaaa', { ageDays: 30 });
    run(cache);
    assert.deepEqual(left(cache), [
      '.DS_Store',
      'README',
      'eeeeeeeeeeeeeeee',
      'ffffffffffffffff.tar.zst',
      'notes-aaaaaaaaaaaaaaaa.txt',
    ]);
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
