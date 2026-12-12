import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { resolveContext } from '../src/lib/landing/context.ts';
import { resolveLite } from '../src/lib/landing/lite.ts';
import { LANDING_HEAD_SCRIPT } from '../src/lib/landing/head-script.ts';
import { applyLandingRoot } from '../src/lib/landing/root-state.ts';
import { resolveTheme, safeGet, safeSet } from '../src/lib/landing/theme.ts';
import { pageGuardProblems } from './shown-page.mjs';

const ctx = (search, extra = {}) =>
  resolveContext({
    now: new Date(2026, 5, 15, 10, 0, 0),
    search,
    timeZone: 'Africa/Lagos',
    language: 'en',
    ...extra,
  });

test('period comes from ?hour=', () => {
  for (const [hour, period] of [
    [8, 'morning'],
    [15, 'afternoon'],
    [19, 'evening'],
    [23, 'night'],
  ])
    assert.equal(ctx(`?hour=${hour}`).period, period);
  assert.equal(ctx('').period, 'morning');
});

test('local currency follows the time zone, ?cur= overrides, junk falls back to NGN', () => {
  const tz = (timeZone) => ctx('', { timeZone });
  assert.deepEqual(
    [tz('Africa/Lagos').local, tz('Africa/Lagos').sym],
    ['NGN', '₦'],
  );
  assert.equal(tz('Europe/London').local, 'GBP');
  assert.equal(tz('Europe/London').sym, '£');
  assert.equal(tz('America/New_York').local, 'USD');
  assert.equal(tz('America/New_York').sym, '$');
  assert.equal(tz('Europe/Berlin').local, 'EUR');
  assert.equal(tz('Europe/Berlin').sym, '€');
  assert.equal(ctx('?cur=xyz').local, 'NGN');
  assert.equal(ctx('?cur=eur', { timeZone: 'Africa/Lagos' }).local, 'EUR');
});

test('special dates', () => {
  const special = (d) => ctx(`?date=${d}`).special;
  assert.equal(special('12-20'), 'festive');
  assert.equal(special('01-06'), 'festive');
  assert.equal(special('01-07'), null);
  assert.equal(special('02-14'), 'valentine');
  assert.equal(special('10-01'), 'independence');
  assert.equal(special('none'), null);
});

test('resolveLite', () => {
  const lite = (o) => resolveLite({ search: '', coarse: false, ...o });
  assert.equal(lite({}), false);
  assert.equal(lite({ saveData: true }), true);
  assert.equal(lite({ effectiveType: '3g' }), true);
  assert.equal(lite({ effectiveType: '4g' }), false);
  assert.equal(lite({ deviceMemory: 2 }), true);
  assert.equal(lite({ hardwareConcurrency: 4, coarse: true }), true);
  assert.equal(lite({ hardwareConcurrency: 4, coarse: false }), false);
  assert.equal(lite({ saveData: true, search: '?lite=0' }), false);
  assert.equal(lite({ search: '?lite=1' }), true);
  // Automated browsers (tests, bots) get lite Home: the 3D only costs them CPU. ?lite=0 still wins.
  assert.equal(lite({ webdriver: true }), true);
  assert.equal(lite({ webdriver: true, search: '?lite=0' }), false);
  assert.equal(lite({ webdriver: false }), false);
});

test('resolveTheme', () => {
  assert.equal(resolveTheme(null, true), 'light');
  assert.equal(resolveTheme(null, false), 'dark');
  assert.equal(resolveTheme('dark', true), 'dark');
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('purple', true), 'light');
  assert.equal(resolveTheme('purple', false), 'dark');
});

test('safeGet and safeSet never throw', () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('blocked');
    },
  });
  try {
    assert.doesNotThrow(() => safeSet('k', 'v'));
    assert.equal(safeGet('k'), null);
  } finally {
    if (real) Object.defineProperty(globalThis, 'localStorage', real);
    else delete globalThis.localStorage;
  }
});

/** A stub <html>: attributes and classes only. */
function stubRoot() {
  const attrs = new Map();
  const classes = new Set();
  return {
    attrs,
    classes,
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    getAttribute: (k) => attrs.get(k) ?? null,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
  };
}

function stubWindow({
  search = '',
  saved = null,
  light = false,
  coarse = false,
  connection = {},
  deviceMemory,
  cores,
  webdriver,
  tz = 'Africa/Lagos',
  language = 'en-US',
} = {}) {
  const root = stubRoot();
  const win = {
    location: { search },
    document: { documentElement: root },
    navigator: {
      connection,
      deviceMemory,
      hardwareConcurrency: cores,
      language,
      webdriver,
    },
    matchMedia: (q) => ({
      matches: q.includes('prefers-color-scheme: light')
        ? light
        : q.includes('pointer: coarse')
          ? coarse
          : false,
    }),
    localStorage: {
      getItem: (k) => (k === 'tm-theme' ? saved : null),
      setItem() {},
    },
    Intl: {
      DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: tz }) }),
    },
  };
  win.window = win;
  return { win, root };
}

const stateOf = (root) => ({
  theme: root.attrs.get('data-theme'),
  period: root.attrs.get('data-period'),
  special: root.attrs.get('data-special') ?? null,
  lite: root.classes.has('lite'),
  js: root.classes.has('js'),
  landing: root.classes.has('tm-landing'),
});

