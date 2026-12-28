import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  symlinkSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { escapeMdx, renderWhatsNew } from '../lib/whats-new-render.mjs';
import { forbiddenIn } from './forbidden.mjs';
import { assertWhatsNewSafe, assertWhatsNewShape } from './whats-new-page.mjs';

// Public API step 13 (board W2): the What's new page made from the changelog feed at build time.
const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, '..', 'scripts', 'whats-new.mjs');
const V = 'a'.repeat(64);

const NOTES = [
  {
    number: 548,
    liveAt: '2026-12-18T13:20:00Z',
    text: 'Webhooks: each delivery now carries the whole object in `data.object`.',
  },
  {
    number: 555,
    liveAt: '2026-12-19T09:00:00Z',
    text: 'Button and links: tip links take `?amount=` and `?src=`.',
  },
  {
    number: 546,
    liveAt: '2026-12-18T22:30:00Z',
    text: 'Balance: `held` now also counts money on hold.',
  },
];

test('grouped by Lagos day, newest first, the area in bold', () => {
  const page = renderWhatsNew(NOTES, { apiOpen: true });
  assert.match(
    page,
    /^---\ntitle: What's new\ndescription: Changes for developers, newest first\. From TipMe’s own changelog\.\n---\n/,
  );
  // 22:30 UTC on 18 Dec is 23:30 in Lagos: still the 18th. Newest day first, newest note first.
  const order = [...page.matchAll(/^## (.+)$|^- \*\*([^*]+):\*\*/gm)].map(
    (m) => m[1] ?? m[2],
  );
  assert.deepEqual(order, [
    '19 December 2026',
    'Button and links',
    '18 December 2026',
    'Balance',
    'Webhooks',
  ]);
  assert.match(
    page,
    /^- \*\*Webhooks:\*\* each delivery now carries the whole object in `data\.object`\.$/m,
  );
  assert.doesNotMatch(page, /548|555|546/);
  assert.doesNotMatch(page, /NotOpenYet|NothingYet/);
});

test('the live API not open: the board’s line above the notes', () => {
  const page = renderWhatsNew(NOTES, { apiOpen: false });
  assert.ok(
    page.indexOf('<NotOpenYet />') < page.indexOf('## 19 December 2026'),
  );
});

// Entries already in the changelog may say only "None.": the feed keeps them, the page does not.
test('a note that says only that there is nothing is not printed', () => {
  const nothing = ['None.', 'n/a', '_None_'].map((text, i) => ({
    number: 900 + i,
    liveAt: '2026-12-20T09:00:00Z',
    text,
  }));
  const page = renderWhatsNew([...nothing, ...NOTES], { apiOpen: true });
  assert.equal(page, renderWhatsNew(NOTES, { apiOpen: true }));
  assert.match(renderWhatsNew(nothing, { apiOpen: true }), /<NothingYet \/>/);
});

test('no notes: the board’s empty state', () => {
  const page = renderWhatsNew([], { apiOpen: false });
  assert.match(page, /<NothingYet \/>/);
  assert.doesNotMatch(page, /^## /m);
});

test('a note can never run: expressions, tags, imports and images come out as text; code stays code', () => {
  const evil = [
    '{process.env.X}',
    '<script>alert(1)</script>',
    '<Callout title="x">hi</Callout>',
    "import x from 'y'",
    'export const a = 1',
    '![pixel](https://evil.example/p.png)',
    '[click](javascript:alert(1))',
    '[docs](https://evil.example/x)',
    'see https://evil.example/x',
    '\\{process.env.Y}',
    '&lt;b&gt;',
    'see www.evil.example/x',
  ];
  for (const text of evil) {
    const out = escapeMdx(text);
    // Every { } < > outside code has a backslash before it, and so does every backslash.
    assert.doesNotMatch(
      out.replace(/\\\\/g, ''),
      /(^|[^\\])[{}<>]/,
      `${text} → ${out}`,
    );
    assert.doesNotMatch(out, /^(import|export)\b/, text);
    assert.doesNotMatch(out, /(^|[^\\])!\[/, text);
    assert.doesNotMatch(out, /\]\((javascript|https:\/\/evil)/, text);
    // A bare address off the docs is code, never text GFM could turn into a link.
    assert.doesNotMatch(out, /(^|[^`\\])https:\/\/evil/, text);
  }
  assert.equal(
    escapeMdx('see https://evil.example/x now'),
    'see `https://evil.example/x` now',
  );
  assert.equal(escapeMdx('see www.evil.example'), 'see `www.evil.example`');
  assert.equal(escapeMdx('mail a@evil.example'), 'mail `a@evil.example`');
  assert.equal(
    escapeMdx('see https://docs.usetipme.xyz/errors'),
    'see [https://docs.usetipme.xyz/errors](https://docs.usetipme.xyz/errors)',
  );
  assert.equal(escapeMdx("import x from 'y'"), "&#105;mport x from 'y'");
  assert.equal(escapeMdx('export const a'), '&#101;xport const a');
  assert.equal(
    escapeMdx('`data.object` and `{id}`'),
    '`data.object` and `{id}`',
  );
  assert.equal(
    escapeMdx(
      'Read [the guide](https://docs.usetipme.xyz/guides/webhooks) or [errors](/errors).',
    ),
    'Read [the guide](https://docs.usetipme.xyz/guides/webhooks) or [errors](/errors).',
  );
  // A link off the docs keeps only its words.
  assert.equal(escapeMdx('[docs](https://evil.example/x)'), 'docs');
  assert.equal(escapeMdx('**bold** stays'), '**bold** stays');
});

// Review round 1 (I2): the same targets @tipme/contracts' developerLinkAllowed refuses. The target is
// checked as written, never cleaned afterwards, so none can come out protocol-relative.
// Review round 2 (N1): a bare docs address is written as an explicit link, so GFM never reads an
// escape after it as part of the address; trailing punctuation stays outside.
test('a bare docs address followed by a tag or punctuation still builds', async () => {
  assert.equal(
    escapeMdx('see https://docs.usetipme.xyz/<b>'),
    'see [https://docs.usetipme.xyz/](https://docs.usetipme.xyz/)\\<b\\>',
  );
  assert.equal(
    escapeMdx('Read https://docs.usetipme.xyz/errors.'),
    'Read [https://docs.usetipme.xyz/errors](https://docs.usetipme.xyz/errors).',
  );
  const page = renderWhatsNew(
    [
      {
        number: 3,
        liveAt: '2026-12-18T10:00:00Z',
        text: 'see https://docs.usetipme.xyz/<b>',
      },
    ],
    { apiOpen: true },
  );
  assertWhatsNewShape(page);
  await assertWhatsNewSafe(page);
});

// Review round 2: brackets of words are fine in the area; only a link or an address is refused.
test('an area may hold words in parentheses', () => {
  const page = renderWhatsNew(
    [
      {
        number: 4,
        liveAt: '2026-12-18T10:00:00Z',
        text: 'Webhooks (beta): retries back off.',
      },
    ],
    { apiOpen: true },
  );
  assert.match(page, /^- \*\*Webhooks \(beta\):\*\* retries back off\.$/m);
});

test('a note starting with a link has no area: a colon inside a link is not one', () => {
  const page = renderWhatsNew(
    [
      {
        number: 1,
        liveAt: '2026-12-18T10:00:00Z',
        text: 'See [errors](https://docs.usetipme.xyz/errors) now.',
      },
    ],
    { apiOpen: true },
  );
  // Nor is the colon of an address.
  assert.match(
    renderWhatsNew(
      [
        {
          number: 2,
          liveAt: '2026-12-18T10:00:00Z',
          text: 'see https://evil.example/x',
        },
      ],
      { apiOpen: true },
    ),
    /^- see `https:\/\/evil\.example\/x`$/m,
  );
  assert.match(
    page,
    /^- See \[errors\]\(https:\/\/docs\.usetipme\.xyz\/errors\) now\.$/m,
  );
});

test('a link target that could leave the docs keeps only its words', () => {
  for (const target of [
    '/(/evil.example/login',
    '/\\/evil.example',
    '/\\evil.example',
    '/</evil.example',
    '/>/evil.example/x',
    'https://docs.usetipme.xyz/\\/x',
    '/&#47;evil.example',
    '//evil.example',
  ]) {
    const out = escapeMdx(`see [the guide](${target}) now`);
    assert.doesNotMatch(out, /\]\(/, `${target} → ${out}`);
    assert.match(out, /^see the guide/, `${target} → ${out}`);
  }
  assert.equal(
    escapeMdx('[g](/guides/webhooks#retries)'),
    '[g](/guides/webhooks#retries)',
  );
  // A bare docs address with a backslash isn't left for GFM to link either.
  assert.equal(
    escapeMdx('see https://docs.usetipme.xyz/\\/x'),
    'see `https://docs.usetipme.xyz/\\/x`',
  );
});

const serve = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), 'whats-new-'));
  mkdirSync(join(dir, 'content', 'docs'), { recursive: true });
  mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'content/docs/whats-new.mdx'), 'COMMITTED');
  return dir;
}

