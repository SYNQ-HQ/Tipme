#!/usr/bin/env node
// Writes the What's new page from the changelog feed before `next build` (public API step 13).
//
//   WHATS_NEW_FEED_URL=https://api.usetipme.xyz/v1/changelog/developers node scripts/whats-new.mjs
//
// Unset (a local build, CI's test build): nothing is fetched and the committed page stays. Set (the
// Deploy docs workflow): the feed must answer within 10 s with the right shape, or this exits 1 and
// the build stops, so a deploy never ships an empty What's new by mistake. On success it writes
// content/docs/whats-new.mdx and public/whats-new-version.txt (the feed's version, which the hourly
// check compares with the live site's). The "not open yet" line follows the developer_api switch,
// read from the same API's public /health/release.
import { realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderWhatsNew } from '../lib/whats-new-render.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TIMEOUT_MS = 10_000;
const LIMIT = 1000;
const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** The feed's shape (developerFeedSchema in @tipme/contracts), checked by hand: no dependency. */
export function checkFeed(body) {
  const data = body?.data;
  if (!data || typeof data !== 'object') throw new Error('no data');
  const keys = Object.keys(data).sort().join(',');
  if (keys !== 'entries,version') throw new Error(`unexpected keys ${keys}`);
  if (!/^[0-9a-f]{64}$/.test(data.version)) throw new Error('bad version');
  if (!Array.isArray(data.entries) || data.entries.length > 100)
    throw new Error('bad entries');
  for (const e of data.entries) {
    const ok =
      e &&
      Object.keys(e).sort().join(',') === 'liveAt,number,text' &&
      Number.isInteger(e.number) &&
      e.number > 0 &&
      typeof e.liveAt === 'string' &&
      iso.test(e.liveAt) &&
      typeof e.text === 'string' &&
      Array.from(e.text).length >= 1 &&
      Array.from(e.text).length <= LIMIT;
    if (!ok) throw new Error('bad entry');
  }
  return data;
}

async function getJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

export async function main(env = process.env, dir = root) {
  const url = env.WHATS_NEW_FEED_URL;
  if (!url) {
    console.log(
      'whats-new: WHATS_NEW_FEED_URL not set; keeping the committed page.',
    );
    return 0;
  }
  try {
    const feed = checkFeed(await getJson(url));
    const release = await getJson(new URL('/health/release', url));
    const apiOpen = release?.data?.developerApi === true;
    writeFileSync(
      join(dir, 'content/docs/whats-new.mdx'),
      renderWhatsNew(feed.entries, { apiOpen }),
    );
    writeFileSync(
      join(dir, 'public/whats-new-version.txt'),
      `${feed.version}\n`,
    );
    console.log(
      `whats-new: ${feed.entries.length} entries, version ${feed.version.slice(0, 12)}, API ${apiOpen ? 'open' : 'not open'}.`,
    );
    return 0;
  } catch (error) {
    console.error(
      `whats-new: could not read the feed (${error.message}); stopping the build.`,
    );
    return 1;
  }
}

// Run as a script (not imported by a test): compare real paths, so a path with a space or `%`, or one
// through a symlink, still runs.
const isScript =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) ===
    realpathSync(fileURLToPath(import.meta.url));
if (isScript) process.exit(await main());
