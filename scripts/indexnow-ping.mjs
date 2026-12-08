#!/usr/bin/env node
// Tells search engines, through IndexNow, which of TipMe's pages a production deploy may have
// changed (docs/runbooks/indexnow.md).
//
//   node scripts/indexnow-ping.mjs --site https://www.<domain>
//
// Env: INDEXNOW_KEY (the same value baked into the website's image), GITHUB_STEP_SUMMARY (optional).
//
// 1. Reads <site>/<key>.txt. The website serves it only while indexing is on and its build has the
//    key (apps/web/src/lib/indexnow.ts), and only past the launch gate (before launch the gate
//    answers 200 with the coming-soon page, which is not the key). So this is both the "is indexing
//    on?" check and proof that the engines can verify the key. Not the key: a notice, nothing sent.
// 2. Reads <site>/sitemap.xml: the pages that may be indexed (marketing pages and open roles).
//    Only https URLs on the site's own host are kept. Profiles, business, giving, tip and studio
//    pages are noindex and never in the sitemap, so they are never sent.
// 3. POSTs them to the shared IndexNow endpoint, which passes them to every engine that takes part.
//    Each request has a 10 s timeout; a network error, timeout, 5xx or 429 is tried once more after
//    2 s (or Retry-After, at most 30 s); any other answer is final. Only counts and statuses are
//    printed: the URLs are public marketing pages and carry no personal data.
//
// Exits 0 when sent or when there is nothing to do (not set up, indexing off, empty sitemap), 1 on
// a failure. The deploy runs it with continue-on-error, so it can never make a deploy look failed.
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
/** The most URLs one IndexNow request may carry. */
export const MAX_URLS = 10_000;
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;
const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 2_000;
const MAX_RETRY_AFTER_MS = 30_000;

const REFUSALS = {
  400: 'bad request (the request was malformed)',
  403: 'key not valid (the key file was not found, or does not match the key)',
  422: 'URLs do not belong to the host, or the key does not match the protocol',
};

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The sitemap's <loc> values that are https URLs on the site's own host, each once, in order. */
export function sitemapUrls(xml, site) {
  const { host } = new URL(site);
  const urls = [];
  for (const [, raw] of String(xml).matchAll(/<loc>([\s\S]*?)<\/loc>/g)) {
    const value = raw
      .trim()
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
    let url;
    try {
      url = new URL(value);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.host !== host) continue;
    if (!urls.includes(url.href)) urls.push(url.href);
  }
  return urls;
}

/** How long to wait before the one retry: Retry-After (seconds or a date) up to 30 s, else 2 s. */
export function retryDelay(response) {
  const header = response?.headers?.get('retry-after');
  if (header) {
    if (/^\d+$/.test(header.trim()))
      return Math.min(Number(header.trim()) * 1000, MAX_RETRY_AFTER_MS);
    const at = Date.parse(header);
    if (!Number.isNaN(at))
      return Math.min(Math.max(at - Date.now(), 0), MAX_RETRY_AFTER_MS);
  }
  return RETRY_DELAY_MS;
}

const retryable = (status) => status === 429 || status >= 500;

/**
 * POSTs the URLs (at most 10,000) to IndexNow. Returns { ok, status, reason }: ok for 200 or 202.
 * At most one retry, and only for a network error, a timeout, a 5xx or a 429.
 */
export async function ping({
  site,
  key,
  urls,
  fetchImpl = fetch,
  sleep = wait,
  timeoutMs = TIMEOUT_MS,
}) {
  const origin = new URL(site).origin;
  const body = JSON.stringify({
    host: new URL(site).host,
    key,
    keyLocation: `${origin}/${key}.txt`,
    urlList: urls.slice(0, MAX_URLS),
  });
  let failure = { ok: false, status: undefined, reason: 'not sent' };
  let delay = RETRY_DELAY_MS;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) await sleep(delay);
    let response;
    try {
      response = await fetchImpl(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      failure = {
        ok: false,
        status: undefined,
        reason:
          error?.name === 'TimeoutError'
            ? `timed out after ${timeoutMs} ms`
            : 'network error',
      };
      delay = RETRY_DELAY_MS;
      continue;
    }
    await response.body?.cancel();
    if (response.status === 200 || response.status === 202)
      return { ok: true, status: response.status };
    failure = {
      ok: false,
      status: response.status,
      reason: `IndexNow answered ${response.status}${REFUSALS[response.status] ? `: ${REFUSALS[response.status]}` : ''}`,
    };
    if (!retryable(response.status)) return failure;
    delay = retryDelay(response);
  }
  return failure;
}

