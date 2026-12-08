#!/usr/bin/env node
// Trims the local Turborepo cache, which turbo itself never shrinks. Every git worktree shares
// one cache at the main worktree's .turbo/cache, so it grows with every branch ever built (it
// once reached 53 GB). Runs at the end of the pre-push hook and as `pnpm cache:trim`.
//
// Policy: drop entries whose last use is older than TURBO_TRIM_DAYS (default 3), then, while the
// cache is still over TURBO_TRIM_MAX_GB (default 8, in GiB), drop the oldest entries first.
// An entry is every file of one hash (<hash>.tar.zst, <hash>-meta.json, <hash>-manifest.json,
// any other <hash>* file), removed together. Symlinks, folders and other files are never touched.
// Skipped on CI, where actions/cache restores and saves .turbo/cache. Always exits 0.
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const GIB = 1024 ** 3;
export const DEFAULT_DAYS = 3;
export const DEFAULT_MAX_GB = 8;

// Turbo names entries by a hex hash; anything after it starts with "." or "-".
const ENTRY_FILE = /^([0-9a-f]{16,64})(?=$|[.-])/;

function git(cwd, env, args) {
  return execFileSync('git', args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

// Mirrors turbo 2.x: TURBO_CACHE_DIR wins (relative to the repository root); otherwise a linked
// worktree uses the main worktree's .turbo/cache ("Using shared worktree cache at: ...").
export function resolveCacheDir({
  cwd = process.cwd(),
  env = process.env,
} = {}) {
  if (env.TURBO_CACHE_DIR && isAbsolute(env.TURBO_CACHE_DIR))
    return env.TURBO_CACHE_DIR;
  let top = cwd;
  try {
    top = git(cwd, env, ['rev-parse', '--show-toplevel']);
  } catch {
    // Not in a checkout: fall back to the current folder.
  }
  if (env.TURBO_CACHE_DIR) return resolve(top, env.TURBO_CACHE_DIR);
  let main = top;
  try {
    const common = git(cwd, env, [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
    ]);
    if (basename(common) === '.git') main = dirname(common);
  } catch {
    // Keep the current root.
  }
  return join(main, '.turbo', 'cache');
}

function readLimit(env, name, fallback, error) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isFinite(value) && value > 0) return value;
  error(
    `turbo cache trim: ignoring ${name}=${raw} (want a number above 0); using ${fallback}`,
  );
  return fallback;
}

// Groups the cache folder's regular files by hash. Nothing is followed through a symlink.
export function scanCache(dir) {
  const entries = new Map();
  for (const name of readdirSync(dir)) {
    const match = ENTRY_FILE.exec(name);
    if (!match) continue;
    const stat = lstatSync(join(dir, name));
    if (!stat.isFile()) continue;
    const hash = match[1];
    const found = entries.get(hash) ?? {
      hash,
      files: [],
      bytes: 0,
      lastUsed: 0,
    };
    found.files.push(name);
    found.bytes += stat.size;
    found.lastUsed = Math.max(found.lastUsed, stat.atimeMs, stat.mtimeMs);
    entries.set(hash, found);
  }
  return [...entries.values()];
}

// Pure policy: which entries go. Age first, then oldest-first until under the size cap.
export function planTrim(entries, { now, maxAgeMs, maxBytes }) {
  const byAge = [...entries].sort((a, b) => a.lastUsed - b.lastUsed);
  const remove = [];
  const keep = [];
  for (const entry of byAge)
    (now - entry.lastUsed > maxAgeMs ? remove : keep).push(entry);
  let total = keep.reduce((sum, entry) => sum + entry.bytes, 0);
  while (total > maxBytes && keep.length > 0) {
    const oldest = keep.shift();
    total -= oldest.bytes;
    remove.push(oldest);
  }
  return { remove, keep };
}

function formatBytes(bytes) {
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function trimTurboCache({
  cwd = process.cwd(),
  env = process.env,
  now = Date.now(),
  log = console.log,
  error = console.error,
} = {}) {
  const result = {
    removedEntries: 0,
    removedBytes: 0,
    keptEntries: 0,
    keptBytes: 0,
  };
  if (env.CI) {
    log('turbo cache trim: skipped on CI (actions/cache manages .turbo/cache)');
    return { ...result, skipped: 'CI' };
  }
  const dir = resolveCacheDir({ cwd, env });
  if (basename(dir) !== 'cache' || basename(dirname(dir)) !== '.turbo') {
    error(`turbo cache trim: refusing ${dir}: not a .turbo/cache folder`);
    return { ...result, refused: true };
  }
  let stat;
  try {
    stat = lstatSync(dir);
  } catch {
    log(`turbo cache trim: no cache at ${dir}; nothing to do`);
    return result;
  }
  if (!stat.isDirectory()) {
    error(
      `turbo cache trim: refusing ${dir}: not a real folder (symlink or file)`,
    );
    return { ...result, refused: true };
  }
  const days = readLimit(env, 'TURBO_TRIM_DAYS', DEFAULT_DAYS, error);
  const maxGb = readLimit(env, 'TURBO_TRIM_MAX_GB', DEFAULT_MAX_GB, error);
  const { remove, keep } = planTrim(scanCache(dir), {
    now,
    maxAgeMs: days * DAY_MS,
    maxBytes: maxGb * GIB,
  });
  for (const entry of remove) {
    let gone = true;
    for (const name of entry.files) {
      try {
        unlinkSync(join(dir, name));
      } catch (cause) {
        if (cause?.code === 'ENOENT') continue;
        gone = false;
        error(
          `turbo cache trim: could not remove ${name}: ${cause?.message ?? cause}`,
        );
      }
    }
    if (gone) {
      result.removedEntries += 1;
      result.removedBytes += entry.bytes;
    } else keep.push(entry);
  }
  result.keptEntries = keep.length;
  result.keptBytes = keep.reduce((sum, entry) => sum + entry.bytes, 0);
  log(
    `turbo cache trim: removed ${result.removedEntries} entries (${formatBytes(result.removedBytes)}), ` +
      `left ${result.keptEntries} entries (${formatBytes(result.keptBytes)}) in ${dir}`,
  );
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    trimTurboCache();
  } catch (cause) {
    console.error(`turbo cache trim: failed: ${cause?.message ?? cause}`);
  }
  process.exitCode = 0;
}
