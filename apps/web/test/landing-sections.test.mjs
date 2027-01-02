import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FAQ,
  PRICES,
  STATEMENT_WORDS,
  WITHDRAWAL_LINE,
  businessHref,
  naira,
  percentOff,
} from '../src/lib/landing/copy.ts';
import * as creators from '../src/lib/landing/creators.ts';
import {
  renderToStaticMarkup,
  createElement as h,
  Hero,
  Statement,
  MoneyJourney,
  CreatorStrip,
  CreatorCard,
  BusinessBand,
  Pricing,
  Faq,
  Footer,
  AppsSoon,
  Wordmark,
  Nav,
  HowItWorks,
  PlayBento,
  LiveTips,
  WhoCarousel,
} from './landing-render.mjs';

const { CREATORS, creatorsReady, isPlaceholder } = creators;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const render = (C, props) => renderToStaticMarkup(h(C, props));
const text = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const scenes = (html) =>
  [...html.matchAll(/data-scene="([a-z]+)"/g)].map((m) => m[1]);

test('copy: prices, withdrawal line, helpers', () => {
  assert.deepEqual(PRICES, {
    free: { now: 0 },
    pro: { now: 3000, was: 5000 },
    business: { now: 5000, was: 10000 },
  });
  assert.equal(WITHDRAWAL_LINE, 'Withdrawals usually instant');
  assert.equal(naira(10000), '₦10,000');
  assert.equal(businessHref(true), '/sign-up?for=business');
  assert.equal(businessHref(false), '/for-businesses');
  assert.equal(FAQ.length, 8);
  // The discount is worked out from the two prices, to a whole percent.
  assert.equal(percentOff(5000, 3000), 40);
  assert.equal(percentOff(10000, 5000), 50);
  assert.equal(percentOff(3000, 2000), 33);
  assert.equal(percentOff(0, 0), 0);
});

test('pricing: each struck price has its discount beside it, read as "Was, % off, Now"', () => {
  const html = render(Pricing);
  for (const [was, off, now] of [
    ['₦5,000', 40, '₦3,000'],
    ['₦10,000', 50, '₦5,000'],
  ])
    assert.match(
      html,
      new RegExp(
        `<div class="wasrow"><del><span class="sr">Was </span>${was}</del><span class="off"><span class="sr">, </span>${off}% off<span class="sr">, </span></span></div><ins><span class="sr">Now </span>${now}</ins><span class="per">a month</span>`,
      ),
    );
  const band = render(BusinessBand);
  // Read aloud in the pricing cards' order: was, the discount, now.
  assert.match(
    band,
    /<div class="bizprice"><span class="sr">Was ₦10,000, 50% off, now ₦5,000 a month<\/span><span aria-hidden="true">Now <span>₦5,000<\/span> a month <del>₦10,000<\/del> <span class="off">50% off<\/span><\/span><\/div>/,
  );
  const faq = render(Faq);
  assert.match(faq, /Pro is now ₦3,000 a month, down 40% from ₦5,000\./);
  assert.match(faq, /Business is now ₦5,000 a month, down 50% from ₦10,000\./);
  const css = read('../src/components/landing/styles/sections.css');
  assert.match(css, /\.lp \.off \{[^}]*background: var\(--p\)/);
});

test('the fee lines follow the plan rates passed in, and the starting rates otherwise', () => {
  const live = { freePercent: 8, proPercent: 2.5 };
  const plans = render(Pricing, { fees: live });
  assert.match(plans, /8% of each tip/);
  assert.match(plans, /2\.5% of each tip/);
  assert.doesNotMatch(plans, />5% of each tip|>3% of each tip/);
  const faq = render(Faq, { fees: live });
  assert.match(faq, /8% of each tip on Free, or 2\.5% on Pro/);
  assert.match(faq, /a lower fee of 2\.5% per tip/);
  assert.match(render(Pricing), /5% of each tip/);
  assert.match(render(Pricing), /3% of each tip/);
  assert.match(render(Faq), /5% of each tip on Free, or 3% on Pro/);
});