const run = (env, dir) =>
  new Promise((resolve) => {
    // Its own process, as `pnpm build` runs it; async, so the stub in this process can answer.
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(cli)}); process.exit(await m.main(process.env, ${JSON.stringify(dir)}));`,
      ],
      { env: { PATH: process.env.PATH, ...env } },
    );
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, err }));
  });

const feedBody = { data: { entries: NOTES, version: V } };

test('with the feed URL set, the CLI writes the page and the version file', async (t) => {
  const server = await serve((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/changelog/developers')
      res.end(JSON.stringify(feedBody));
    else if (req.url === '/health/release')
      res.end(JSON.stringify({ data: { developerApi: false } }));
    else res.writeHead(404).end('{}');
  });
  t.after(() => server.close());
  const dir = workspace();
  const { code } = await run(
    {
      WHATS_NEW_FEED_URL: `http://127.0.0.1:${server.address().port}/v1/changelog/developers`,
    },
    dir,
  );
  assert.equal(code, 0);
  const page = readFileSync(join(dir, 'content/docs/whats-new.mdx'), 'utf8');
  assert.equal(page, renderWhatsNew(NOTES, { apiOpen: false }));
  assert.equal(
    readFileSync(join(dir, 'public/whats-new-version.txt'), 'utf8'),
    `${V}\n`,
  );
});

