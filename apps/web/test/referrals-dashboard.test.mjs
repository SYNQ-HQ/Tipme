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
// The stage filter's rule and words (owner, 18 Dec 2026): transpiled beside it too.
writeFileSync(
  new URL('referral-stages.mjs', out),
  transpile(
    readFileSync(
      new URL('../src/lib/referral-stages.ts', import.meta.url),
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
    )
      .replace("'@/lib/referral-dates'", "'./referral-dates.mjs'")
      .replace("'@/lib/referral-stages'", "'./referral-stages.mjs'"),
  ),
);
const { ReferralsPanel, PeopleAtStage } = await import(
  new URL('panel.mjs', out)
);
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

// ---- The stage filter (owner approved 18 Dec 2026, board F1) ---------------------------------

const person = (name, live, tip, qualified) => ({
  name,
  kind: 'person',
  stage: qualified
    ? 'qualified'
    : tip
      ? 'first_tip'
      : live
        ? 'page_live'
        : 'signed_up',
  signedUpAt: '2026-11-02T09:00:00.000Z',
  pageLiveAt: live ? '2026-11-03T09:00:00.000Z' : null,
  firstTipAt: tip ? '2026-11-10T09:00:00.000Z' : null,
  qualifiedAt: qualified ? '2026-11-20T09:00:00.000Z' : null,
});
const FOUR = [
  person('new_one', false, false, false),
  person('tipped_one', true, true, false),
  person('tipped_two', true, true, false),
  person('done_one', true, true, true),
];
const atStage = (pick) =>
  renderToStaticMarkup(
    createElement(PeopleAtStage, {
      people: FOUR,
      pick,
      onPick: () => {},
      allChip: { current: null },
    }),
  );

test('chips by stage sit above the people, each counting people at their furthest stage', () => {
  const markup = html({ ...BASE, people: FOUR });
  assert.match(markup, /role="group" aria-label="Show people by stage"/);
  const chips = [
    ...markup.matchAll(
      /<button type="button" class="referrals-chip" aria-pressed="(true|false)">([^<]+) <span class="referrals-chip__n">(\d+)<\/span><span class="sr-only"> (people|person)<\/span><\/button>/g,
    ),
  ].map((m) => [m[2], Number(m[3]), m[1], m[4]]);
  // A hidden "people" (or "person") so a screen reader hears "First tip 2 people".
  assert.deepEqual(chips, [
    ['All', 4, 'true', 'people'],
    ['Signed up', 1, 'false', 'person'],
    ['Page live', 0, 'false', 'people'],
    ['First tip', 2, 'false', 'people'],
    ['Qualified', 1, 'false', 'person'],
  ]);
  // The chips come before the table; the line under them is read out when it changes.
  assert.ok(markup.indexOf('referrals-chip') < markup.indexOf('<table'));
  assert.match(
    markup,
    /<p role="status" class="tm-hint referrals__say">All 4 people, newest first\. Each shows once, under the furthest stage they’ve reached\.<\/p>/,
  );
  // The tiles still count everyone who reached each stage.
  assert.match(text(markup), /Signed up 3 Made a TipMe account/);
});

test('a pick shows only the people at that stage, and the line says what it means', () => {
  const markup = atStage('first_tip');
  const words = text(markup);
  assert.match(markup, /aria-pressed="true">First tip /);
  assert.match(words, /2 people got their first tip\. Not qualified yet\./);
  assert.match(words, /@tipped_one/);
  assert.match(words, /@tipped_two/);
  assert.doesNotMatch(words, /@new_one|@done_one/);
  assert.equal(markup.match(/<tr>/g)?.length, 3);
});

test('a stage nobody is at says so and offers Show everyone, with the chips still there', () => {
  const markup = atStage('page_live');
  const words = text(markup);
  assert.doesNotMatch(markup, /<table/);
  assert.match(words, /0 people have a live page\. No tip yet\./);
  assert.match(words, /No one here yet/);
  assert.match(
    words,
    /People whose page is live but who haven’t had a tip yet show here\./,
  );
  assert.match(markup, /<button[^>]*>Show everyone<\/button>/);
  assert.match(markup, /aria-label="Show people by stage"/);
});

test('a BRM with no one yet gets no chips, only the empty well', () => {
  const markup = html({ ...BASE, people: [] });
  assert.doesNotMatch(markup, /Show people by stage|referrals-chip/);
  assert.match(text(markup), /No one yet/);
});

test('the chips draw their edge in the field border colour (3:1), filled when picked', () => {
  const css = readFileSync(
    new URL('../src/app/dashboard/dashboard.css', import.meta.url),
    'utf8',
  );
  const chip = /\.referrals-chip\s*{([^}]*)}/.exec(css)?.[1] ?? '';
  assert.match(chip, /inset 0 0 0 1\.5px var\(--border-field\)/);
  assert.match(chip, /min-height:\s*44px/);
  const picked =
    /\.referrals-chip\[aria-pressed='true'\]\s*{([^}]*)}/.exec(css)?.[1] ?? '';
  assert.match(picked, /background:\s*var\(--text-primary\)/);
  assert.match(picked, /color:\s*var\(--surface-base\)/);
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
