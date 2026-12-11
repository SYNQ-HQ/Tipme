import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickScene } from '../src/lib/landing/scenes.ts';
import {
  statementProgress,
  wordsOn,
  pinTravel,
} from '../src/lib/landing/statement.ts';
import {
  cleanHandle,
  claimHref,
  getHandle,
  setHandle,
  subscribeHandle,
} from '../src/lib/landing/handle.ts';
import { styledQr } from '../src/lib/landing/qr.ts';
import { resolveTheme } from '../src/lib/landing/theme.ts';
import {
  renderToStaticMarkup,
  createElement,
  Sticker,
  StyledQr,
  Pill,
  HandleText,
} from './landing-render.mjs';

test('pickScene: the last row crossing the middle wins, none is base', () => {
  const rows = [
    { top: -400, bottom: 300, scene: 'purple' },
    { top: 200, bottom: 700, scene: 'ink' },
    { top: 900, bottom: 1500, scene: 'lilac' },
  ];
  assert.equal(pickScene(rows, 800), 'ink');
  assert.equal(pickScene([], 800), 'base');
  assert.equal(
    pickScene([{ top: 1000, bottom: 1200, scene: 'ink' }], 800),
    'base',
  );
});

test('pickScene: bottom exactly at vh/2 - 40 is not chosen', () => {
  const vh = 800;
  assert.equal(
    pickScene([{ top: 0, bottom: vh / 2 - 40, scene: 'ink' }], vh),
    'base',
  );
  assert.equal(
    pickScene([{ top: 0, bottom: vh / 2 - 39, scene: 'ink' }], vh),
    'ink',
  );
  assert.equal(
    pickScene([{ top: vh / 2, bottom: 900, scene: 'lilac' }], vh),
    'lilac',
  );
});

test('statementProgress clamps to 0..1 and follows the reference formula', () => {
  assert.equal(statementProgress(5000, 300, 800), 0);
  assert.equal(statementProgress(-5000, 300, 800), 1);
  const p = statementProgress(600, 300, 800);
  assert.ok(Math.abs(p - (800 * 0.85 - 600) / (300 * 0.9)) < 1e-9);
});

test('wordsOn lights words as the reference does', () => {
  assert.equal(wordsOn(0, 10), 0);
  assert.equal(wordsOn(1, 10), 10);
  // prog * (count + 1) > i + 0.5
  assert.equal(wordsOn(0.5, 10), 5);
  assert.equal(wordsOn(0.05, 10), 1);
  assert.equal(wordsOn(0.04, 10), 0);
});

test('pinTravel is 0 when reduced or on a small window, overflow otherwise', () => {
  const base = { reduced: false, width: 1440, height: 900, overflow: 640 };
  assert.equal(pinTravel(base), 640);
  assert.equal(pinTravel({ ...base, width: 859 }), 0);
  assert.equal(pinTravel({ ...base, width: 860 }), 640);
  assert.equal(pinTravel({ ...base, height: 619 }), 0);
  assert.equal(pinTravel({ ...base, reduced: true }), 0);
  assert.equal(pinTravel({ ...base, overflow: -5 }), 0);
});

test('cleanHandle and claimHref', () => {
  assert.equal(cleanHandle('  @Chidi_Cuts '), 'chidi_cuts');
  assert.equal(cleanHandle('<img onerror=x>'), 'imgonerrorx');
  assert.equal(cleanHandle('a'.repeat(40)).length, 30);
  assert.equal(claimHref('Chidi_Cuts'), '/sign-up?handle=chidi_cuts');
  assert.equal(claimHref('ab'), null);
  assert.equal(claimHref(''), null);
});

test('setHandle notifies subscribers even when storage throws', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    },
  });
  try {
    let calls = 0;
    const off = subscribeHandle(() => calls++);
    setHandle('  @Ada_Lovelace ');
    assert.equal(calls, 1);
    assert.equal(getHandle(), 'ada_lovelace');
    off();
    setHandle('other');
    assert.equal(calls, 1);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('setHandle with an empty name forgets the remembered one', () => {
  const store = new Map([['tm-handle', 'ada']]);
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    },
  });
  try {
    setHandle('Grace');
    assert.equal(store.get('tm-handle'), 'grace');
    setHandle('  @ ');
    assert.equal(getHandle(), '');
    assert.equal(store.has('tm-handle'), false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('styledQr is deterministic and every style has three finder patterns', () => {
  const styles = [
    'plain',
    'round-heart',
    'diamond',
    'square-t',
    'dot-t',
    'purple-heart',
  ];
  for (const s of styles) {
    const a = styledQr(s, 11);
    assert.deepEqual(a, styledQr(s, 11));
    assert.equal(a.viewBox, '0 0 21 21');
    assert.equal(a.paths.filter((p) => p.cls === 'eye').length, 3);
  }
  assert.notDeepEqual(styledQr('dot-t', 11), styledQr('dot-t', 12));
});

test('Sticker is decorative and StyledQr is labelled', () => {
  for (const kind of ['heart', 'coin', 'bell']) {
    const html = renderToStaticMarkup(createElement(Sticker, { kind }));
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /class="stk/);
  }
  const qr = renderToStaticMarkup(
    createElement(StyledQr, {
      style: 'round-heart',
      seed: 11,
      label: 'Placeholder QR',
    }),
  );
  assert.match(qr, /Placeholder QR/);
  assert.match(qr, /<svg/);
});

test('Pill renders a link or a button; HandleText falls back to the default', () => {
  assert.match(
    renderToStaticMarkup(
      createElement(Pill, { href: '/pro', variant: 'purple' }, 'Go Pro'),
    ),
    /<a[^>]*href="\/pro"[^>]*class="pill pill-purple"|class="pill pill-purple"[^>]*href="\/pro"/,
  );
  assert.match(
    renderToStaticMarkup(createElement(Pill, null, 'Hi')),
    /<button[^>]*type="button"/,
  );
  assert.match(
    renderToStaticMarkup(createElement(HandleText, { kind: 'h' })),
    /@yourname/,
  );
  assert.match(
    renderToStaticMarkup(createElement(HandleText, { kind: 'i' })),
    /^Y$/,
  );
});

test('resolveTheme: a saved choice wins, otherwise the system setting', () => {
  assert.equal(resolveTheme(null, false), 'dark');
  assert.equal(resolveTheme(null, true), 'light');
  assert.equal(resolveTheme('light', false), 'light');
  assert.equal(resolveTheme('bogus', true), 'light');
});

test('scroll bus: frames reach subscribers with the change in position, and stop after unsubscribe', async () => {
  const { emitScroll, subscribeScroll, resetScroll } =
    await import('../src/lib/landing/scroll-bus.ts');
  const seen = [];
  const off = subscribeScroll((y, dy) => seen.push([y, dy]));
  emitScroll(100);
  emitScroll(160);
  emitScroll(150);
  off();
  emitScroll(900);
  resetScroll();
  assert.deepEqual(seen, [
    [100, 0],
    [160, 60],
    [150, -10],
  ]);
});

test('claimSubmit: empty shakes, short hints, a good name goes with its href', async () => {
  const { claimSubmit } = await import('../src/lib/landing/handle.ts');
  assert.deepEqual(claimSubmit(''), { kind: 'empty' });
  assert.deepEqual(claimSubmit('  @ '), { kind: 'empty' });
  assert.deepEqual(claimSubmit('ab'), { kind: 'short' });
  assert.deepEqual(claimSubmit('@Ada_9'), {
    kind: 'go',
    href: '/sign-up?handle=ada_9',
  });
});