test('a feed answering 500, or the wrong shape, stops the build and leaves the page', async (t) => {
  for (const [status, body] of [
    [500, { error: { code: 'INTERNAL_ERROR' } }],
    [
      200,
      {
        data: {
          entries: [{ number: 1, liveAt: 'now', text: 'x' }],
          version: V,
        },
      },
    ],
    [200, { data: { entries: [], version: V, extra: 1 } }],
  ]) {
    const server = await serve((req, res) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    t.after(() => server.close());
    const dir = workspace();
    const { code, err } = await run(
      {
        WHATS_NEW_FEED_URL: `http://127.0.0.1:${server.address().port}/v1/changelog/developers`,
      },
      dir,
    );
    assert.equal(code, 1, JSON.stringify(body));
    assert.match(err, /could not read the feed/);
    assert.equal(
      readFileSync(join(dir, 'content/docs/whats-new.mdx'), 'utf8'),
      'COMMITTED',
    );
    assert.equal(existsSync(join(dir, 'public/whats-new-version.txt')), false);
  }
});

test('with no feed URL, nothing is fetched and the committed page stays', async () => {
  const dir = workspace();
  const { code } = await run({}, dir);
  assert.equal(code, 0);
  assert.equal(
    readFileSync(join(dir, 'content/docs/whats-new.mdx'), 'utf8'),
    'COMMITTED',
  );
  assert.equal(existsSync(join(dir, 'public/whats-new-version.txt')), false);
});

// Review round 1 (I1): at deploy time the page comes from the live feed, so the content tests hold it
// only to the general rules. Pages built here from an empty feed, an open API and a note naming a PR
// pass them, and compile with nothing that can run.
test('pages built from an empty feed, an open API or a note naming a PR pass the deploy-time checks', async (t) => {
  const feeds = [
    [{ entries: [], version: V }, true],
    [{ entries: [], version: V }, false],
    [
      {
        entries: [
          {
            number: 560,
            liveAt: '2026-12-21T08:00:00Z',
            text: 'Payouts: see #512 and [errors](/errors); `{id}` stays code. Fixes #548!',
          },
          ...NOTES,
        ],
        version: V,
      },
      true,
    ],
    [{ entries: NOTES, version: V }, false],
  ];
  for (const [data, developerApi] of feeds) {
    const server = await serve((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/v1/changelog/developers')
        res.end(JSON.stringify({ data }));
      else res.end(JSON.stringify({ data: { developerApi } }));
    });
    t.after(() => server.close());
    const dir = workspace();
    const { code, err } = await run(
      {
        WHATS_NEW_FEED_URL: `http://127.0.0.1:${server.address().port}/v1/changelog/developers`,
      },
      dir,
    );
    assert.equal(code, 0, err);
    const page = readFileSync(join(dir, 'content/docs/whats-new.mdx'), 'utf8');
    assertWhatsNewShape(page);
    await assertWhatsNewSafe(page);
    assert.deepEqual(forbiddenIn(page), []);
    assert.equal(
      /<NotOpenYet \/>/.test(page),
      !developerApi && data.entries.length > 0,
    );
  }
});

test('the committed page passes the same checks', async () => {
  const page = readFileSync(
    join(here, '..', 'content', 'docs', 'whats-new.mdx'),
    'utf8',
  );
  assertWhatsNewShape(page);
  await assertWhatsNewSafe(page);
});

// Review round 1 (m1): run as a script from a path with a space, through a symlink (macOS /tmp is one),
// the CLI still runs: it says so, rather than silently doing nothing.
test('the CLI runs from a path with a space and through a symlink', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whats new '));
  const link = join(dir, 'docs app');
  symlinkSync(join(here, '..'), link);
  const out = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [join(link, 'scripts', 'whats-new.mjs')],
      { env: { PATH: process.env.PATH } },
    );
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.on('close', (code) => resolve({ code, text }));
  });
  assert.equal(out.code, 0);
  assert.match(out.text, /WHATS_NEW_FEED_URL not set/);
});
