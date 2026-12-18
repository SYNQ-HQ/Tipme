import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { shareOrCopy } from '../src/lib/referral-share.ts';

// Dashboard → Referrals (spec 2026-12-08 §8): link, Copy, Share, QR and three counts for every
// account; a BRM also sees who they brought in. Never amounts, never flags.
// The panel is TSX: transpiled with the project's TypeScript into a cache folder inside the app (so
// `react` and `@tipme/ui` resolve as they do for the app), then rendered to HTML.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/referrals-dashboard-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
const transpile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
// The panel's one import beyond the design system is the shared date helper: transpiled beside it.
writeFileSync(
  new URL('referral-dates.mjs', out),
  transpile(
    readFileSync(
      new URL('../src/lib/referral-dates.ts', import.meta.url),
      'utf8',
    ),
  ),
);
writeFileSync(
  new URL('panel.mjs', out),
  transpile(
    readFileSync(
      new URL(
        '../src/app/dashboard/referrals/referrals-panel.tsx',
        import.meta.url,
      ),
      'utf8',
    ).replace("'@/lib/referral-dates'", "'./referral-dates.mjs'"),
  ),
);
const { ReferralsPanel } = await import(new URL('panel.mjs', out));
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');

const LINK = 'https://usetipme.xyz/r/K7M3PQ2';
const BASE = {
  code: 'K7M3PQ2',
  codeActive: true,
  link: LINK,
  counts: { signedUp: 3, pageLive: 2, firstTip: 4, qualified: 1 },
};
const html = (data) =>
  renderToStaticMarkup(
    createElement(ReferralsPanel, {
      data,
      status: '',
      onCopy: () => {},
      onShare: () => {},
      qr: createElement('div', { 'data-qr': '' }),
    }),
  );
const text = (markup) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('everyone sees their link, Copy, Share, the QR and four counts', () => {
  const markup = html(BASE);
  const words = text(markup);
  assert.ok(words.includes(LINK), words);
  assert.match(markup, /<button[^>]*>Copy link<\/button>/);
  assert.match(markup, /<button[^>]*>Share<\/button>/);
  assert.match(markup, /data-qr=""/);
  for (const [label, n] of [
    ['Signed up', 3],
    ['Page live', 2],
    ['First tip', 4],
    ['Qualified', 1],
  ])
    assert.match(words, new RegExp(`${label} ${n}\\b`));
  // In stage order, each a term with its count (First tip, owner 18 Dec 2026).
  assert.deepEqual(
    [...markup.matchAll(/<dt>([^<]+)<\/dt>/g)].map((m) => m[1]),
    ['Signed up', 'Page live', 'First tip', 'Qualified'],
  );
  assert.match(words, /First tip 4 Got their first tip/);
});

test('the people table shows only for a BRM, when the answer carries people', () => {
  // A person who isn't a BRM: the answer has no `people` key at all (Task 7's contract).
  assert.doesNotMatch(html(BASE), /<table/);
  assert.doesNotMatch(text(html(BASE)), /People you brought in|No one yet/);

  const markup = html({
    ...BASE,
    people: [
      {
        name: 'ada_bakes',
        kind: 'person',
        stage: 'qualified',
        signedUpAt: '2026-11-02T09:00:00.000Z',
        pageLiveAt: '2026-11-03T09:00:00.000Z',
        firstTipAt: '2026-11-10T09:00:00.000Z',
        qualifiedAt: '2026-11-20T09:00:00.000Z',
      },
      {
        name: 'Mama Put Ikeja',
        kind: 'business',
        stage: 'first_tip',
        signedUpAt: '2026-11-05T09:00:00.000Z',
        pageLiveAt: '2026-11-06T09:00:00.000Z',
        firstTipAt: '2026-11-08T09:00:00.000Z',
        qualifiedAt: null,
      },
      {
        name: null,
        kind: 'person',
        stage: 'signed_up',
        signedUpAt: '2026-11-07T09:00:00.000Z',
        pageLiveAt: null,
        firstTipAt: null,
        qualifiedAt: null,
      },
    ],
  });
  assert.match(markup, /<table/);
  // Each stage a column header, First tip between Page live and Qualified, and each cell labelled
  // for the stacked phone layout.
  assert.deepEqual(
    [...markup.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map((m) => m[1]),
    ['Name', 'Kind', 'Signed up', 'Page live', 'First tip', 'Qualified'],
  );
  assert.equal(markup.match(/data-label="First tip"/g)?.length, 3);
  const words = text(markup);
  assert.match(words, /People you brought in/);
  assert.match(
    words,
    /@ada_bakes Person 2 Nov 2026 3 Nov 2026 10 Nov 2026 20 Nov 2026/,
  );
  assert.match(
    words,
    /Mama Put Ikeja Business 5 Nov 2026 6 Nov 2026 8 Nov 2026 Not yet/,
  );
  assert.match(words, /No page yet Person 7 Nov 2026 Not yet Not yet Not yet/);
});

test('a BRM who has brought in no one yet is told so', () => {
  const words = text(html({ ...BASE, people: [] }));
  assert.match(words, /People you brought in/);
  assert.match(words, /No one yet/);
});

test('never an amount or a flag, whatever the answer holds', () => {
  // As if the API ever sent more than the contract: the page draws only what it names.
  const markup = html({
    ...BASE,
    grossMinor: '500000',
    flags: [{ kind: 'same_device' }],
    people: [
      {
        name: 'ada_bakes',
        kind: 'person',
        stage: 'qualified',
        signedUpAt: '2026-11-02T09:00:00.000Z',
        pageLiveAt: null,
        qualifiedAt: null,
        grossMinor: '500000',
        amountMinor: '250000',
        email: 'ada@example.com',
        flags: [{ kind: 'same_device' }, { kind: 'burst' }],
      },
    ],
  });
  const words = text(markup);
  for (const banned of [
    /₦/,
    /500000|250000|5,000|2,500/,
    /same.device|burst|flag/i,
    /ada@example\.com/,
  ])
    assert.doesNotMatch(markup + words, banned);
});

test('a switched-off link says so plainly, offers no Copy, Share or QR, and its counts still show', () => {
  const markup = html({ ...BASE, codeActive: false });
  const words = text(markup);
  assert.match(words, /Your link is switched off/);
  assert.match(words, /Signed up 3/);
  assert.doesNotMatch(markup, /<button[^>]*>Copy link<\/button>/);
  assert.doesNotMatch(markup, /<button[^>]*>Share<\/button>/);
  assert.doesNotMatch(markup, /data-qr=""/);
});

test('a switched-off link is muted and offers no Copy, Share or QR', () => {
  const off = html({ ...BASE, codeActive: false });
  assert.match(off, /<p class="referrals__url referrals__url--off">/);
  assert.doesNotMatch(off, />Copy link<|>Share<|data-qr=/);
  // The live link carries no off modifier.
  assert.doesNotMatch(html(BASE), /referrals__url--off/);
  const css = readFileSync(
    new URL('../src/app/dashboard/dashboard.css', import.meta.url),
    'utf8',
  );
  const rule = /\.referrals__url--off\s*{([^}]*)}/.exec(css)?.[1] ?? '';
  assert.match(rule, /color:\s*var\(--text-secondary\)/);
  assert.match(rule, /font-weight:\s*var\(--weight-quiet\)/);
  // The notice slip clears the header above it.
  assert.match(
    /\.referrals\s+\.tm-slip\s*{([^}]*)}/.exec(css)?.[1] ?? '',
    /margin-block-start:\s*var\(--space-3\)/,
  );
});

