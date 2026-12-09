#!/usr/bin/env node
// Trims the local Turborepo cache, which turbo itself never shrinks. Every git worktree shares
// one cache at the main worktree's .turbo/cache, so it grows with every branch ever built (it
// once reached 53 GB). Runs at the end of the pre-push hook and as `pnpm cache:trim`.
//
// Policy: drop entries whose last use is older than TURBO_TRIM_DAYS (default 3), then, while the
// cache is still over TURBO_TRIM_MAX_GB (default 8, in GiB), drop the oldest entries first.
// An entry is the files turbo writes for one hash (<hash>.tar.zst, <hash>-meta.json,
// <hash>-manifest.json and their .tmp files), removed together. Symlinks, folders and other files
// are never touched. Skipped on CI, where actions/cache restores and saves .turbo/cache. Always
// exits 0.
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, realpathSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DAY_MS = 24 * 60 * 60 * 1000;
const GIB = 1024 ** 3;
export const DEFAULT_DAYS = 3;
export const DEFAULT_MAX_GB = 8;
const MIN_DAYS = 1 / 24;
const MIN_GB = 1;

// The only names turbo 2.11.9 writes here (its format strings, and what is on disk): a 16-hex
// hash, then .tar.zst, -meta.json or -manifest.json, optionally as a temp file (".tmp" or
// ".<id>.tmp"). Anything else, however similar, is left alone.
const ENTRY_FILE =
  /^([0-9a-f]{16})(\.tar\.zst|-meta\.json|-manifest\.json)((?:\.[A-Za-z0-9_-]+)?\.tmp)?$/;
// Turbo needs the archive and the meta for a hit (the manifest is optional; a lone archive is a
// miss). The archive goes last, so a trim cut short never leaves meta without its archive
// claiming a usable entry, and what is left is still found and removed next time.
const ARCHIVE = /^[0-9a-f]{16}\.tar\.zst$/;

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

// Plain decimals only (no hex, exponents or padding), and never below `min`: a tiny limit would
// empty the cache other worktrees are building from.
function readLimit(env, name, fallback, min, error) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (/^(?:\d+\.?\d*|\.\d+)$/.test(raw) && Number(raw) >= min)
    return Number(raw);
  error(
    `turbo cache trim: ignoring ${name}=${raw} (want a decimal number of at least ${min.toFixed(3).replace(/\.?0+$/, '')}); using ${fallback}`,
  );
  return fallback;
}

// Groups the cache folder's regular files by hash. Nothing is followed through a symlink, and a
// file that vanishes after the listing (turbo renaming a temp file) is skipped.
export function scanCache(dir, { list = readdirSync } = {}) {
  const entries = new Map();
  for (const name of list(dir)) {
    const match = ENTRY_FILE.exec(name);
    if (!match) continue;
    let stat;
    try {
      stat = lstatSync(join(dir, name));
    } catch (cause) {
      if (cause?.code === 'ENOENT') continue;
      throw cause;
    }
    if (!stat.isFile()) continue;
    const hash = match[1];
    const found = entries.get(hash) ?? {
      hash,
      files: [],
      bytes: 0,
      lastUsed: 0,
    };
    found.files.push({ name, size: stat.size });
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
  let cut = 0;
  while (total > maxBytes && cut < keep.length) {
    total -= keep[cut].bytes;
    remove.push(keep[cut]);
    cut += 1;
  }
  return { remove, keep: keep.slice(cut) };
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
  unlink = unlinkSync,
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
  const dir = resolve(resolveCacheDir({ cwd, env }));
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
  // The folder itself, or any folder above it, being a symlink means trimming somewhere else.
  if (!stat.isDirectory() || realpathSync(dir) !== dir) {
    error(
      `turbo cache trim: refusing ${dir}: not a real folder (it or a parent is a symlink)`,
    );
    return { ...result, refused: true };
  }
  const days = readLimit(env, 'TURBO_TRIM_DAYS', DEFAULT_DAYS, MIN_DAYS, error);
  const maxGb = readLimit(
    env,
    'TURBO_TRIM_MAX_GB',
    DEFAULT_MAX_GB,
    MIN_GB,
    error,
  );
  const { remove, keep } = planTrim(scanCache(dir), {
    now,
    maxAgeMs: days * DAY_MS,
    maxBytes: maxGb * GIB,
  });
  for (const entry of remove) {
    const files = [...entry.files].sort(
      (a, b) => ARCHIVE.test(a.name) - ARCHIVE.test(b.name),
    );
    let leftBytes = 0;
    for (const { name, size } of files) {
      try {
        unlink(join(dir, name));
        result.removedBytes += size;
      } catch (cause) {
        if (cause?.code === 'ENOENT') continue;
        leftBytes += size;
        error(
          `turbo cache trim: could not remove ${name}: ${cause?.message ?? cause}`,
        );
      }
    }
    if (leftBytes === 0) result.removedEntries += 1;
    else keep.push({ ...entry, bytes: leftBytes });
  }
  result.keptEntries = keep.length;
  result.keptBytes = keep.reduce((sum, entry) => sum + entry.bytes, 0);
  log(
    `turbo cache trim: removed ${result.removedEntries} entries (${formatBytes(result.removedBytes)}), ` +
      `left ${result.keptEntries} entries (${formatBytes(result.keptBytes)}) in ${dir}`,
  );
  return result;
}

// Run as a command? Node loads the main module by its real path, so compare against the real path
// of argv[1] as a proper file URL (spaces, %, symlinks).
function isMain() {
  try {
    return (
      Boolean(process.argv[1]) &&
      import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
    );
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    trimTurboCache();
  } catch (cause) {
    console.error(`turbo cache trim: failed: ${cause?.message ?? cause}`);
  }
  process.exitCode = 0;
}