/** A plain https origin (a trailing slash is fine), or null. */
function siteOrigin(site) {
  let url;
  try {
    url = new URL(site);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.pathname !== '/' || url.search || url.hash) return null;
  return url.origin;
}

/** GET with a timeout and no redirects: { status, text } or throws. */
async function read(fetchImpl, url, timeoutMs) {
  const response = await fetchImpl(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    return { status: response.status, text: '' };
  }
  return { status: 200, text: await response.text() };
}

export async function main(
  argv = process.argv.slice(2),
  env = process.env,
  {
    fetchImpl = fetch,
    sleep = wait,
    log = (line) => console.log(line),
    timeoutMs = TIMEOUT_MS,
  } = {},
) {
  const report = (line) => {
    log(line);
    if (env.GITHUB_STEP_SUMMARY)
      appendFileSync(
        env.GITHUB_STEP_SUMMARY,
        `${line.replace(/^::\w+::/, '')}\n\n`,
      );
  };
  let site;
  try {
    ({
      values: { site },
    } = parseArgs({
      args: argv,
      options: { site: { type: 'string' } },
      strict: true,
    }));
  } catch (error) {
    report(`::error::IndexNow: ${error.message}`);
    return 1;
  }

  const key = env.INDEXNOW_KEY ?? '';
  if (!site || !KEY_PATTERN.test(key)) {
    report(
      `::notice::IndexNow not set up: ${!site ? '--site is empty' : 'INDEXNOW_KEY is missing or not 8 to 128 letters, digits or dashes'}, so nothing was sent (docs/runbooks/indexnow.md).`,
    );
    return 0;
  }
  const origin = siteOrigin(site);
  if (!origin) {
    report(
      '::error::IndexNow: --site must be a plain https origin such as https://www.example.com.',
    );
    return 1;
  }

  let keyFile;
  let sitemap;
  try {
    keyFile = await read(fetchImpl, `${origin}/${key}.txt`, timeoutMs);
    if (keyFile.status !== 200 || keyFile.text.trim() !== key) {
      report(
        `::notice::IndexNow skipped: the key file did not answer with the key (answered ${keyFile.status}): indexing is off, the key is unset or wrong, or the launch gate is still on.`,
      );
      return 0;
    }
    sitemap = await read(fetchImpl, `${origin}/sitemap.xml`, timeoutMs);
  } catch (error) {
    report(
      `::warning::IndexNow: could not read the site (${error?.name === 'TimeoutError' ? 'timed out' : 'network error'}); nothing was sent.`,
    );
    return 1;
  }
  if (sitemap.status !== 200) {
    report(
      `::warning::IndexNow: the sitemap answered ${sitemap.status}; nothing was sent.`,
    );
    return 1;
  }

  const urls = sitemapUrls(sitemap.text, origin);
  if (!urls.length) {
    report(
      '::notice::IndexNow skipped: the sitemap lists no URL on this site.',
    );
    return 0;
  }

  const result = await ping({
    site: origin,
    key,
    urls,
    fetchImpl,
    sleep,
    timeoutMs,
  });
  const count = Math.min(urls.length, MAX_URLS);
  if (result.ok) {
    report(
      `IndexNow: sent ${count} URLs from the sitemap (answered ${result.status}).`,
    );
    return 0;
  }
  report(
    `::warning::IndexNow ping failed: ${result.reason} (${count} URLs not sent).`,
  );
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  process.exitCode = await main();
