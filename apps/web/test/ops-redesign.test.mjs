import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import {
  OPS_REDESIGN_COOKIE,
  calmWords,
  opsGroupPages,
  opsRedesignOn,
  opsRedesignTabs,
  opsTabMark,
} from '../src/lib/ops-redesign.ts';
import { REDESIGN_PREVIEW_COOKIE } from '../src/lib/dashboard-redesign.ts';

// The admin in the redesigned dashboard's look (owner, 27 Dec 2026), behind ops_redesign.
register('./tsx-alias-loader.mjs', import.meta.url);
const { createElement: h } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { OpsCalm } = await import('../src/components/ops/ops-calm.tsx');
const parts = await import('../src/components/ops/ops-poster-parts.tsx');
const draw = (element, calm) =>
  renderToStaticMarkup(
    calm ? h(OpsCalm.Provider, { value: true }, element) : element,
  );
const words = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('only a clear yes turns it on', () => {
  assert.equal(opsRedesignOn({ opsRedesign: true }), true);
  for (const answer of [
    null,
    undefined,
    {},
    'true',
    { opsRedesign: 'true' },
    { dashboardRedesign: true, publicRedesign: true },
  ])
    assert.equal(opsRedesignOn(answer), false);
});

test('its test cookie is its own: a test that draws the dashboard leaves the admin alone', () => {
  assert.notEqual(OPS_REDESIGN_COOKIE, REDESIGN_PREVIEW_COOKIE);
});

test('nothing asks anyone to hold: each button says what it does', () => {
  for (const [held, said] of [
    ['Hold to approve', 'Approve'],
    ['Hold to approve: Change a page’s fee', 'Approve: Change a page’s fee'],
    ['Hold to ask for this change', 'Ask for this change'],
    ['Hold to revoke Shop key', 'Revoke Shop key'],
    [
      'Withdrawals are on. Hold to switch them off.',
      'Withdrawals are on. Switch them off?',
    ],
    [
      'Hold the word to switch off all withdrawals',
      'Switch off all withdrawals',
    ],
    [
      'Each one turns a feature on or off for everyone, without a deploy. Hold a switch to flip it.',
      'Each one turns a feature on or off for everyone, without a deploy.',
    ],
    ['On. Hold to turn it off.', 'On. Press to turn it off.'],
    // Words that only sound alike stay.
    ['TipMe is holding', 'TipMe is holding'],
    ['Past the holding cap', 'Past the holding cap'],
  ])
    assert.equal(calmWords(held), said);
});

const head = h(parts.PosterHead, {
  title: 'Issues',
  chip: 'Issues inbox',
  hi: 'Open right now:',
  big: h(parts.GiantCount, { value: '3', label: 'Open right now:' }),
  say: { text: '2 are about money.', highlight: 'money' },
  sticker: { kind: 'heart', tilt: 12 },
});

test('off, the head is exactly today’s', () => {
  assert.match(draw(head), /^<section class="ops-lhd"/);
  assert.match(draw(head), /dp-stk/);
  assert.doesNotMatch(draw(head), /opr-/);
});

test('on, the head names its page where everyone can read it, and drops the sticker', () => {
  const html = draw(head, true);
  assert.match(html, /<h1[^>]*>Issues<\/h1>/);
  assert.doesNotMatch(html, /<h1[^>]*dp-sr/);
  assert.doesNotMatch(html, /dp-stk/);
  // The page's name once: the chip that repeats it goes, with what only it said kept.
  assert.doesNotMatch(words(html), /Issues inbox/);
  assert.match(words(html), /Open right now: .*2 are about money\./);
  const coded = draw(
    h(parts.PosterHead, {
      ...head.props,
      chip: 'Switches · needs a fresh code',
    }),
    true,
  );
  assert.match(words(coded), /Needs a fresh code/);
});

test('on, a serious button is pressed, not held, and says so', () => {
  const pill = h(parts.HoldPill, {
    label: 'Hold to verify',
    name: 'Hold to verify Grace Chapel',
    onDone() {},
  });
  assert.match(draw(pill), /aria-label="Hold to verify Grace Chapel"/);
  const html = draw(pill, true);
  assert.match(html, /aria-label="Verify Grace Chapel"/);
  assert.match(html, />Verify</);
  assert.doesNotMatch(html, /ops-holdpill|Hold/);
});

test('on, each cell of a table carries its column’s name, for a phone’s rows', () => {
  const table = h(parts.OpsTable, {
    label: 'Keys',
    head: ['Key', 'Last used'],
    rows: [{ key: 'a', cells: ['Shop', 'Today'] }],
  });
  assert.doesNotMatch(draw(table), /data-label/);
  assert.match(draw(table, true), /<td data-label="Last used">Today<\/td>/);
});

test('the pages beside the open one: its group’s, and none when it stands alone', () => {
  const groups = [
    { label: 'Now', links: [{ href: '/ops', label: 'Overview' }] },
    {
      label: 'Money',
      links: [
        { href: '/ops/plan-fees', label: 'Fees' },
        { href: '/ops/plan-fees/waivers', label: 'Fee waivers' },
      ],
    },
  ];
  assert.equal(opsGroupPages(groups, '/ops'), null);
  const money = opsGroupPages(groups, '/ops/plan-fees/waivers');
  assert.equal(money.label, 'Money');
  assert.deepEqual(
    money.links.map((link) => [link.label, link.current]),
    [
      ['Fees', false],
      ['Fee waivers', true],
    ],
  );
  // One organisation, one app: still its list's page.
  assert.equal(
    opsGroupPages(groups, '/ops/plan-fees/x').links[0].current,
    true,
  );
  assert.equal(opsGroupPages(groups, '/ops/nowhere'), null);
});

