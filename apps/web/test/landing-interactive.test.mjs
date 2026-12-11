import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CUR,
  STACK_AMOUNTS,
  feeSplit,
  fmtMoney,
} from '../src/lib/landing/money.ts';
import {
  DAY_NOTES,
  FEED,
  FEED_NOTES,
  NIGHT_NOTES,
  SPECIAL_NOTES,
  STACK_NOTES,
  WITHDRAWAL_LINE,
} from '../src/lib/landing/copy.ts';
import {
  renderToStaticMarkup,
  createElement as h,
  ClaimForm,
  NoteTicker,
  HowItWorks,
  PlayBento,
  LiveTips,
  PhoneMock,
  WhoCarousel,
  Hero,
  Statement,
  MoneyJourney,
  CreatorStrip,
  BusinessBand,
  Pricing,
  Faq,
} from './landing-render.mjs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const render = (C, props) => renderToStaticMarkup(h(C, props));
const text = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const scenes = (html) =>
  [...html.matchAll(/data-scene="([a-z]+)"/g)].map((m) => m[1]);

test('money: fmtMoney, feeSplit and the currency table follow the reference', () => {
  assert.equal(fmtMoney(5000, 'NGN'), '₦5,000');
  assert.equal(fmtMoney(10.5, 'USD'), '$10.50');
  assert.equal(fmtMoney(1234567, 'EUR'), '€1,234,567');
  assert.equal(fmtMoney(5, 'GBP'), '£5');
  assert.deepEqual(feeSplit(10000, 'free'), { fee: 500, keep: 9500 });
  assert.deepEqual(feeSplit(10000, 'pro'), { fee: 300, keep: 9700 });
  // The rates are a parameter (staff can change them): a changed rate moves the split.
  const live = { freePercent: 8, proPercent: 2.5 };
  assert.deepEqual(feeSplit(10000, 'free', live), { fee: 800, keep: 9200 });
  assert.deepEqual(feeSplit(10000, 'pro', live), { fee: 250, keep: 9750 });
  assert.equal(CUR.NGN.min, 2000);
  assert.deepEqual(CUR.NGN, {
    s: '₦',
    min: 2000,
    max: 50000,
    step: 500,
    def: 5000,
    hmax: 10000,
    hstep: 500,
  });
  assert.deepEqual(CUR.USD, {
    s: '$',
    min: 1,
    max: 100,
    step: 1,
    def: 10,
    hmax: 25,
    hstep: 1,
  });
  assert.deepEqual(Object.keys(CUR), ['NGN', 'USD', 'EUR', 'GBP']);
  assert.deepEqual(STACK_AMOUNTS.GBP, ['£5', '£10', '£20']);
});

