import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
// Node strips the types; this file imports nothing.
import { EMBED_V1_SRI } from '../../web/src/lib/embed/embed-version.ts';
import { forbiddenIn } from './forbidden.mjs';
import { assertWhatsNewSafe, assertWhatsNewShape } from './whats-new-page.mjs';

const content = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'content',
  'docs',
);
const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
const page = (slug) => readFileSync(join(content, `${slug}.mdx`), 'utf8');

export const PAGES = [
  'index',
  'quick-start',
  'build-with-ai',
  'errors',
  'reference/index',
  'guides/button-and-widget',
  'guides/tip-links-and-qr',
  'guides/api-keys',
  'guides/test-mode',
  'guides/checkouts',
  'guides/idempotency',
  'guides/webhooks',
  'guides/reading-tips',
  'guides/rate-limits',
  'guides/connect-with-tipme',
  'guides/app-fees',
  'guides/going-live',
  'whats-new',
];

for (const slug of PAGES) {
  test(`${slug} has a title and a description`, () => {
    const front = /^---\n([\s\S]*?)\n---/.exec(page(slug))?.[1] ?? '';
    assert.match(front, /^title: \S/m);
    assert.match(front, /^description: \S/m);
  });
}

// Open in production (owner, 22 Dec 2026: "remove 'Not open yet'"): the developer API, test mode,
// keys, checkouts, reads, webhooks, the button and tip links. These pages carry no not-open wording.
// Connect with TipMe is open there too (its token address answered 400, not 404, on 31 Dec 2026). App fees keep
// their callout; What's new is generated and says it with its own line.
export const OPEN_PAGES = PAGES.filter(
  (s) => s !== 'guides/app-fees' && s !== 'whats-new',
);

for (const slug of OPEN_PAGES) {
  test(`${slug} is open: no "Not open yet" or "Coming soon"`, () => {
    assert.doesNotMatch(page(slug), /not open yet|coming soon/i);
  });
}