test('Search joins the top row, so the pages of Now are said there once and not again beside', () => {
  const now = ['/ops', '/ops/approvals', '/ops/issues', '/ops/search'];
  const groups = [
    { label: 'Now', links: now.map((href) => ({ href, label: href })) },
    { label: 'People', links: [{ href: '/ops/users', label: 'People' }] },
  ];
  assert.deepEqual(
    opsRedesignTabs(groups).map((tab) => tab.label),
    ['Overview', 'Approvals', 'Issues', 'Search', 'People'],
  );
  for (const href of now) assert.equal(opsGroupPages(groups, href), null);
  // Someone who may not search is offered no Search.
  assert.deepEqual(
    opsRedesignTabs([{ ...groups[0], links: groups[0].links.slice(0, 2) }]).map(
      (tab) => tab.label,
    ),
    ['Overview', 'Approvals'],
  );
});

test('a tab shows when the page open is another of its group', () => {
  const groups = [
    {
      label: 'People',
      links: [
        { href: '/ops/users', label: 'People' },
        { href: '/ops/referrals', label: 'Referrals' },
      ],
    },
  ];
  const [tab] = opsRedesignTabs(groups);
  const at = (path) => opsTabMark(tab, path, opsGroupPages(groups, path));
  assert.equal(at('/ops/users'), 'page');
  // Referrals is not the People page, but it is where People leads.
  assert.equal(at('/ops/referrals'), 'true');
  assert.equal(at('/ops/audit'), undefined);
  // Without the Prices page, Money leads to Fees; Fee waivers is still a page of its own.
  const money = [
    {
      label: 'Money',
      links: [
        { href: '/ops/plan-fees', label: 'Fees' },
        { href: '/ops/plan-fees/waivers', label: 'Fee waivers' },
      ],
    },
  ];
  const path = '/ops/plan-fees/waivers';
  assert.equal(
    opsTabMark(opsRedesignTabs(money)[0], path, opsGroupPages(money, path)),
    'true',
  );
});

test('a control’s spoken name holds the words on it', () => {
  const pill = (label, name) =>
    draw(h(parts.HoldPill, { label, name, onDone() {} }), true);
  assert.match(
    pill('Hold to verify', 'Hold to verify Grace Chapel'),
    /aria-label="Verify Grace Chapel"/,
  );
  // "Save settings" is seen, so another name would leave voice control with nothing to press.
  assert.doesNotMatch(
    pill('Hold to save settings', 'Hold to save the giving settings'),
    /aria-label/,
  );
  const table = h(parts.OpsTable, {
    label: 'Everyone',
    head: ['Name'],
    rows: [
      {
        key: 'a',
        cells: ['Ada Business'],
        onOpen() {},
      },
    ],
  });
  // A row's button is named by the words on it, in both designs.
  for (const calm of [false, true])
    assert.match(
      draw(table, calm),
      /<button[^>]*aria-haspopup="dialog"[^>]*>Ada Business<\/button>/,
    );
  assert.doesNotMatch(draw(table, false), /<button[^>]*aria-label/);
});

// Holding was the only guard on a pill that acts at once: pressed, each must ask first or be in a
// form that asks why, and none may be sent twice (review, 27 Dec 2026).
test('a pressed pill that acts at once asks first, and one being sent can’t be pressed again', () => {
  const pill = (props) =>
    draw(
      h(parts.HoldPill, {
        label: 'Hold to send',
        name: 'Hold to send',
        onDone() {},
        ...props,
      }),
      true,
    );
  assert.match(pill({ busy: true }), /<button[^>]* disabled=""/);
  assert.doesNotMatch(pill({}), /disabled/);
  const dir = new URL('../src/app/ops/developers/', import.meta.url);
  const pills = readdirSync(dir, { recursive: true })
    .filter((file) => file.endsWith('.tsx'))
    .flatMap((file) =>
      [
        ...readFileSync(new URL(file, dir), 'utf8').matchAll(
          /<HoldPill[\s\S]*?\n\s*\/>/g,
        ),
      ].map(([text]) => [file, text]),
    );
  const sends = pills.filter(([, text]) => /void \w+\(/.test(text));
  assert.equal(sends.length, 7);
  for (const [file, text] of sends) assert.match(text, /\bbusy=/, file);
  const asks = sends.filter(([, text]) =>
    /act\('approve'\)|handled\(\)/.test(text),
  );
  assert.equal(asks.length, 2);
  for (const [file, text] of asks) assert.match(text, /\batOnce=/, file);
});

test('every rule of its sheet sits under its own frame, and the layout alone links it', () => {
  const css = readFileSync(
    new URL('../src/components/ops/ops-redesign.css', import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const flat = css.replace(/@(media|starting-style|supports)[^{]*\{/g, '');
  for (const [, selectors] of flat.matchAll(/(?:^|[}{])\s*([^{}@]+)\{/g))
    for (const one of selectors.split(/,(?![^(]*\))/))
      assert.match(
        one.trim(),
        /^\.opr(?![\w-])|^html:has\(\s*\.opr(?![\w-])|^(from|to|\d+%)$/,
        one.trim(),
      );
  const layout = readFileSync(
    new URL('../src/app/ops/layout.tsx', import.meta.url),
    'utf8',
  );
  assert.match(layout, /ops-redesign\.css/);
});