test('claim form: GET /sign-up, handle field, hint present but hidden until needed', () => {
  const html = render(ClaimForm);
  assert.match(html, /<form[^>]*id="claim"/);
  assert.match(html, /action="\/sign-up"/);
  assert.match(html, /method="get"/);
  assert.match(html, /name="handle"/);
  assert.match(html, /pattern="\[A-Za-z0-9_\]\{3,30\}"/);
  assert.match(html, /maxLength="30"/);
  assert.match(html, /usetipme\.xyz\/@/);
  assert.match(html, /Claim it/);
  assert.match(html, /id="claimHint"/);
  assert.match(
    html,
    /Free to start\. Type a name and watch the page become yours\./,
  );
  // The live region is always rendered (its text is swapped), never hidden or unmounted.
  assert.match(html, /id="claimShort"[^>]*role="status"/);
  assert.doesNotMatch(html, /id="claimShort"[^>]*hidden/);
  assert.doesNotMatch(html, /Use at least 3 letters, numbers or underscores/);
  assert.doesNotMatch(html, /https?:\/\//);
  const src = read('../src/components/landing/claim-form.tsx');
  assert.match(src, /claimSubmit\(/);
  assert.doesNotMatch(src, /claimHref\(/);
  assert.match(src, /setHandle\(/);
  assert.match(src, /shake/);
});

test('how it works: a tablist of two tabs, only the selected one is a tab stop', () => {
  const html = render(HowItWorks);
  assert.match(html, /role="tablist"/);
  assert.match(html, /If you get tipped/);
  assert.match(html, /If you’re tipping/);
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(
    (m) => m[0],
  );
  assert.equal(tabs.length, 2);
  assert.match(tabs[0], /aria-selected="true"/);
  assert.match(tabs[0], /tabindex="0"/);
  assert.match(tabs[1], /aria-selected="false"/);
  assert.match(tabs[1], /tabindex="-1"/);
  assert.match(html, /id="panel-give"[^>]*hidden/);
  assert.doesNotMatch(html, /id="panel-get"[^>]*hidden/);
  assert.equal((html.match(/class="step"/g) ?? []).length, 6);
  assert.match(html, /Confirm on our payment partner’s page\./);
  assert.deepEqual(scenes(html), ['base']);
});

test('play: the bento tiles, controls and the base values for naira', () => {
  const html = render(PlayBento);
  assert.deepEqual(scenes(html), ['lilac']);
  assert.match(
    html,
    /role="group"[^>]*aria-label="Currency for the examples below"/,
  );
  assert.equal(
    (
      html.match(
        /<button[^>]*aria-pressed="(true|false)"[^>]*aria-label="(NGN|USD|EUR|GBP)"|aria-label="(NGN|USD|EUR|GBP)"/g,
      ) ?? []
    ).length,
    4,
  );
  assert.match(html, /role="switch"[^>]*aria-checked="false"/);
  assert.match(html, /type="range"/);
  assert.match(html, /min="2000"/);
  assert.match(html, /max="50000"/);
  assert.match(html, /step="500"/);
  assert.match(html, />₦5,000</);
  assert.match(html, />₦4,750</);
  assert.match(html, /TipMe keeps <span>₦250<\/span> \(5%\)/);
  assert.match(html, /The smallest tip is <span>₦2,000<\/span>/);
  assert.match(html, /id="hold"/);
  assert.match(html, /Tap for the smallest tip\. Hold for more\./);
  assert.match(html, /id="burst"[^>]*aria-hidden="true"/);
  assert.match(html, /id="flip"[^>]*aria-pressed="false"/);
  assert.match(html, /Placeholder QR\./);
  assert.match(html, /id="stack"/);
  assert.match(html, /aria-label="Show the next note"/);
  assert.match(html, /Example notes\. Names are optional\./);
  assert.equal((html.match(/<span class="ncard"/g) ?? []).length, 3);
  assert.match(html, /data-top/);
});

test('live tips: example label, phone, cards, withdrawal wording', () => {
  const html = render(LiveTips);
  assert.deepEqual(scenes(html), ['base']);
  assert.match(html, /Example activity/);
  assert.match(html, /role="group"[^>]*aria-label="Example tip page"/);
  assert.match(html, /<span>₦4,750<\/span> · usually instant/);
  assert.doesNotMatch(html, /30 min/);
  assert.match(html, /Paid in their currency/);
  assert.match(html, /Pro insight/);
  assert.match(html, /Busiest day: Saturday/);
  assert.match(
    html,
    /Every tip lands with a note, the moment it’s verified\. Withdraw whenever you like\./,
  );
  assert.match(html, /data-par="0\.16"/);
  assert.match(html, /\+1 supporter/);
  assert.match(html, /You pay exactly this/);
  assert.match(html, /Send a <span id="phAmt">₦5,000<\/span> tip/);
  assert.match(html, /aria-label="Custom tip amount"/);
  assert.match(html, /<input[^>]*id="phCus"[^>]*hidden/);
  assert.match(html, /<input[^>]*id="phMsg"[^>]*hidden/);
});

test('phone mock renders on its own with the feed amount', () => {
  const html = render(PhoneMock, { feed: '$10' });
  assert.match(html, />\$5</);
  assert.match(html, />\$20</);
  assert.match(html, /Send a <span id="phAmt">\$10<\/span> tip/);
});

test('who carousel: the markup the driver reads, four slides, arrows', () => {
  const html = render(WhoCarousel);
  assert.deepEqual(scenes(html), ['purple']);
  assert.match(html, /<section[^>]*class="whosec"[^>]*id="who"/);
  assert.match(html, /class="pin"/);
  assert.match(html, /id="car"[^>]*tabindex="0"|tabindex="0"[^>]*id="car"/);
  assert.match(html, /id="prev"[^>]*aria-label="Previous"/);
  assert.match(html, /id="next"[^>]*aria-label="Next"/);
  assert.equal((html.match(/class="slide"/g) ?? []).length, 4);
  assert.equal((html.match(/class="prop /g) ?? []).length, 4);
  for (const t of [
    'Barbers and stylists',
    'DJs and performers',
    'Streamers and creators',
    'Waiters and hotel staff',
  ])
    assert.match(html, new RegExp(t));
  assert.match(html, /Placeholder QR code/);
  assert.match(html, /aria-label="Who TipMe is for"/);
  const src = read('../src/components/landing/who-carousel.tsx');
  assert.match(src, /isPinned\(\)/);
  assert.doesNotMatch(src, /ArrowRight/);
});

test('ticker: example notes, two bands, copies hidden from screen readers, reference names only', () => {
  const html = render(NoteTicker);
  assert.match(html, /aria-label="Example tip notes"/);
  assert.match(html, /id="track"/);
  assert.match(html, /id="track2"/);
  // No hint under the ribbon (owner, 11 Dec); tapping a note still cheers it.
  assert.doesNotMatch(html, /Tap a note/);
  assert.match(html, /<span id="love"><\/span>/);
  assert.match(html, /Example notes/);
  // three copies on band one (only the first is read), all of band two is hidden
  assert.equal(
    (html.match(/class="note[^"]*"/g) ?? []).length,
    DAY_NOTES.length * 6,
  );
  assert.equal(
    (html.match(/<div class="note[^"]*" aria-hidden="true"/g) ?? []).length,
    DAY_NOTES.length * 5,
  );
  const allNotes = [
    ...DAY_NOTES,
    ...NIGHT_NOTES,
    ...Object.values(SPECIAL_NOTES).flatMap((s) => s.notes),
  ];
  assert.deepEqual(
    [...new Set(allNotes.map((n) => n[0]))].sort(),
    ['$10', '$20', '£5', '€15', '₦10,000', '₦2,000', '₦5,000'].sort(),
  );
  assert.equal(DAY_NOTES.length, 7);
  assert.equal(NIGHT_NOTES.length, 7);
  assert.deepEqual(Object.keys(SPECIAL_NOTES), [
    'festive',
    'valentine',
    'independence',
  ]);
  const src = read('../src/components/landing/note-ticker.tsx');
  assert.doesNotMatch(src, /addEventListener\(\s*['"]scroll/);
  assert.match(src, /subscribeScroll/);
  assert.match(src, /IntersectionObserver/);
  assert.match(src, /prefers-reduced-motion/);
  // "/" prerenders: no random read in a render-time initialiser, the shuffle comes from an external
  // store whose server snapshot is 0.
  assert.doesNotMatch(src, /useState\([^)]*Math\.random/);
  assert.match(src, /useSyncExternalStore\(/);
  assert.match(src, /serverShuffle = \(\) => 0/);
});

test('feed and note copy: only the reference people and places', () => {
  assert.deepEqual(
    FEED.map((f) => f[1]),
    [
      'From a guest',
      'From London',
      'From Berlin',
      'From Manchester',
      'From Chidi',
      'From New York',
      'Anonymous',
    ],
  );
  assert.equal(FEED_NOTES.default.length, 5);
  assert.deepEqual(
    STACK_NOTES.map((n) => n[1]),
    ['A guest', 'Chidi', 'Anonymous'],
  );
});

test('interactive sections: the visitor context is read through the hydration-safe hook, never in render', () => {
  for (const f of [
    'note-ticker',
    'play-state',
    'live-tips',
    'hold-to-tip',
    'claim-form',
  ]) {
    const src = read(`../src/components/landing/${f}.tsx`);
    assert.doesNotMatch(src, /window\.tm(Context|Lite)/, f);
  }
  for (const f of ['note-ticker', 'play-state', 'live-tips'])
    assert.match(
      read(`../src/components/landing/${f}.tsx`),
      /useTmContext\(\)/,
      f,
    );
  const hook = read('../src/lib/landing/use-tm-context.ts');
  assert.match(hook, /useSyncExternalStore\(never, read, server\)/);
  assert.match(hook, /const server = \(\)[^=]*=> undefined/);
  const hold = read('../src/components/landing/hold-to-tip.tsx');
  assert.match(hold, /window\.tmBurst/);
  assert.doesNotMatch(hold, /window\.tmBurst\s*=/);
});

test('interface text has no exclamation marks (supporter notes are the only place for personality)', () => {
  for (const f of ['hold-to-tip', 'phone-mock', 'fee-calc', 'claim-form'])
    assert.doesNotMatch(
      read(`../src/components/landing/${f}.tsx`),
      /Sent!|Thank you!|Verifying payment!/,
      f,
    );
  for (const C of [HowItWorks, ClaimForm, WhoCarousel, PhoneMock])
    assert.doesNotMatch(text(render(C)), /!/);
});

test('interactive.css: every rule scoped under .lp, no :has, loaded by the home sheet', () => {
  const css = read('../src/components/landing/styles/interactive.css').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  assert.doesNotMatch(css, /:has\(/);
  const sels = [...css.matchAll(/([^{}]+)\{/g)]
    .map((m) => m[1].trim())
    .filter(
      (s) =>
        !s.startsWith('@') &&
        !/^(from|to|[\d.]+%)(\s*,\s*(from|to|[\d.]+%))*$/.test(s),
    );
  const bad = sels
    .flatMap((s) => s.split(','))
    .map((s) => s.trim())
    .filter((s) => !/^(html[^\s]*\s+)?\.lp(\s|$|[.:#[])/.test(s));
  assert.deepEqual(bad, []);
  assert.match(
    read('../src/components/marketing/sheets/home.tsx'),
    /landing\/styles\/interactive\.css/,
  );
});

test('page order: sections after the ticker follow DESIGN section order', () => {
  const page = read('../src/components/landing/landing-page.tsx');
  const order = [
    'Hero',
    'NoteTicker',
    'Statement',
    'HowItWorks',
    'PlayBento',
    'LiveTips',
    'MoneyJourney',
    'WhoCarousel',
    'CreatorStrip',
    'BusinessBand',
    'Pricing',
    'Faq',
  ];
  const at = order.map((n) => page.indexOf(`<${n}`));
  assert.ok(
    at.every((i) => i > 0),
    'every section is on the page',
  );
  assert.deepEqual(
    [...at].sort((a, b) => a - b),
    at,
  );
  assert.match(page, /claimSlot=\{<ClaimForm/);
});

test('carry-over copy: the proof pill uses the withdrawal line', () => {
  const j = read('../src/components/landing/money-journey.tsx');
  assert.doesNotMatch(j, /To your bank in about 30 minutes/);
  const html = render(MoneyJourney);
  assert.ok(text(html).includes(`${WITHDRAWAL_LINE}`));
  assert.match(
    html,
    /Illustration\. Your first withdrawal can take up to 30 minutes\./,
  );
  assert.doesNotMatch(html, /Withdrawals usually instant\. Illustration/);
  assert.match(text(render(Hero, { claimSlot: h(ClaimForm) })), /Claim it/);
  void [Statement, CreatorStrip, BusinessBand, Pricing, Faq, text];
});

test('hold-to-tip cancels an in-progress hold when the currency changes', () => {
  const hold = read('../src/components/landing/hold-to-tip.tsx');
  assert.match(
    hold,
    /useEffect\(\(\) => \{(?:(?!useEffect)[^])*?holding = false(?:(?!useEffect)[^])*?cancelAnimationFrame(?:(?!useEffect)[^])*?\}, \[cur\]\)/,
  );
});

test('claim field: the placeholder is the default name, usetipme.xyz/@utee, as everywhere the name shows', () => {
  const html = render(ClaimForm);
  assert.match(html, /<input[^>]*id="handle"[^>]*placeholder="utee"/);
  assert.doesNotMatch(html, /placeholder="yourname"/);
  assert.match(html, /<label for="handle">usetipme\.xyz\/@<\/label>/);
});

test('the default name is utee on every personalised spot, and nowhere yourname', () => {
  const src = read('../src/lib/landing/handle.ts');
  assert.match(src, /export const DEFAULT_HANDLE = 'utee';/);
  for (const f of ['handle-text', 'claim-form'])
    assert.match(
      read(`../src/components/landing/${f}.tsx`),
      /DEFAULT_HANDLE/,
      `${f} uses the one default`,
    );
  for (const C of [ClaimForm, PhoneMock, WhoCarousel])
    assert.doesNotMatch(render(C), /yourname/);
  assert.match(text(render(PhoneMock)), /@utee/);
});

test('fee calculator: the visitor’s amount and plan live outside the rates boundary', () => {
  // The fallback calculator (starting rates) and the one with the live rates are two instances;
  // state kept in either would reset when the rates stream in. It lives in the tile around them.
  const calc = read('../src/components/landing/fee-calc.tsx');
  assert.match(calc, /export function FeeCalcTile/);
  assert.match(calc, /useContext\(CalcState\)/);
  const fc = calc.slice(calc.indexOf('export function FeeCalc('));
  assert.doesNotMatch(fc, /useState/);
  const bento = read('../src/components/landing/play-bento.tsx');
  assert.match(
    bento.replace(/\s+/g, ' '),
    /<FeeCalcTile> <WithFees fees=\{fees\}>\{\(f\) => <FeeCalc fees=\{f\} \/>\}<\/WithFees> <\/FeeCalcTile>/,
  );
});