test('only app fees say they are not open yet', () => {
  assert.match(page('guides/app-fees'), /<Callout title="Not open yet">/);
  for (const slug of ['errors', 'guides/rate-limits', 'index'])
    assert.doesNotMatch(
      page(slug),
      /Connect with TipMe isn['’]t open|When it opens/,
      slug,
    );
  const [today, coming] = page('index').split('## What is coming');
  assert.match(today, /\*\*Connect with TipMe\*\*/);
  assert.doesNotMatch(coming, /\*\*Connect with TipMe\*\*/);
});

// Step 7: ?amount= and ?src= are read by the tip page on main (packages/contracts/src/tip-link.ts,
// parseTipLink), so they are described with no callout.
test('tip links describe the link, the QR code, ?amount= and ?src=', () => {
  const text = page('guides/tip-links-and-qr');
  assert.match(text, /https:\/\/usetipme\.xyz\/@yourhandle/);
  assert.match(text, /My QR/);
  const [today, rest = ''] = text.split(
    '## A starting amount and a source tag',
  );
  assert.doesNotMatch(today, /\?amount=|\?src=/);
  assert.doesNotMatch(text, /<Callout/);
  assert.match(rest, /\?amount=5000&src=menu/);
  assert.match(rest, /src=qr/);
});

test('the button guide checks the origin and is not proof of payment', () => {
  const text = page('guides/button-and-widget');
  assert.doesNotMatch(text, /<Callout title="Not open yet">/);
  assert.doesNotMatch(text, /embed\.js|data-handle/);
  assert.match(text, /\/embed\/v1\.js/);
  assert.match(text, /event\.origin !== 'https:\/\/www\.usetipme\.xyz'/);
  assert.match(text, /not proof of payment/i);
  assert.match(text, /GET \/v1\/tips\/\{id\}/);
});

test('connect with TipMe describes PKCE, refresh rotation and revoking', () => {
  const text = page('guides/connect-with-tipme');
  assert.match(text, /code_challenge_method=S256/);
  assert.match(text, /grant_type=refresh_token/);
  assert.match(text, /\/oauth\/revoke/);
  assert.match(text, /app\.authorization\.revoked/);
  assert.match(text, /Bearer \$TIPME_ACCESS_TOKEN/);
  assert.doesNotMatch(text, /tm_cs_[A-Za-z0-9]|tm_ort_[A-Za-z0-9]/);
});

// Step 9: app fees are built, behind a "Not open yet" callout; the cap is TipMe's and never a number.
test('app fees are not open yet, name both errors and give no cap number', () => {
  const text = page('guides/app-fees');
  assert.match(text, /<Callout title="Not open yet">/);
  assert.match(text, /APP_FEE_UNAVAILABLE/);
  assert.match(text, /APP_FEE_TOO_HIGH/);
  assert.match(text, /set by TipMe/);
  assert.doesNotMatch(text, /cap (of|is) \d|\b10%/);
  // Withdrawing is built (owner, 21 Dec 2026: "move app fees like tip shares").
  assert.doesNotMatch(text, /Coming soon/);
  assert.match(text, /same withdrawal fee and the same smallest withdrawal/);
});

// The docs build with WHATS_NEW_FEED_URL set (the Deploy docs workflow) replaces the committed page
// with one made from the live feed, and writes public/whats-new-version.txt beside it. That page is
// whatever production holds (open or not, empty or not, PR numbers or not), so it is held only to
// the general rules; the committed copy is also checked word for word (review round 1, I1).
const feedBuilt = existsSync(
  join(content, '..', '..', 'public', 'whats-new-version.txt'),
);

test('What’s new has the page’s shape and nothing in it can run', async () => {
  const text = page('whats-new');
  assertWhatsNewShape(text);
  await assertWhatsNewSafe(text);
});

test(
  'the committed What’s new is the generated page: the not-open line, then the 18 Dec notes',
  { skip: feedBuilt && 'built from the live feed' },
  () => {
    const text = page('whats-new');
    assert.match(text, /Made by scripts\/whats-new\.mjs/);
    assert.match(text, /^<NotOpenYet \/>$/m);
    assert.match(text, /^## 18 December 2026$/m);
    assert.match(text, /^- \*\*Webhooks:\*\* /m);
    assert.match(text, /^- \*\*Balance:\*\* /m);
    // No PR numbers, no hand-written callouts.
    assert.doesNotMatch(text, /#5\d\d|<Callout/);
  },
);

test('the quick start uses a test key, never a live one', () => {
  const text = page('quick-start');
  assert.match(text, /tm_test_sk_/);
  assert.doesNotMatch(text, /tm_live_/);
});

test('no page names a provider, carries a badge or claims an approval', () => {
  for (const file of files(content)) {
    assert.deepEqual(
      forbiddenIn(readFileSync(file, 'utf8')),
      [],
      relative(content, file),
    );
  }
});

// A key-shaped value in a curl header trips secret scanners (gitleaks curl-auth-header) and teaches
// pasting keys into commands: examples read the key from an environment variable instead.
test('no example puts a key in an Authorization header', () => {
  for (const file of files(content)) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /Bearer\s+tm_/, relative(content, file));
  }
  assert.match(page('quick-start'), /Bearer \$TIPME_SECRET_KEY/);
});

// The bare domain redirects to www. A browser refuses the script across that redirect (no CORS
// header on it), and a message from our pages carries the www origin, so the samples must say www.
test('the tip button samples use the www address', () => {
  for (const name of ['guides/button-and-widget', 'quick-start']) {
    const text = page(name);
    assert.match(text, /https:\/\/www\.usetipme\.xyz\/embed\/v1\.js/, name);
    assert.doesNotMatch(text, /https:\/\/usetipme\.xyz\/embed\//, name);
    assert.doesNotMatch(text, /event\.origin !== 'https:\/\/usetipme/, name);
  }
  assert.equal(
    page('guides/button-and-widget').split(
      "event.origin !== 'https://www.usetipme.xyz'",
    ).length,
    3,
  );
});

// Fees, prices and minimums are TipMe's to change (some in Ops, without a release), so no page types
// one in. An amount beside "naira" or kobo as an example of the format is fine; these words are not.
test('no page types in a fee, a price or a minimum', () => {
  const amount = /₦\s?[\d,.]+/;
  for (const file of files(content)) {
    if (file.endsWith('whats-new.mdx')) continue;
    for (const line of readFileSync(file, 'utf8').split('\n'))
      for (const sentence of line.split(/(?<=[.;:])\s/))
        if (amount.test(sentence))
          assert.doesNotMatch(
            sentence,
            /\b(fee|price|minimum|smallest withdrawal|at least)\b/i,
            relative(content, file),
          );
  }
});

// The site is served from the root: /docs/guides/… is a 404.
test('every link to a page on this site is a page we have', () => {
  const known = new Set(PAGES.map((s) => `/${s.replace(/(^|\/)index$/, '')}`));
  for (const file of files(content)) {
    const text = readFileSync(file, 'utf8');
    for (const [, target] of text.matchAll(
      /(?:\]\(|href=")(\/[^)"#]*)(?:#[^)"]*)?[)"]/g,
    ))
      assert.ok(known.has(target), `${relative(content, file)}: ${target}`);
  }
});

// The script is frozen, so its hash is one value: the snippets work when copied from here.
test('the script samples carry the real integrity hash', () => {
  for (const [name, count] of [
    ['guides/button-and-widget', 2],
    ['quick-start', 1],
  ]) {
    const hashes = [...page(name).matchAll(/integrity="([^"]+)"/g)];
    assert.equal(hashes.length, count, name);
    for (const [, hash] of hashes) assert.equal(hash, EMBED_V1_SRI, name);
  }
});

// The dashboard has two looks while dashboard_redesign is switched on place by place, and this
// screen has a name in each. Both are given until the old look is gone.
test('the screen that makes the button is named as each dashboard names it', () => {
  for (const name of [
    'quick-start',
    'guides/button-and-widget',
    'guides/tip-links-and-qr',
  ])
    assert.match(
      page(name),
      /\*\*Developers → Button & links\*\* \(\*\*Tip button\*\*/,
      name,
    );
});

test('the first page lists what is open as open', () => {
  const [today, coming] = page('index').split('## What is coming');
  assert.match(today, /\(\/whats-new\)/);
  assert.match(today, /\(\/guides\/reading-tips\)/);
  assert.doesNotMatch(coming, /What's new/);
  assert.match(coming, /\(\/guides\/app-fees\)/);
});

test('Build with AI is in the menu after the quick start, and the front page leads to it', () => {
  const menu = JSON.parse(readFileSync(join(content, 'meta.json'), 'utf8'));
  assert.equal(
    menu.pages[menu.pages.indexOf('quick-start') + 1],
    'build-with-ai',
  );
  assert.match(
    page('index'),
    /<Card title="Build with AI" href="\/build-with-ai">/,
  );
});

// A site with a Content-Security-Policy needs three things allowed. The styles' hash is worked out
// from the frozen script itself, so the guide can't carry a wrong one.
test('the button guide says what a Content-Security-Policy must allow', () => {
  const script = readFileSync(
    join(content, '../../../web/public/embed/v1.js'),
    'utf8',
  );
  const [css] = /var CSS =[\s\S]*?;\n/.exec(script);
  const styles = new Function(`${css} return CSS;`)();
  const hash = createHash('sha256').update(styles).digest('base64');
  const text = page('guides/button-and-widget');
  assert.match(text, /^## If your site has a Content-Security-Policy$/m);
  assert.ok(text.includes(`style-src 'sha256-${hash}'`), hash);
  assert.match(text, /script-src https:\/\/www\.usetipme\.xyz/);
  assert.match(text, /frame-src https:\/\/www\.usetipme\.xyz/);
});

test('the checkout guide names the scope a key needs', () => {
  assert.match(page('guides/checkouts'), /`checkouts:write` scope/);
});