test('pricing: Was/Now text, plan links, no absolute site links', () => {
  const html = render(Pricing);
  assert.match(html, /<span class="sr">Was <\/span>₦5,000/);
  assert.match(html, /<span class="sr">Now <\/span>₦3,000/);
  assert.match(html, /<span class="sr">Was <\/span>₦10,000/);
  assert.match(html, /<span class="sr">Now <\/span>₦5,000/);
  assert.match(html, /<ins>₦0<\/ins>/);
  // One run of text in each flex box: an element inside a flex <li> or pill becomes its own
  // flex item, splitting the line into columns and trimming the space before the amount.
  assert.match(html, /href="\/pro"[^>]*>Go Pro for ₦3,000<\/a>/);
  assert.match(
    html,
    /<li>Tips from ₦2,000, in naira, dollars, euros or pounds<\/li>/,
  );
  assert.match(html, /href="\/sign-up"[^>]*>Start free</);
  assert.match(html, /5% of each tip/);
  assert.match(html, /3% of each tip/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('business buttons: the info page by default, the fork when the page passes it', () => {
  for (const C of [BusinessBand, Pricing]) {
    const off = render(C);
    assert.match(off, /href="\/for-businesses"/);
    assert.doesNotMatch(off, /for=business/);
    const on = render(C, {
      businessCta: (label) =>
        h('a', { className: 'pill', href: businessHref(true) }, label),
    });
    assert.match(on, /href="\/sign-up\?for=business"/);
    assert.doesNotMatch(on, /for-businesses/);
  }
  const band = render(BusinessBand);
  assert.match(band, /Start with your business →/);
  assert.match(band, /<span class="sr">Was ₦10,000, /);
  assert.match(band, /Now <span>₦5,000<\/span> a month/);
});

test('faq: eight details, the first open, the Pro answer keeps its list', () => {
  const html = render(Faq);
  assert.equal((html.match(/<details/g) ?? []).length, 8);
  assert.equal((html.match(/<details open/g) ?? []).length, 1);
  assert.match(html, /How fast are withdrawals\?/);
  assert.match(
    html,
    /Your first withdrawal can take up to 30 minutes while we confirm who you are\. After that, withdrawals are usually instant\. These identity checks \(also called KYC\) keep your money going to you and no one else\./,
  );
  assert.doesNotMatch(html, /always|within about 30/);
  assert.equal((html.match(/<li>/g) ?? []).length, 6);
});

test('faq: an accordion, one question open at a time (shared details name, and a script fallback)', () => {
  const html = render(Faq);
  assert.equal((html.match(/<details[^>]* name="faq"/g) ?? []).length, 8);
  const island = read('../src/components/landing/faq-accordion.tsx');
  assert.match(island, /^'use client';/);
  // The fallback closes the others when one opens, and the clicked question keeps its place.
  assert.match(island, /addEventListener\(\s*'toggle'/);
  assert.match(island, /\.open = false/);
  assert.match(island, /scrollBy\(/);
  assert.match(read('../src/components/landing/faq.tsx'), /<FaqAccordion \/>/);
});

test('footer: the three relative links and no absolute site link', () => {
  const html = render(Footer);
  // The home page has had no such section since its redesign, so the link went nowhere.
  assert.doesNotMatch(html, /our-promise/i);
  for (const href of ['/careers', '/legal/privacy', '/legal/terms'])
    assert.match(html, new RegExp(`href="${href}"`));
  assert.equal((html.match(/<a /g) ?? []).length, 3);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('footer: names the company, this year, and the apps that are coming', () => {
  const words = text(render(Footer));
  assert.match(words, /© 2027 TipMe, run by SYNQ REPUBLIC LIMITED/);
  assert.match(words, /TipMe for iPhone and Android/);
  assert.match(words, /Coming soon/);
  // The shared footer, on the pages without this one, carries the same year.
  assert.match(read('../src/components/footer.tsx'), /© 2027 TipMe\./);
});

test('apps card: coming soon, no date, no store and nothing to press until there is an app', () => {
  const html = render(AppsSoon);
  const words = text(html);
  assert.match(words, /Coming soon/);
  assert.match(words, /Your tips, in your pocket\./);
  // The hero promises tipping needs no app, so the card says it is still so.
  assert.match(words, /Your supporters still need no app\./);
  assert.match(html, /alt="[^"]*example names and amounts/);
  assert.doesNotMatch(words, /Example/);
  assert.doesNotMatch(words, /App Store|Google Play|20\d\d|!/);
  assert.doesNotMatch(html, /<a |<button/);
  assert.match(html, /data-scene="base"/);
  assert.match(html, /<section[^>]*aria-labelledby="appsH"/);
});

test('apps card: its pictures load late, keep their space and exist', () => {
  const imgs = render(AppsSoon).match(/<img [^>]*>/g) ?? [];
  assert.equal(imgs.length, 2);
  for (const img of imgs) {
    assert.match(img, /loading="lazy"/);
    assert.match(img, /alt="[^"]{20,}"/);
    const [, src] = img.match(/src="([^"]+)"/);
    const file = readFileSync(new URL(`../public${src}`, import.meta.url));
    // A lossy webp carries its size at 26 and 28: the same shape as the space kept for it.
    assert.equal(file.toString('latin1', 8, 15), 'WEBPVP8');
    const [w, h] = [26, 28].map((at) => file.readUInt16LE(at) & 0x3fff);
    assert.equal(Number(img.match(/width="(\d+)"/)[1]), w);
    assert.equal(Number(img.match(/height="(\d+)"/)[1]), h);
    assert.ok(file.length < 60_000, `${src}: ${file.length} bytes`);
  }
});

test('the home page shows the apps card between the FAQ and the closing block', () => {
  const page = read('../src/components/landing/landing-page.tsx');
  assert.ok(page.indexOf('<Faq') < page.indexOf('<AppsSoon />'));
  assert.ok(page.indexOf('<AppsSoon />') < page.indexOf('<FinalCta />'));
});

test('money journey: the withdrawal line, labelled illustrations, decorative sticker', () => {
  const html = render(MoneyJourney);
  assert.ok(html.includes(WITHDRAWAL_LINE));
  // The pill carries the line; the note under the pictures is the reference's, without a second copy.
  assert.equal(html.split(WITHDRAWAL_LINE).length - 1, 1);
  // The pictures' text says what they show (the source labels, the heart, Your bank), no more.
  assert.ok(
    html.includes(
      'aria-label="Illustration: lines from Onchain · ₿, London · £, New York · $, Berlin · € and Lagos · ₦ lead into the TipMe heart, then on to Your bank."',
    ),
  );
  assert.ok(
    html.includes(
      'aria-label="Illustration: lines from Onchain, London, New York, Berlin and Lagos lead into the TipMe heart, then on to Your bank."',
    ),
  );
  assert.doesNotMatch(html, /tips onchain|one TipMe balance/);
  assert.match(
    html,
    /Illustration\. Your first withdrawal can take up to 30 minutes\./,
  );
  assert.match(html, /data-scene="ink"/);
  assert.match(html, /id="jsvg"/);
  assert.match(html, /id="jsvgm"/);
  assert.equal((html.match(/<li>/g) ?? []).length, 4);
});

test('creator strip: placeholder cards and the reference caption', () => {
  assert.ok(CREATORS.every(isPlaceholder), 'no real creators are shipped yet');
  const html = render(CreatorStrip);
  assert.match(html, /class="person empty"/);
  assert.equal((html.match(/class="person empty/g) ?? []).length, 16);
  assert.match(
    html,
    /Placeholder photos and names, until real TipMe creators are added\./,
  );
  assert.match(html, /Creator name/);
  assert.doesNotMatch(html, /<a /, 'a placeholder is not a link');
  // the loop's second copy is hidden from screen readers
  assert.equal(
    (html.match(/class="person empty dup" aria-hidden="true"/g) ?? []).length,
    8,
  );
});

test('creator strip: off the home page until every card is a real person (owner, 29 Dec 2026)', () => {
  const real = { name: 'Ada', handle: 'ada', role: 'Barber', photo: '/a.jpg' };
  assert.equal(creatorsReady(CREATORS), false, 'placeholders are never shown');
  assert.equal(creatorsReady([]), false);
  assert.equal(creatorsReady([real, { ...real, photo: '' }]), false);
  assert.equal(creatorsReady([real, real]), true);
  assert.match(
    read('../src/components/landing/landing-page.tsx'),
    /\{creatorsReady\(CREATORS\) && \(\s*<>\s*<MarketingSheet page="people" \/>\s*<CreatorStrip \/>\s*<\/>\s*\)\}/,
  );
  // Hidden, it costs Home nothing: its styles are in a sheet of their own, loaded with it.
  assert.doesNotMatch(
    read('../src/components/landing/styles/sections.css'),
    /\.(person|people|peoplehead|peoplecap|belt)\b/,
  );
});

test('isPlaceholder and a real creator card', () => {
  const real = {
    name: 'Ada',
    handle: 'ada',
    role: 'Barber',
    city: 'Uyo',
    photo: '/a.jpg',
  };
  assert.equal(isPlaceholder(real), false);
  for (const k of ['name', 'handle', 'photo'])
    assert.equal(isPlaceholder({ ...real, [k]: '' }), true);
  const html = renderToStaticMarkup(h(CreatorCard, { c: real, dup: false }));
  assert.match(html, /<a href="\/@ada" class="person"/);
  assert.match(html, /alt="Ada"/);
  assert.match(html, /Barber · Uyo/);
  const dup = renderToStaticMarkup(h(CreatorCard, { c: real, dup: true }));
  assert.match(dup, /aria-hidden="true"/);
  assert.match(dup, /tabindex="-1"/);
});

test('hero: server h1 and lede, slots optional, poster inside #stage', () => {
  const bare = render(Hero);
  assert.match(bare, /<h1 id="h1">A little tip goes a long way\.<\/h1>/);
  assert.match(bare, /with no app and no account/);
  assert.match(bare, /id="stage"[^>]*>.*id="poster"/s);
  assert.doesNotMatch(bare, /id="claim"/);
  const full = render(Hero, {
    claimSlot: h('form', { id: 'claim' }),
    noteSlot: h('p', { id: 'note' }, 'Test mode'),
    stageSlot: h('canvas', { id: 'scene' }),
  });
  assert.match(full, /id="claim"/);
  assert.match(full, /id="note"/);
  assert.match(full, /id="stage".*id="scene"/s);
  assert.match(bare, /data-for="festive"/);
});

test('hero: the special-date chip is CSS-driven, never a guessed date', () => {
  const css = read('../src/components/landing/styles/sections.css');
  assert.match(css, /html\[data-special\] \.lp \.spec/);
  assert.match(css, /\[data-for='festive'\]/);
  assert.doesNotMatch(
    read('../src/components/landing/hero.tsx'),
    /new Date|Date\.now/,
  );
});

test('statement: every word server-rendered, highlight word marked, none lit', () => {
  const html = render(Statement);
  assert.equal(
    (html.match(/class="w"/g) ?? []).length,
    STATEMENT_WORDS.length - 1,
  );
  assert.match(html, /<span class="w p">taps\.<\/span>/);
  assert.doesNotMatch(html, /class="w on"|class="w p on"/);
  assert.match(html, /<p id="stmt" aria-hidden="true">/);
  assert.equal(
    text(html).replace(/\s/g, ''),
    'Theymadeyourday.Tellthemintwotaps.',
  );
});

test('wordmark: slide rows and the five letters carry the driver attributes', () => {
  const html = render(Wordmark);
  assert.match(html, /data-slide="0.35"/);
  assert.match(html, /data-slide="-0.35"/);
  assert.equal((html.match(/data-end=/g) ?? []).length, 5);
  assert.match(html, /aria-hidden="true"/);
});

test('nav: the links, sign-in route, claim target and a neutral theme button', () => {
  const html = render(Nav);
  for (const l of [
    '#how',
    '#pricing',
    '#faq',
    '#business',
    '/sign-in',
    '#claim',
  ])
    assert.match(html, new RegExp(`href="${l}"`));
  assert.match(html, />Claim your handle →</);
  assert.match(html, /<header>/);
  assert.match(html, /aria-label="Switch theme"/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('nav: the logo is the site’s own (heart mark, tipme and ™ from the brand masks), named TipMe', () => {
  const html = render(Nav);
  assert.match(
    html,
    /<a class="logo" href="#top" aria-label="TipMe"><span class="wordmark" aria-hidden="true"><\/span><\/a>/,
  );
  assert.doesNotMatch(html, /tip<span>me<\/span>/);
  // Its two parts follow the landing's theme: ink is the text colour, the accent is purple.
  const css = read('../src/components/landing/styles/sections.css');
  assert.match(
    css,
    /\.lp \.logo \{[^}]*--logo-ink: var\(--fg\);[^}]*--logo-accent: var\(--p\);/,
  );
  assert.match(css, /\.lp \.logo \.wordmark \{[^}]*height: \d+px/);
});

test('faq: the questions sit in the shell; only answer text waits for the live rates', () => {
  const src = read('../src/components/landing/faq.tsx');
  // A boundary around whole <details> puts a second open name="faq" group in the page while its
  // fallback shows; the browser then closes one and hydration no longer matches.
  for (const block of src.match(/<WithFees[\s\S]*?<\/WithFees>/g) ?? []) {
    assert.doesNotMatch(block, /<details/);
  }
  const html = render(Faq, { fees: new Promise(() => {}) });
  assert.equal((html.match(/<details/g) ?? []).length, 8);
  assert.equal((html.match(/<details open=""/g) ?? []).length, 1);
  assert.match(html, /5% of each tip on Free, or 3% on Pro/);
});

test('nav: phones get a menu button that opens a labelled dialog with every nav item', () => {
  const html = render(Nav);
  // Before the script runs (or without it) the button is a link to the panel, which CSS shows as
  // the page's target; once hydrated it is a button naming the panel and saying whether it is open.
  assert.match(
    html,
    /<a[^>]*class="menub"[^>]*href="#lp-menu"[^>]*aria-label="Menu"/,
  );
  const src = read('../src/components/landing/mobile-menu.tsx');
  assert.match(
    src,
    /<button[\s\S]*?className="menub"[\s\S]*?aria-expanded=\{open\}[\s\S]*?aria-controls="lp-menu"/,
  );
  const css = read('../src/components/landing/styles/sections.css');
  assert.match(
    css,
    /html:not\(\.js\) \.lp \.menu:target \{[^}]*visibility: visible/,
  );
  const panel = html.slice(html.indexOf('id="lp-menu"') - 200);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /aria-modal="true"/);
  assert.match(panel, /aria-label="Menu"/);
  const t = text(panel);
  for (const item of [
    'How it works',
    'Pricing',
    'FAQ',
    'Business',
    'Sign in',
    'Claim your handle →',
  ]) {
    assert.ok(t.includes(item), item);
  }
  for (const href of [
    '#how',
    '#pricing',
    '#faq',
    '#business',
    '/sign-in',
    '#claim',
  ]) {
    assert.ok(panel.includes(`href="${href}"`), href);
  }
  assert.match(panel, /aria-label="Close menu"/);
  // Its theme toggle is the same control with its own id (ids stay unique).
  assert.equal((html.match(/id="themeBtn"/g) ?? []).length, 1);
  assert.match(panel, /class="theme"/);
});

test('nav menu: slides in with transform only, springless ease; reduced motion fades', () => {
  const css = read('../src/components/landing/styles/sections.css');
  const rule = css.match(/\.lp \.menu \{[^}]*\}/)?.[0] ?? '';
  assert.match(rule, /transform: translateX\(100%\)/);
  assert.match(
    rule,
    /transition:[^;]*transform[^;]*cubic-bezier\(0\.2, 0\.7, 0\.2, 1\)/,
  );
  assert.doesNotMatch(rule, /transition:[^;]*\b(left|right|width)\b/);
  assert.match(
    css,
    /prefers-reduced-motion: reduce\)[^{]*\{[^@]*\.lp \.menu \{[^}]*transform: none/,
  );
  // Phones only: the button is hidden where the links show.
  assert.match(css, /\.lp \.menub \{[^}]*display: none/);
  const src = read('../src/components/landing/mobile-menu.tsx');
  assert.match(src, /Escape/);
  // Scroll lock: the menu marks <html>, and the page sheet stops the scroll while it is set.
  assert.match(src, /classList\.add\('menu-open'\)/);
  assert.match(
    read('../src/components/landing/styles/base.css'),
    /html\.menu-open:has\(\s*\.lp:not\([^{]*\{[^}]*overflow: hidden/,
  );
  assert.match(src, /\.focus\(\)/);
});

test('theme toggle source: saves tm-theme and labels both states', () => {
  const src = read('../src/components/landing/theme-toggle.tsx');
  assert.match(src, /THEME_KEY/);
  assert.match(
    src,
    /Switch to \$\{theme === 'dark' \? 'light' : 'dark'\} theme/,
  );
  // The flipping label says the state; aria-pressed on top would say it twice (owner ruling).
  assert.doesNotMatch(src, /aria-pressed/);
});

test('scene order: each rendered section carries the reference scene', () => {
  const want = [
    [Statement, 'purple'],
    [HowItWorks, 'base'],
    [PlayBento, 'lilac'],
    [LiveTips, 'base'],
    [MoneyJourney, 'ink'],
    [WhoCarousel, 'purple'],
    [CreatorStrip, 'base'],
    [BusinessBand, 'base'],
    [Pricing, 'base'],
    [Faq, 'base'],
  ];
  for (const [C, scene] of want) assert.deepEqual(scenes(render(C)), [scene]);
  // DESIGN §2 order across the sections this page renders so far: purple, ink, then base runs.
  const page = read('../src/components/landing/landing-page.tsx');
  const order = [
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
  assert.ok(at.every((i) => i > 0));
  assert.deepEqual(
    [...at].sort((a, b) => a - b),
    at,
  );
});

test('page shell: nav and footer outside <main>, one .lp wrapper, hero before the rest', () => {
  const page = read('../src/components/landing/landing-page.tsx');
  assert.doesNotMatch(page, /<main[^>]*className="lp"/);
  const i = (s) => page.indexOf(s);
  assert.ok(i('<div className="lp">') > 0);
  assert.ok(i('<Nav') > i('<div className="lp">'));
  assert.ok(i('<main id="main" tabIndex={-1}>') > i('<Nav'));
  assert.ok(i('<Hero') > i('<main'));
  assert.ok(i('</main>') > i('<Faq'));
  assert.ok(i('<Footer') > i('</main>'));
  assert.ok(i('<Wordmark') > i('<Footer'));
});

test('copy: no exclamation marks in any section text', () => {
  for (const C of [
    Hero,
    Statement,
    MoneyJourney,
    CreatorStrip,
    BusinessBand,
    Pricing,
    Faq,
    Footer,
    Nav,
  ])
    assert.doesNotMatch(text(render(C)), /!/);
  assert.ok(FAQ.every((f) => !/!/.test(f.q + f.a + (f.items ?? []).join(''))));
});

test('sections.css: every rule is scoped under .lp, none reads the page with :has', () => {
  const css = read('../src/components/landing/styles/sections.css').replace(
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
});

test('driver: per-element timers and queries scoped to .lp', () => {
  const src = read('../src/components/landing/landing-driver.tsx');
  assert.match(src, /new WeakMap/);
  assert.match(src, /clearTimeout/);
  assert.doesNotMatch(src, /document\.querySelectorAll/);
  assert.match(src, /querySelector<HTMLElement>\('\.lp'\)/);
});

test('home sheet loads the sections stylesheet', () => {
  assert.match(
    read('../src/components/marketing/sheets/home.tsx'),
    /landing\/styles\/sections\.css/,
  );
});

test('claim field: a visible focus ring on the pill (its input drops its own outline)', () => {
  const css = readFileSync(
    new URL('../src/components/landing/styles/sections.css', import.meta.url),
    'utf8',
  );
  assert.match(css, /\.lp \.field input \{[^}]*outline: none;/);
  assert.match(
    css,
    /\.lp \.field:focus-within \{\s*outline: 3px solid var\(--p\);\s*outline-offset: 3px;\s*\}/,
  );
});

test('money journey: the footnote is the reference div.small, not a p caught by .journey p', () => {
  const html = render(MoneyJourney);
  assert.match(
    html,
    /<div class="small journeynote">Illustration\. Your first withdrawal can take up to 30 minutes\.<\/div>/,
  );
});

const journeyPictures = () => {
  const html = render(MoneyJourney);
  return ['jsvg', 'jsvgm'].map(
    (id) => html.match(new RegExp(`<svg[^>]*id="${id}"[\\s\\S]*?</svg>`))[0],
  );
};

test('money journey: the mascot is the hub, named TipMe, on both pictures', () => {
  for (const svg of journeyPictures()) {
    assert.match(svg, /<g class="jmascot"[^>]*aria-label="TipMe"/);
    assert.match(svg, /<title>TipMe<\/title>/);
    const art = [...svg.matchAll(/<image[^>]*href="([^"]+)"/g)].map(
      (m) => m[1],
    );
    // Its face, two eyes, and the happy squeeze.
    assert.equal(art.length, 4);
    for (const src of new Set(art)) {
      const file = readFileSync(new URL(`../public${src}`, import.meta.url));
      assert.ok(file.length < 25_000, `${src}: ${file.length} bytes`);
    }
    assert.doesNotMatch(svg, /rx="(30|26)"/);
    assert.doesNotMatch(svg, />tipme</);
  }
  const all = [...render(MoneyJourney).matchAll(/ id="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.equal(new Set(all).size, all.length, 'ids are unique on the page');
});

test('money journey: every animation is one the browser will play, on the same loop', () => {
  for (const svg of journeyPictures()) {
    const tags = svg.match(/<animate[^>]*>/g);
    assert.equal(tags.length, 19);
    for (const tag of tags) {
      const list = (name) =>
        tag.match(new RegExp(` ${name}="([^"]+)"`))?.[1].split(';');
      const times = list('keyTimes').map(Number);
      // A browser drops an animation whose lists don't match, without a word.
      assert.equal((list('values') ?? list('keyPoints')).length, times.length);
      assert.equal(times[0], 0);
      assert.equal(times.at(-1), 1);
      assert.deepEqual(
        times,
        [...times].sort((a, b) => a - b),
        tag,
      );
      assert.match(tag, / dur="6\.4s"/);
      assert.match(tag, / begin="0s"/);
    }
  }
});

test('money journey: the mascot gulps as each coin lands, and squeezes before money leaves', () => {
  for (const svg of journeyPictures()) {
    const scale = svg.match(/<animateTransform[^>]*type="scale"[^>]*>/)[0];
    const times = scale
      .match(/keyTimes="([^"]+)"/)[1]
      .split(';')
      .map(Number);
    const values = scale.match(/values="([^"]+)"/)[1].split(';');
    const moves = svg.match(/<animateMotion[^>]*>/g).map((tag) =>
      tag
        .match(/keyTimes="([^"]+)"/)[1]
        .split(';')
        .map(Number),
    );
    assert.equal(moves.length, 6);
    for (const [, , lands] of moves.slice(0, 5)) {
      const next = times.findIndex((t) => t > lands);
      assert.ok(times[next] - lands < 0.02, 'it reacts at once');
      assert.notEqual(values[next], '1 1');
    }
    const squeezed = svg
      .match(/<animate [^>]*values="0;1;0;0"[^>]*>/)[0]
      .match(/keyTimes="([^"]+)"/)[1]
      .split(';')
      .map(Number);
    const leaves = moves[5][1];
    assert.ok(squeezed[1] < leaves && leaves < squeezed[2]);
  }
});

test('money journey: with reduced motion the picture stays still, on screen too', () => {
  const driver = read('../src/components/landing/landing-driver.tsx');
  assert.match(driver, /if \(x\.isIntersecting && !reduced\)/);
  assert.match(driver, /setCurrentTime\?\.\(JOURNEY_STILL\)/);
});

test('money journey: every dotted path ends at the heart’s centre, and the bank path leaves from it', () => {
  const html = render(MoneyJourney);
  const desk = html.match(/<svg[^>]*id="jsvg"[\s\S]*?<\/svg>/)[0];
  const mob = html.match(/<svg[^>]*id="jsvgm"[\s\S]*?<\/svg>/)[0];
  const ends = (svg, prefix) =>
    [
      ...svg.matchAll(
        new RegExp(`<path id="${prefix}\\d"[^>]*d="([^"]+)"`, 'g'),
      ),
    ].map((m) => m[1]);
  const d = ends(desk, 'p');
  assert.equal(d.length, 6);
  for (const p of d.slice(0, 5)) assert.match(p, /, 600 200$/);
  assert.match(d[5], /^M600 200 /);
  const m = ends(mob, 'm');
  assert.equal(m.length, 6);
  for (const p of m.slice(0, 5)) assert.match(p, /, 180 300$/);
  assert.match(m[5], /^M180 300 /);
});

test('money journey: an Onchain · ₿ pill tops the sources, purple like Lagos, with its own coin', () => {
  const html = render(MoneyJourney);
  const desk = html.match(/<svg[^>]*id="jsvg"[\s\S]*?<\/svg>/)[0];
  const mob = html.match(/<svg[^>]*id="jsvgm"[\s\S]*?<\/svg>/)[0];
  const labels = [
    ...desk.matchAll(
      /<text[^>]*text-anchor="middle" fill="[^"]+">([^<]+)<\/text>/g,
    ),
  ]
    .map((m) => m[1])
    .filter((t) => t.includes('·'));
  assert.deepEqual(labels, [
    'Onchain · ₿',
    'London · £',
    'New York · $',
    'Berlin · €',
    'Lagos · ₦',
  ]);
  // Filled purple with white text, as Lagos is.
  assert.match(
    desk,
    /fill="#7A32F9"><\/rect><text[^>]*fill="#ffffff">Onchain · ₿</,
  );
  assert.match(mob, /fill="#7A32F9"><\/rect><text[^>]*fill="#ffffff">Onchain</);
  // The ₿ coin rides its own path, on both pictures.
  assert.match(desk, />₿<\/text><animateMotion[\s\S]*?<mpath href="#p0">/);
  assert.match(mob, />₿<\/text><animateMotion[\s\S]*?<mpath href="#m0">/);
  // The tag and the coin only: no claims about how it works.
  assert.doesNotMatch(html, /bitcoin|crypto|wallet|blockchain/i);
});

test('money journey: no coin waits at the picture’s corner for its loop to begin', () => {
  const html = render(MoneyJourney);
  const begins = [...html.matchAll(/<animateMotion[^>]*begin="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.ok(begins.length >= 10);
  for (const b of begins) assert.ok(parseFloat(b) <= 0, b);
});

test('live fees wait behind small boundaries: the page never awaits them, the fallback states the starting rates', async () => {
  const page = read('../src/components/landing/landing-page.tsx');
  assert.match(page, /const fees = getPlanFees\(\);/);
  assert.doesNotMatch(page, /await getPlanFees/);
  assert.doesNotMatch(page, /export async function LandingPage/);
  // Still on its way: each region shows the starting rates (no empty space, nothing jumps).
  const pending = new Promise(() => {});
  const plans = render(Pricing, { fees: pending });
  assert.match(plans, /5% of each tip/);
  assert.match(plans, /3% of each tip/);
  assert.match(plans, /Go Pro for ₦3,000/);
  const faq = render(Faq, { fees: pending });
  assert.equal((faq.match(/<details/g) ?? []).length, 8);
  assert.match(faq, /5% of each tip on Free, or 3% on Pro/);
  for (const f of ['pricing', 'faq', 'play-bento'])
    assert.match(
      read(`../src/components/landing/${f}.tsx`),
      /<WithFees fees=\{fees\}>/,
    );
});
