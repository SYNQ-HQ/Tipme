import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  INDEXNOW_ENDPOINT,
  MAX_URLS,
  main,
  ping,
  retryDelay,
  sitemapUrls,
} from './indexnow-ping.mjs';

// IndexNow after a production deploy (docs/runbooks/indexnow.md). Every request goes through an
// injected fetch: no test ever reaches the site, api.indexnow.org or any search engine.
const SITE = 'https://www.usetipme.xyz';
const KEY = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://www.usetipme.xyz/</loc><changefreq>monthly</changefreq></url>
<url><loc>https://www.usetipme.xyz/for-creators</loc></url>
<url><loc>https://www.usetipme.xyz/pro</loc></url>
<url><loc>https://www.usetipme.xyz/careers</loc></url>
<url><loc>https://www.usetipme.xyz/careers/business-relationship-manager</loc></url>
</urlset>`;
const MARKETING = [
  `${SITE}/`,
  `${SITE}/for-creators`,
  `${SITE}/pro`,
  `${SITE}/careers`,
  `${SITE}/careers/business-relationship-manager`,
];

/**
 * A fake fetch: `routes` maps a URL to the answers it gives in turn (a Response, or an Error to
 * throw). Unknown URLs fail the test, so nothing can slip out to the real network.
 */
function fakeFetch(routes) {
  const calls = [];
  const queues = new Map(
    Object.entries(routes).map(([url, answers]) => [url, [...answers]]),
  );
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const queue = queues.get(String(url));
    assert.ok(queue, `unexpected request to ${url}`);
    assert.ok(queue.length, `no answer left for ${url}`);
    const answer = queue.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { fetchImpl, calls };
}

const text = (body, status = 200, headers = {}) =>
  new Response(body, { status, headers });
const keyFile = () =>
  text(KEY, 200, { 'content-type': 'text/plain; charset=utf-8' });
const sitemap = (xml = SITEMAP) =>
  text(xml, 200, { 'content-type': 'application/xml' });
const timeout = () =>
  Object.assign(new Error('The operation timed out.'), {
    name: 'TimeoutError',
  });

function quiet() {
  const lines = [];
  return { log: (line) => lines.push(line), lines };
}

const run = (routes, { env = {}, argv = ['--site', SITE], sleep } = {}) => {
  const { fetchImpl, calls } = fakeFetch(routes);
  const waits = [];
  const out = quiet();
  return main(
    argv,
    { INDEXNOW_KEY: KEY, ...env },
    {
      fetchImpl,
      sleep: sleep ?? (async (ms) => waits.push(ms)),
      log: out.log,
    },
  ).then((code) => ({ code, calls, waits, lines: out.lines }));
};

test('pings the shared IndexNow endpoint, which passes the URLs on to every engine that takes part', () => {
  assert.equal(INDEXNOW_ENDPOINT, 'https://api.indexnow.org/indexnow');
  assert.equal(MAX_URLS, 10_000);
});

test('the sitemap gives the URL list: https on the site itself only, each once', () => {
  assert.deepEqual(sitemapUrls(SITEMAP, SITE), MARKETING);
  const mixed = `<urlset>
    <url><loc> https://www.usetipme.xyz/pro </loc></url>
    <url><loc>https://www.usetipme.xyz/pro</loc></url>
    <url><loc>http://www.usetipme.xyz/careers</loc></url>
    <url><loc>https://usetipme.xyz/careers</loc></url>
    <url><loc>https://evil.example/</loc></url>
    <url><loc>https://www.usetipme.xyz.evil.example/</loc></url>
    <url><loc>not a url</loc></url>
    <url><loc>https://www.usetipme.xyz/a?x=1&amp;y=2</loc></url>
  </urlset>`;
  assert.deepEqual(sitemapUrls(mixed, SITE), [
    `${SITE}/pro`,
    `${SITE}/a?x=1&y=2`,
  ]);
  assert.deepEqual(sitemapUrls('<urlset></urlset>', SITE), []);
});

test('a deploy with indexing on pings the sitemap URLs with the key and where the key file lives', async () => {
  const { code, calls, lines } = await run({
    [`${SITE}/${KEY}.txt`]: [keyFile()],
    [`${SITE}/sitemap.xml`]: [sitemap()],
    [INDEXNOW_ENDPOINT]: [text('', 202)],
  });
  assert.equal(code, 0);
  assert.deepEqual(
    calls.map((c) => c.url),
    [`${SITE}/${KEY}.txt`, `${SITE}/sitemap.xml`, INDEXNOW_ENDPOINT],
  );
  const pingCall = calls[2];
  assert.equal(pingCall.init.method, 'POST');
  assert.equal(
    pingCall.init.headers['content-type'],
    'application/json; charset=utf-8',
  );
  assert.ok(pingCall.init.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(pingCall.init.body), {
    host: 'www.usetipme.xyz',
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: MARKETING,
  });
  // Every read of the site is bounded too, and follows no redirect (the key must be at its own URL).
  for (const call of calls.slice(0, 2)) {
    assert.ok(call.init.signal instanceof AbortSignal);
    assert.equal(call.init.redirect, 'manual');
  }
  assert.match(lines.join('\n'), /5 URLs/);
  assert.match(lines.join('\n'), /202/);
});

test('a trailing slash on the site address changes nothing', async () => {
  const { code, calls } = await run(
    {
      [`${SITE}/${KEY}.txt`]: [keyFile()],
      [`${SITE}/sitemap.xml`]: [sitemap()],
      [INDEXNOW_ENDPOINT]: [text('', 200)],
    },
    { argv: ['--site', `${SITE}/`] },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 3);
});

test('not set up (no key, an invalid key, no site): a notice, exit 0, and no request at all', async () => {
  for (const env of [
    { INDEXNOW_KEY: '' },
    { INDEXNOW_KEY: 'short' },
    { INDEXNOW_KEY: 'has_underscore_1234' },
  ]) {
    const { code, calls, lines } = await run({}, { env });
    assert.equal(code, 0, JSON.stringify(env));
    assert.equal(calls.length, 0);
    assert.match(lines.join('\n'), /::notice::IndexNow not set up/);
    // The key is public, but an invalid one is never echoed back.
    assert.doesNotMatch(lines.join('\n'), /has_underscore/);
  }
  const noSite = await run({}, { argv: ['--site', ''] });
  assert.equal(noSite.code, 0);
  assert.equal(noSite.calls.length, 0);
  assert.match(noSite.lines.join('\n'), /::notice::IndexNow not set up/);
});

test('a site address that is not a plain https origin is an error, before any request', async () => {
  for (const site of [
    'http://www.usetipme.xyz',
    'https://www.usetipme.xyz/path',
    'nonsense',
    'https://user:pw@www.usetipme.xyz',
  ]) {
    const { code, calls, lines } = await run({}, { argv: ['--site', site] });
    assert.equal(code, 1, site);
    assert.equal(calls.length, 0, site);
    assert.match(lines.join('\n'), /::error::IndexNow/);
  }
});

test('no key file on the site (indexing off, or this build has no key): a notice, exit 0, no ping', async () => {
  for (const answer of [
    text('<html>not found</html>', 404, { 'content-type': 'text/html' }),
    text('someotherkey123', 200),
    text('', 308, { location: 'https://elsewhere.example/' }),
  ]) {
    const { code, calls, lines } = await run({
      [`${SITE}/${KEY}.txt`]: [answer],
    });
    assert.equal(code, 0);
    assert.deepEqual(
      calls.map((c) => c.url),
      [`${SITE}/${KEY}.txt`],
    );
    assert.match(
      lines.join('\n'),
      /::notice::IndexNow skipped: the key file did not answer with the key/,
    );
    assert.match(
      lines.join('\n'),
      /indexing is off, the key is unset or wrong, or the launch gate is still on/,
    );
  }
});

test('an empty sitemap (nothing indexable) pings nothing', async () => {
  const { code, calls, lines } = await run({
    [`${SITE}/${KEY}.txt`]: [keyFile()],
    [`${SITE}/sitemap.xml`]: [sitemap('<urlset></urlset>')],
  });
  assert.equal(code, 0);
  assert.equal(calls.length, 2);
  assert.match(
    lines.join('\n'),
    /::notice::IndexNow skipped: the sitemap lists no URL/,
  );
});

test('the site cannot be read: a warning and exit 1, with no ping', async () => {
  const keyDown = await run({
    [`${SITE}/${KEY}.txt`]: [new TypeError('fetch failed')],
  });
  assert.equal(keyDown.code, 1);
  assert.equal(keyDown.calls.length, 1);
  const sitemapDown = await run({
    [`${SITE}/${KEY}.txt`]: [keyFile()],
    [`${SITE}/sitemap.xml`]: [text('oops', 503)],
  });
  assert.equal(sitemapDown.code, 1);
  assert.equal(sitemapDown.calls.length, 2);
  assert.match(sitemapDown.lines.join('\n'), /::warning::IndexNow/);
});

test('a busy or failing endpoint is tried once more after a pause; then it gives up with exit 1', async () => {
  for (const first of [
    text('', 500),
    text('', 503),
    text('', 429),
    new TypeError('fetch failed'),
    timeout(),
  ]) {
    const ok = await run({
      [`${SITE}/${KEY}.txt`]: [keyFile()],
      [`${SITE}/sitemap.xml`]: [sitemap()],
      [INDEXNOW_ENDPOINT]: [first, text('', 200)],
    });
    assert.equal(ok.code, 0);
    assert.equal(ok.calls.length, 4);
    assert.deepEqual(ok.waits, [2_000]);
  }
  const down = await run({
    [`${SITE}/${KEY}.txt`]: [keyFile()],
    [`${SITE}/sitemap.xml`]: [sitemap()],
    [INDEXNOW_ENDPOINT]: [text('', 503), text('', 503)],
  });
  assert.equal(down.code, 1);
  assert.equal(down.calls.length, 4, 'at most one retry');
  assert.match(down.lines.join('\n'), /::warning::IndexNow ping failed: .*503/);
});

test('a refusal (400, 403, 422) is final: no retry, exit 1, and what it means', async () => {
  for (const [status, meaning] of [
    [400, /bad request/i],
    [403, /key/i],
    [422, /host|key/i],
  ]) {
    const { code, calls, waits, lines } = await run({
      [`${SITE}/${KEY}.txt`]: [keyFile()],
      [`${SITE}/sitemap.xml`]: [sitemap()],
      [INDEXNOW_ENDPOINT]: [text('', status)],
    });
    assert.equal(code, 1, String(status));
    assert.equal(calls.length, 3, String(status));
    assert.deepEqual(waits, []);
    assert.match(lines.join('\n'), new RegExp(String(status)));
    assert.match(lines.join('\n'), meaning);
  }
});

test('Retry-After is honoured up to 30 s; anything else waits 2 s', () => {
  assert.equal(retryDelay(text('', 429, { 'retry-after': '5' })), 5_000);
  assert.equal(retryDelay(text('', 429, { 'retry-after': '0' })), 0);
  assert.equal(retryDelay(text('', 429, { 'retry-after': '600' })), 30_000);
  assert.equal(retryDelay(text('', 503, { 'retry-after': 'soon' })), 2_000);
  assert.equal(retryDelay(text('', 503)), 2_000);
  assert.equal(retryDelay(undefined), 2_000);
  const later = new Date(Date.now() + 10_000).toUTCString();
  const waited = retryDelay(text('', 429, { 'retry-after': later }));
  assert.ok(waited > 0 && waited <= 10_000, String(waited));
});

test('ping sends at most 10,000 URLs, the IndexNow limit', async () => {
  const many = Array.from({ length: 10_005 }, (_, i) => `${SITE}/p${i}`);
  const { fetchImpl, calls } = fakeFetch({
    [INDEXNOW_ENDPOINT]: [text('', 200)],
  });
  const result = await ping({
    site: SITE,
    key: KEY,
    urls: many,
    fetchImpl,
    sleep: async () => {},
  });
  assert.equal(result.ok, true);
  assert.equal(JSON.parse(calls[0].init.body).urlList.length, 10_000);
});

test('the run is summarised for the deploy page when GITHUB_STEP_SUMMARY is set', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'indexnow-'));
  const summary = join(dir, 'summary.md');
  const { code } = await run(
    {
      [`${SITE}/${KEY}.txt`]: [keyFile()],
      [`${SITE}/sitemap.xml`]: [sitemap()],
      [INDEXNOW_ENDPOINT]: [text('', 202)],
    },
    { env: { GITHUB_STEP_SUMMARY: summary } },
  );
  assert.equal(code, 0);
  assert.match(readFileSync(summary, 'utf8'), /IndexNow.*5 URLs.*202/);
});

test('ping waits for Retry-After before its one retry, and never longer than 30 s', async () => {
  for (const [header, expected] of [
    ['7', 7_000],
    ['600', 30_000],
  ]) {
    const { fetchImpl, calls } = fakeFetch({
      [INDEXNOW_ENDPOINT]: [
        text('', 429, { 'retry-after': header }),
        text('', 200),
      ],
    });
    const waits = [];
    const result = await ping({
      site: SITE,
      key: KEY,
      urls: MARKETING,
      fetchImpl,
      sleep: async (ms) => waits.push(ms),
    });
    assert.equal(result.ok, true);
    assert.equal(calls.length, 2);
    assert.deepEqual(waits, [expected], `Retry-After: ${header}`);
  }
});