test('a person with no page reads "No page yet" on both screens', () => {
  const people = text(
    html({
      ...BASE,
      people: [
        {
          name: null,
          kind: 'person',
          stage: 'signed_up',
          signedUpAt: '2026-11-07T09:00:00.000Z',
          pageLiveAt: null,
          qualifiedAt: null,
        },
      ],
    }),
  );
  assert.match(people, /No page yet/);
  const opsFile = (name) =>
    readFileSync(
      new URL(`../src/app/ops/referrals/${name}`, import.meta.url),
      'utf8',
    );
  const opsFiles = [
    'page.tsx',
    'brms.tsx',
    'referrer-card.tsx',
    'flags.tsx',
    'rule.tsx',
    'ops-referrals-helpers.ts',
  ].map(opsFile);
  assert.match(
    opsFile('ops-referrals-helpers.ts'),
    /row\.name === null\s*\?\s*'No page yet'/,
  );
  for (const source of [
    ...opsFiles,
    readFileSync(
      new URL(
        '../src/app/dashboard/referrals/referrals-panel.tsx',
        import.meta.url,
      ),
      'utf8',
    ),
  ])
    assert.doesNotMatch(source, /Not set up yet/);
});

test('the Qualified hint names no amount and no count, only the milestone', () => {
  const words = text(html(BASE));
  assert.match(words, /Qualified 1 Reached the tipping milestone/);
  assert.doesNotMatch(words, /first tips|₦|\d+ tips/);
});

// ---- Share falls back to Copy ------------------------------------------------------------------

const clipboard = () => {
  const copied = [];
  return {
    copied,
    writeText: async (value) => {
      copied.push(value);
    },
  };
};

test('Share uses the phone’s share sheet when there is one', async () => {
  const shared = [];
  const board = clipboard();
  const answer = await shareOrCopy(LINK, {
    share: async (data) => {
      shared.push(data);
    },
    clipboard: board,
  });
  assert.equal(answer, 'shared');
  assert.deepEqual(shared, [{ url: LINK }]);
  assert.deepEqual(board.copied, []);
});

test('Share copies the link where there is no share sheet', async () => {
  const board = clipboard();
  assert.equal(await shareOrCopy(LINK, { clipboard: board }), 'copied');
  assert.deepEqual(board.copied, [LINK]);
});

test('Share closed by the person is not an error and copies nothing', async () => {
  const board = clipboard();
  const answer = await shareOrCopy(LINK, {
    share: async () => {
      throw Object.assign(new Error('closed'), { name: 'AbortError' });
    },
    clipboard: board,
  });
  assert.equal(answer, 'cancelled');
  assert.deepEqual(board.copied, []);
});

test('a share sheet that fails falls back to Copy; a blocked clipboard says so', async () => {
  const board = clipboard();
  assert.equal(
    await shareOrCopy(LINK, {
      share: async () => {
        throw new Error('NotAllowedError');
      },
      clipboard: board,
    }),
    'copied',
  );
  assert.deepEqual(board.copied, [LINK]);
  assert.equal(
    await shareOrCopy(LINK, {
      clipboard: {
        writeText: async () => {
          throw new Error('blocked');
        },
      },
    }),
    'failed',
  );
  assert.equal(await shareOrCopy(LINK, {}), 'failed');
});
