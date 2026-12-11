import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  coinHomes,
  coinSize,
  separateCoins,
  stepCoin,
} from '../src/lib/landing/coins.ts';
import {
  renderToStaticMarkup,
  createElement,
  FinalCta,
} from './landing-render.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

test('coinHomes: on a phone four coins sit in the corners and the ₿ coin at the top centre', () => {
  const all = coinHomes(390, 844);
  assert.equal(all.length, 5);
  const homes = all.slice(0, 4);
  const s = coinSize(390);
  assert.equal(s, 62);
  const corners = [
    [0, 0],
    [390, 0],
    [0, 844],
    [390, 844],
  ];
  for (const h of homes) {
    const cx = h.x + s / 2;
    const cy = h.y + s / 2;
    assert.ok(
      corners.some(
        ([x, y]) => Math.abs(cx - x) <= 90 && Math.abs(cy - y) <= 90,
      ),
      `${JSON.stringify(h)} is not near a corner`,
    );
    assert.ok(h.x >= 0 && h.x + s <= 390 && h.y >= 0 && h.y + s <= 844);
  }
  // Above the heading (the phone box has 150px of padding over it), between the two top coins.
  const b = all[4];
  assert.ok(Math.abs(b.x + s / 2 - 195) < 1, 'centred');
  assert.ok(b.y >= 0 && b.y + s <= 120, `top: ${b.y}`);
});

test('coinHomes: no two coins rest on each other, on phones and desktops', () => {
  for (const [w, h] of [
    [360, 520],
    [390, 470],
    [600, 520],
    [700, 476],
    [1024, 476],
    [1440, 476],
    [1440, 900],
  ]) {
    const s = coinSize(w);
    const homes = coinHomes(w, h);
    for (let i = 0; i < homes.length; i++)
      for (let j = i + 1; j < homes.length; j++)
        assert.ok(
          Math.hypot(homes[i].x - homes[j].x, homes[i].y - homes[j].y) >= s,
          `${w}x${h}: coins ${i} and ${j}`,
        );
  }
});

test('coinHomes: desktop is the reference four spots (7/16, 9/22, 16/12, 14/10 percent) and the ₿ coin (right 4, bottom 4)', () => {
  const homes = coinHomes(1440, 900);
  assert.equal(homes.length, 5);
  assert.equal(coinSize(1440), 140);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);
  near(homes[0].x, 1440 * 0.07);
  near(homes[0].y, 900 * 0.16);
  near(homes[1].x, 1440 - 1440 * 0.09 - 140);
  near(homes[1].y, 900 * 0.22);
  near(homes[2].x, 1440 - 1440 * 0.16 - 140);
  near(homes[2].y, 900 - 900 * 0.12 - 140);
  near(homes[3].x, 1440 * 0.14);
  near(homes[3].y, 900 - 900 * 0.1 - 140);
  near(homes[4].x, 1440 - 1440 * 0.04 - 140);
  near(homes[4].y, 900 - 900 * 0.04 - 140);
});

test('coinSize follows clamp(70px, 10vw, 140px) above 600px', () => {
  assert.equal(coinSize(700), 70);
  assert.equal(coinSize(1000), 100);
  assert.equal(coinSize(2000), 140);
});

test('stepCoin: a coin reverses at a wall and stays in the box', () => {
  const box = { w: 400, h: 300, r: 35 };
  const right = stepCoin(
    { x: 320, y: 100, vx: 20, vy: 0, held: false },
    box,
    16.667,
  );
  assert.ok(right.vx < 0);
  assert.ok(right.x <= box.w - 2 * box.r);
  const left = stepCoin(
    { x: 2, y: 100, vx: -20, vy: 0, held: false },
    box,
    16.667,
  );
  assert.ok(left.vx > 0 && left.x >= 0);
  const floor = stepCoin(
    { x: 100, y: 228, vx: 0, vy: 30, held: false },
    box,
    16.667,
  );
  assert.ok(floor.vy < 0 && floor.y <= box.h - 2 * box.r);
  const top = stepCoin(
    { x: 100, y: 1, vx: 0, vy: -30, held: false },
    box,
    16.667,
  );
  assert.ok(top.vy > 0 && top.y >= 0);
});

test('stepCoin: friction slows a free coin, a held coin does not move by itself', () => {
  const box = { w: 800, h: 600, r: 35 };
  const free = stepCoin(
    { x: 100, y: 100, vx: 10, vy: 0, held: false },
    box,
    16.667,
  );
  assert.ok(free.x > 100 && free.vx < 10 && free.vx > 0);
  const held = stepCoin(
    { x: 100, y: 100, vx: 10, vy: 5, held: true },
    box,
    16.667,
  );
  assert.equal(held.x, 100);
  assert.equal(held.y, 100);
  assert.equal(held.held, true);
});