const CASES = [
  { search: '?hour=8&date=none' },
  { search: '?hour=15&date=12-20', light: true, tz: 'Europe/London' },
  { search: '?hour=19&date=02-14&lite=1', saved: 'dark', light: true },
  { search: '?hour=23&date=10-01', saved: 'junk', tz: 'Europe/Berlin' },
  { search: '?hour=3&date=none&cur=gbp', connection: { saveData: true } },
  {
    search: '?hour=12&date=01-07',
    coarse: true,
    cores: 4,
    connection: { effectiveType: '4g' },
    tz: 'America/New_York',
  },
  { search: '?hour=9&date=none&lite=0', connection: { saveData: true } },
  { search: '?hour=14&date=none', tz: 'Europe/Berlin', language: 'de' },
  { search: '?hour=10&date=none', webdriver: true },
  { search: '?hour=10&date=none&lite=0', webdriver: true },
];

test('the head script sets the same state as the resolvers', () => {
  for (const c of CASES) {
    const { win, root } = stubWindow(c);
    const sandbox = {
      ...win,
      URLSearchParams,
      Date,
      Number,
      Intl: win.Intl,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(LANDING_HEAD_SCRIPT, sandbox);
    const search = c.search;
    const expectCtx = resolveContext({
      now: new Date(),
      search,
      timeZone: c.tz ?? 'Africa/Lagos',
      language: c.language ?? 'en-US',
    });
    const expectLite = resolveLite({
      search,
      saveData: c.connection?.saveData,
      effectiveType: c.connection?.effectiveType,
      deviceMemory: c.deviceMemory,
      hardwareConcurrency: c.cores,
      webdriver: c.webdriver,
      coarse: !!c.coarse,
    });
    const expectTheme = resolveTheme(c.saved ?? null, !!c.light);
    assert.deepEqual(
      stateOf(root),
      {
        theme: expectTheme,
        period: expectCtx.period,
        special: expectCtx.special,
        lite: expectLite,
        js: true,
        landing: true,
      },
      JSON.stringify(c),
    );
    assert.deepEqual(
      { ...sandbox.tmContext },
      { ...expectCtx },
      `tmContext ${JSON.stringify(c)}`,
    );
    assert.equal(sandbox.tmLite, expectLite, `tmLite ${JSON.stringify(c)}`);
  }
});

test('applyLandingRoot sets the state, and its cleanup removes all of it', () => {
  for (const c of CASES) {
    const { win, root } = stubWindow(c);
    const cleanup = applyLandingRoot(win);
    const expectCtx = resolveContext({
      now: new Date(),
      search: c.search,
      timeZone: c.tz ?? 'Africa/Lagos',
      language: c.language ?? 'en-US',
    });
    const s = stateOf(root);
    assert.equal(s.theme, resolveTheme(c.saved ?? null, !!c.light));
    assert.equal(s.period, expectCtx.period);
    assert.equal(s.special, expectCtx.special);
    assert.ok(s.js && s.landing);
    assert.deepEqual({ ...win.tmContext }, { ...expectCtx });
    root.setAttribute('data-scene', 'purple');
    cleanup();
    assert.equal(root.attrs.size, 0, JSON.stringify([...root.attrs]));
    assert.equal(root.classes.size, 0, JSON.stringify([...root.classes]));
  }
});

test('applyLandingRoot: matchMedia throwing still lets the connection signals decide lite', () => {
  const { win, root } = stubWindow({
    search: '?date=none',
    connection: { saveData: true },
  });
  win.matchMedia = () => {
    throw new Error('no matchMedia');
  };
  const cleanup = applyLandingRoot(win);
  assert.equal(root.classes.has('lite'), true);
  assert.equal(win.tmLite, true);
  cleanup();
});

const css = readFileSync(
  new URL('../src/components/landing/styles/base.css', import.meta.url),
  'utf8',
);

test('base.css: reveals are gated by html.js, reduced motion and overflow are handled', () => {
  assert.match(css, /html\.js \.rv:not\(\.in\)/);
  for (const [i, line] of css.split('\n').entries())
    if (/\.(rv|rl|rr|rs):not\(\.in\)/.test(line))
      assert.match(line, /html\.js /, `line ${i + 1} hides without html.js`);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /overflow-x:\s*clip/);
});

test('base.css: every document :has() rule carries the shown-page guard', () => {
  assert.deepEqual(pageGuardProblems(css, 'base.css'), []);
  assert.match(css, /html:has\(/);
});

test('landing page shell and sheet wiring', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const shell = read('../src/components/landing/landing-page.tsx');
  assert.match(shell, /LANDING_HEAD_SCRIPT/);
  assert.match(shell, /id="main"/);
  assert.match(shell, /tabIndex=\{-1\}/);
  assert.match(shell, /className="lp"/);
  assert.match(read('../src/app/page.tsx'), /<LandingPage/);
  const sheet = read('../src/components/marketing/sheets/home.tsx');
  assert.match(sheet, /landing\/styles\/base\.css/);
  assert.doesNotMatch(sheet, /marketing-v2|home\.css/);
});
