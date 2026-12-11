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

test('coinHomes: on a phone every coin sits in a corner', () => {
  const homes = coinHomes(390, 844);
  assert.equal(homes.length, 4);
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
});

test('coinHomes: desktop is the reference four spots (7/16, 9/22, 16/12, 14/10 percent)', () => {
  const homes = coinHomes(1440, 900);
  assert.equal(homes.length, 4);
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

test('FinalCta renders the heading, the link to /sign-up, the canvas and four decorative coins', () => {
  const html = renderToStaticMarkup(createElement(FinalCta));
  assert.match(html, /<h2[^>]*id="finH"[^>]*>Get your link\.<\/h2>/);
  assert.match(html, /<section[^>]*id="final"/);
  assert.match(html, /aria-labelledby="finH"/);
  assert.match(html, /<canvas[^>]*id="fx"[^>]*aria-hidden="true"/);
  assert.match(html, /<a[^>]*href="\/sign-up(\?[^"]*)?"[^>]*id="finalCta"/);
  assert.match(html, /Claim @yourname/);
  assert.equal((html.match(/class="orb o\d"/g) ?? []).length, 4);
  assert.equal(
    (html.match(/class="orb o\d"[^>]*aria-hidden="true"/g) ?? []).length,
    4,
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
  assert.match(css, /html\.lite \.lp \.final/);
  assert.match(css, /\.lp \.final\[data-fx='off'\]/);
  assert.doesNotMatch(css, /\.nogl/);
});

test('landing page mounts the final CTA after the FAQ', () => {
  const page = read('src/components/landing/landing-page.tsx');
  assert.match(page, /<FinalCta\s*\/>/);
  assert.ok(page.indexOf('<Faq fees={fees} />') < page.indexOf('<FinalCta />'));
});