test('separateCoins pushes two overlapping coins apart', () => {
  const a = { x: 100, y: 100, vx: 2, vy: 0, held: false };
  const b = { x: 110, y: 100, vx: -2, vy: 0, held: false };
  separateCoins(a, b, 35, 35);
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) > 10);
  const far = { x: 500, y: 500, vx: 0, vy: 0, held: false };
  const before = { ...far };
  separateCoins(a, far, 35, 35);
  assert.deepEqual(far, before);
});

test('FinalCta renders the heading, the link to /sign-up, the shader box (no canvas: the shader makes its own) and five decorative coins', () => {
  const html = renderToStaticMarkup(createElement(FinalCta));
  assert.match(html, /<h2[^>]*id="finH"[^>]*>Get your link\.<\/h2>/);
  assert.match(html, /<section[^>]*id="final"/);
  assert.match(html, /aria-labelledby="finH"/);
  assert.match(html, /<div[^>]*id="fx"[^>]*aria-hidden="true"[^>]*><\/div>/);
  assert.doesNotMatch(html, /<canvas/);
  assert.match(html, /<a[^>]*href="\/sign-up(\?[^"]*)?"[^>]*id="finalCta"/);
  // The default name is for show only: with nothing typed the link claims no handle.
  assert.match(html, /Claim @utee/);
  assert.match(html, /<a[^>]*href="\/sign-up"[^>]*id="finalCta"/);
  assert.doesNotMatch(html, /yourname/);
  assert.equal((html.match(/class="orb o\d"/g) ?? []).length, 5);
  assert.equal(
    (html.match(/class="orb o\d"[^>]*aria-hidden="true"/g) ?? []).length,
    5,
  );
  assert.deepEqual(
    [...html.matchAll(/class="orb o\d"[^>]*>([^<]+)</g)].map((m) => m[1]),
    ['₦', '$', '€', '£', '₿'],
  );
  assert.match(html, /Grab a coin and throw it\./);
  assert.doesNotMatch(html, /!/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test('the shader is reached only through import() and never in lite mode; no drawing tmBurst', () => {
  const fx = read('src/components/landing/final-fx.tsx');
  assert.match(fx, /import\(\s*['"]\.\/final-shader['"]\s*\)/);
  assert.doesNotMatch(fx, /^\s*import[^(\n]*final-shader/m);
  assert.match(fx, /tmLite/);
  assert.match(fx, /requestIdleCallback/);
  assert.match(fx, /'load'/);
  assert.match(fx, /prefers-reduced-motion/);
  assert.match(fx, /data-fx|dataset\.fx/);
  assert.doesNotMatch(fx, /tmBurst/);
  assert.doesNotMatch(fx, /addEventListener\(\s*['"]scroll['"]/);
  const sh = read('src/components/landing/final-shader.ts');
  assert.match(sh, /IntersectionObserver/);
  assert.match(sh, /cancelAnimationFrame/);
  assert.match(sh, /loseContext|WEBGL_lose_context/);
  assert.doesNotMatch(sh, /new Function|eval\(/);
  assert.doesNotMatch(sh, /tmBurst/);
  for (const f of [fx, sh]) assert.doesNotMatch(f, /scroll['"]/);
});

test('final CTA styles: corners on phones, lite gradient, coins sit under the text', () => {
  const css = read('src/components/landing/styles/sections.css');
  assert.match(css, /\.lp #final \.orb\.o1:not\(\.free\)/);
  // The fifth (₿) coin has its own phone spot: the top centre.
  assert.match(
    css,
    /\.lp #final \.orb\.o5:not\(\.free\)\s*\{[^}]*left: calc\(50% - 31px\)/,
  );
  assert.match(css, /html\.lite \.lp \.final/);
  assert.match(css, /\.lp \.final\[data-fx='off'\]/);
  assert.doesNotMatch(css, /\.nogl/);
});

test('landing page mounts the final CTA after the FAQ', () => {
  const page = read('src/components/landing/landing-page.tsx');
  assert.match(page, /<FinalCta\s*\/>/);
  assert.ok(page.indexOf('<Faq fees={fees} />') < page.indexOf('<FinalCta />'));
});

// ---- the shader and the coins across a hide and show (Next keeps "/" hidden in React's Activity:
// effects clean up on hide and run again on show) ----

/** A fake browser just big enough for mountFinalShader: WebGL calls are no-ops that record a lost context. */
function fakeBrowser() {
  const frames = new Map();
  let nextFrame = 1;
  const winListeners = {};
  let io;
  const makeCanvas = () => {
    const canvas = {
      tagName: 'CANVAS',
      style: {},
      width: 0,
      height: 0,
      lost: false,
      parent: null,
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 400,
      }),
      remove() {
        if (!canvas.parent) return;
        canvas.parent.children.splice(
          canvas.parent.children.indexOf(canvas),
          1,
        );
        canvas.parent = null;
      },
      getContext() {
        if (canvas.lost) return null;
        const gl = new Proxy(
          {
            getShaderParameter: () => true,
            getProgramParameter: () => true,
            createProgram: () => ({}),
            createShader: () => ({}),
            createBuffer: () => ({}),
            getAttribLocation: () => 0,
            getUniformLocation: () => ({}),
            getExtension: (n) =>
              n === 'WEBGL_lose_context'
                ? { loseContext: () => (canvas.lost = true) }
                : null,
          },
          {
            get: (t, k) =>
              k in t
                ? t[k]
                : typeof k === 'string' && /^[A-Z_]+$/.test(k)
                  ? 1
                  : () => undefined,
          },
        );
        return gl;
      },
    };
    return canvas;
  };
  const host = {
    children: [],
    appendChild(c) {
      c.parent = host;
      host.children.push(c);
      return c;
    },
  };
  const fin = {
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
  };
  const globals = {
    document: { createElement: (t) => (t === 'canvas' ? makeCanvas() : {}) },
    window: {
      devicePixelRatio: 1,
      addEventListener: (n, f) => (winListeners[n] ??= new Set()).add(f),
      removeEventListener: (n, f) => winListeners[n]?.delete(f),
    },
    requestAnimationFrame: (f) => {
      frames.set(nextFrame, f);
      return nextFrame++;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    IntersectionObserver: class {
      constructor(cb) {
        io = cb;
      }
      observe() {}
      disconnect() {}
    },
  };
  const saved = {};
  for (const k of Object.keys(globals)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, {
      value: globals[k],
      configurable: true,
      writable: true,
    });
  }
  return {
    fin,
    host,
    frames,
    intersect: (on) => io([{ isIntersecting: on }]),
    resize: () => winListeners.resize?.forEach((f) => f()),
    restore() {
      for (const [k, d] of Object.entries(saved))
        if (d) Object.defineProperty(globalThis, k, d);
        else delete globalThis[k];
    },
  };
}

test('the shader draws on a canvas of its own inside the host, so a show after a hide starts clean', async () => {
  const { mountFinalShader } =
    await import('../src/components/landing/final-shader.ts');
  const b = fakeBrowser();
  try {
    const stop = mountFinalShader(b.fin, b.host, false);
    assert.equal(typeof stop, 'function', 'WebGL started');
    assert.equal(b.host.children.length, 1, 'one canvas, made by the shader');
    const first = b.host.children[0];
    assert.equal(first.tagName, 'CANVAS');
    stop();
    assert.equal(b.host.children.length, 0, 'cleanup takes its canvas away');
    assert.equal(first.lost, true, 'and gives its context back');
    // Shown again: a fresh canvas with a live context, not the lost one.
    const again = mountFinalShader(b.fin, b.host, false);
    assert.equal(typeof again, 'function', 'WebGL starts again after a hide');
    assert.equal(b.host.children.length, 1);
    assert.notEqual(b.host.children[0], first);
    again();
  } finally {
    b.restore();
  }
});

test('the shader keeps one frame chain through a resize', async () => {
  const { mountFinalShader } =
    await import('../src/components/landing/final-shader.ts');
  const b = fakeBrowser();
  try {
    const stop = mountFinalShader(b.fin, b.host, false);
    b.intersect(true);
    assert.equal(b.frames.size, 1, 'on screen: one frame pending');
    b.resize();
    b.resize();
    assert.equal(b.frames.size, 1, 'a resize does not start a second chain');
    stop();
    assert.equal(b.frames.size, 0);
  } finally {
    b.restore();
  }
});

test('a thrown coin goes back to its CSS spot when the effect cleans up', async () => {
  const { keepCoinSpot } = await import('../src/lib/landing/coins.ts');
  const classes = new Set(['orb', 'o2']);
  const attrs = new Map([['data-par', '-0.25']]);
  const el = {
    style: {
      left: '',
      top: '22%',
      right: '9%',
      bottom: '',
      translate: '0px 12px',
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
    },
    getAttribute: (n) => attrs.get(n) ?? null,
    setAttribute: (n, v) => attrs.set(n, String(v)),
    removeAttribute: (n) => attrs.delete(n),
  };
  const restore = keepCoinSpot(el);
  // What freeing and throwing does to it (final-fx.tsx freeAll, pointer handlers).
  el.removeAttribute('data-par');
  el.style.translate = '';
  el.classList.add('free', 'held', 'pop');
  el.style.right = el.style.bottom = 'auto';
  el.style.left = '310.0px';
  el.style.top = '48.5px';
  restore();
  assert.deepEqual([...classes].sort(), ['o2', 'orb']);
  assert.equal(attrs.get('data-par'), '-0.25');
  assert.deepEqual(
    { ...el.style },
    { left: '', top: '22%', right: '9%', bottom: '', translate: '0px 12px' },
  );
});
