import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The poster dashboard's frame (plan 2026-12-12-dashboard-home-fidelity, Task 1). The dashboard
// layout links this sheet on every dashboard page, so every rule sits under .dps (the frame's
// <main>), apart from the guarded document rules that hide the site header and footer and paint
// the page purple while a shown poster frame is on it. With the switch off nothing here applies.

const css = readFileSync(
  new URL(
    '../src/components/dashboard-poster/dashboard-poster-shell.css',
    import.meta.url,
  ),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Every block in the sheet: { head, body, parents }, body without nested blocks. */
function blocks(text) {
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push({
        head: text
          .slice(start, i)
          .trim()
          .replace(/\s+/g, ' ')
          .replace(/\( /g, '(')
          .replace(/ \)/g, ')'),
        bodyStart: i + 1,
      });
      start = i + 1;
    } else if (text[i] === '}') {
      const open = stack.pop();
      let body = '';
      let depth = 0;
      for (const ch of text.slice(open.bodyStart, i)) {
        if (ch === '{') depth += 1;
        if (depth === 0) body += ch;
        if (ch === '}') depth -= 1;
      }
      found.push({
        head: open.head,
        body: body.replace(/\s+/g, ' ').trim(),
        parents: stack.map((s) => s.head),
      });
      start = i + 1;
    }
  }
  return found;
}

const all = blocks(css);
const declarations = (body) =>
  body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':');
      return [d.slice(0, at).trim(), d.slice(at + 1).trim()];
    });

/** Splits a selector list on its top-level commas (not those inside :not(…) or :is(…)). */
function selectors(head) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < head.length; i += 1) {
    if (head[i] === '(') depth += 1;
    if (head[i] === ')') depth -= 1;
    if (head[i] === ',' && depth === 0) {
      out.push(head.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(head.slice(from).trim());
  return out;
}

/** The declarations of every top-level rule whose selector list names `selector`. */
const rule = (selector) =>
  new Map(
    all
      .filter(
        ({ head, parents }) =>
          parents.length === 0 && selectors(head).includes(selector),
      )
      .flatMap(({ body }) => declarations(body)),
  );

const GUARDS = [
  "[style*='display: none']",
  "[style*='display:none']",
  "[style*='display: none'] *",
  "[style*='display:none'] *",
];

test('every rule is scoped to .dps', () => {
  assert.ok(all.length > 10, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of selectors(head))
      assert.match(
        selector,
        /^(\.dps(?![\w-])|html:has\(\.dps(?![\w-]))/,
        `"${selector}" is not under .dps`,
      );
  }
});

test('the site header and footer hide only while a shown .dps is on the page', () => {
  const hide = all.filter(
    ({ head }) =>
      head.includes('html:has(.dps') &&
      head.includes('.site-header') &&
      head.includes('.site-footer'),
  );
  assert.equal(hide.length, 1, 'one rule hides the header and footer');
  assert.equal(
    new Map(declarations(hide[0].body)).get('display'),
    'none',
    'it hides them',
  );
  const marker = hide[0].head.replace(/\s+/g, ' ');
  for (const guard of GUARDS)
    assert.ok(marker.includes(guard), `the marker lacks the ${guard} guard`);
  // Every document rule carries the same guard (test/shown-page.test.mjs checks the form too).
  for (const { head } of all.filter(({ head }) => head.includes('html:has(')))
    for (const guard of GUARDS)
      assert.ok(head.includes(guard), `${head} lacks the ${guard} guard`);
});

test('tabs and icon buttons are at least 44px', () => {
  assert.equal(rule('.dps .dps-tabs a').get('min-height'), '44px');
  const icon = rule('.dps .dps-icon');
  assert.equal(icon.get('width'), '44px');
  assert.equal(icon.get('height'), '44px');
});

// Owner override, 12 Dec 2026: "The reference and the dashboard skill wins." Type sizes are the
// reference's own, never raised (crisp-text.test.mjs exempts the poster sheets by name).
test('type sizes are the reference’s', () => {
  assert.equal(rule('.dps .dps-logo').get('font-size'), '28px');
  assert.equal(rule('.dps .dps-logo').get('font-weight'), '800');
  assert.equal(rule('.dps .dps-tabs a').get('font-size'), '14px');
  assert.equal(rule('.dps .dps-tabs a').get('font-weight'), '700');
});

/** Declarations of `selector` inside blocks nested in an at-rule whose head matches `at`. */
const ruleIn = (at, selector) =>
  new Map(
    all
      .filter(
        ({ head, parents }) =>
          parents.some((p) => at.test(p)) && selectors(head).includes(selector),
      )
      .flatMap(({ body }) => declarations(body)),
  );
// The tab bar shows up to 1100px, where the tabs hide (review C1; the reference starts it at 1023px).
const PHONE = /^@media \(max-width: 1100px\)$/;

test('the tab bar is the reference’s', () => {
  const bar = ruleIn(PHONE, '.dps .dps-tabbar');
  assert.equal(bar.get('height'), '68px');
  assert.equal(bar.get('border-radius'), '26px');
  assert.equal(bar.get('grid-template-columns'), 'repeat(5, 1fr)');
  assert.equal(bar.get('display'), 'grid');
  const qr = ruleIn(PHONE, '.dps .dps-qrb');
  assert.equal(qr.get('width'), '62px');
  assert.equal(qr.get('height'), '62px');
  assert.equal(qr.get('border-radius'), '22px');
  assert.equal(qr.get('top'), '-14px');
  // The tab bar's link reset (.dps .dps-tabbar a/button, 0,2,1) beats .dps .dps-qrb (0,2,0), so the
  // tile's paint lives in a rule at least as specific as the reset: solid purple, white glyph.
  const qrWins = ruleIn(PHONE, '.dps .dps-tabbar .dps-qrb');
  assert.equal(qrWins.get('background'), 'var(--p)');
  assert.equal(qrWins.get('color'), '#ffffff');
  // The reference's tab bar sits outside the scene, so its ring is the page colour, not the purple scene's.
  assert.match(qrWins.get('box-shadow'), /0 0 0 5px var\(--dps-page-bg\)/);
  assert.equal(qr.get('background'), undefined);
  // Shown only on phones: outside that media block the bar is hidden.
  const outside = all.filter(
    ({ head, parents }) =>
      !parents.some((p) => PHONE.test(p)) &&
      selectors(head).includes('.dps .dps-tabbar'),
  );
  for (const { body } of outside)
    assert.equal(new Map(declarations(body)).get('display'), 'none');
  assert.equal(ruleIn(PHONE, '.dps .dps-me').get('display'), 'none');
});

test('the More sheet is the reference’s', () => {
  const sheet = rule('.dps .dps-sheet');
  assert.equal(sheet.get('width'), 'min(480px, 100%)');
  assert.equal(rule('.dps .dps-sheet h2').get('font-size'), '19px');
  assert.equal(rule('.dps .dps-sheet h2').get('font-weight'), '600');
  const phone = ruleIn(/^@media \(max-width: 700px\)$/, '.dps .dps-sheet');
  assert.equal(phone.get('border-radius'), '28px 28px 0 0');
});

test('every width has a nav: the tab bar shows wherever the tabs hide (review C1)', () => {
  const hide = css.match(
    /@media \(max-width: (\d+)px\) \{\s*\.dps \.dps-tabs \{\s*display: none;/,
  );
  assert.ok(hide, 'the tabs hide at some width');
  // The media block the fixed tab bar sits in: the last one opened before it.
  const at = css.search(/\.dps \.dps-tabbar \{\s*position: fixed;/);
  assert.notEqual(at, -1, 'the tab bar is fixed below some width');
  const bar = [
    ...css.slice(0, at).matchAll(/@media \(max-width: (\d+)px\) \{/g),
  ].at(-1);
  assert.equal(Number(bar[1]), Number(hide[1]));
});

test('a visible focus ring on the purple scene and the dark theme (review I3)', () => {
  const flat = css.replace(/\s+/g, ' ');
  for (const scope of [
    ".dps[data-scene='purple'] .dps-nav :focus-visible",
    ".dps[data-scene='purple'] .dps-tabbar :focus-visible",
    ".dps[data-scene='purple'] .dp-stkfab:focus-visible",
    ".dps[data-theme='dark'] .dps-nav :focus-visible",
  ])
    assert.ok(flat.includes(scope), scope);
  assert.match(
    flat,
    /\.dps\[data-theme='dark'\] \.dps-nav :focus-visible \{ outline: 3px solid #fff(fff)?; outline-offset: 4px; \}/,
  );
});

test('Test mode is the reference’s .proto chip on one line; its detail stays out of the row', () => {
  const pill = rule('.dps .test-pill summary');
  assert.equal(pill.get('font-weight'), '800');
  assert.equal(pill.get('font-size'), '12.5px');
  assert.equal(pill.get('white-space'), 'nowrap');
  // Like the reference's short .proto chip: the detail never widens the top row (it overflowed at
  // 1440px); the open chip's sentence still says what test mode means.
  assert.equal(rule('.dps .test-pill__detail').get('display'), 'none');
});

/** WCAG 2.x contrast of two #rrggbb colours. */
function contrast(a, b) {
  const lum = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** #rrggbb or rgba(r, g, b, a) → [r, g, b, a]. */
function rgba(value) {
  if (value.startsWith('#'))
    return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).concat(1);
  const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number);
  return [r, g, b, a];
}
const hex = ([r, g, b]) =>
  `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
/** `top` laid over the opaque `under`. */
const over = (top, under) => {
  const [r, g, b, a] = rgba(top);
  const u = rgba(under);
  return hex([
    r * a + u[0] * (1 - a),
    g * a + u[1] * (1 - a),
    b * a + u[2] * (1 - a),
  ]);
};

test('Test mode reads 4.5:1 wherever it sits: every scene, light and dark (review of #554, I2)', () => {
  // The pill takes its pair from the ground it sits on, not the theme.
  const pill = rule('.dps .test-pill summary');
  assert.equal(pill.get('background'), 'var(--test-pill-bg)');
  assert.equal(pill.get('color'), 'var(--test-pill-fg)');
  // The cascade, in the sheet's order: the frame's light tokens, dark, then a scene's own (each
  // scene block sits after the dark one, so a scene's tokens win in both themes).
  const blocks = {
    light: rule('.dps'),
    dark: rule(".dps[data-theme='dark']"),
    purple: rule(".dps[data-scene='purple']"),
    lilac: rule(".dps[data-scene='lilac']"),
    ink: rule(".dps[data-scene='ink']"),
  };
  const token = (scene, theme, name) =>
    (scene && blocks[scene].get(name)) ||
    (theme === 'dark' && blocks.dark.get(name)) ||
    blocks.light.get(name);
  const seen = [];
  for (const theme of ['light', 'dark'])
    for (const scene of [null, 'purple', 'lilac', 'ink']) {
      const ground = token(scene, theme, '--bg');
      const tint = over(token(scene, theme, '--test-pill-bg'), ground);
      const ink = token(scene, theme, '--test-pill-fg');
      const ratio = contrast(over(ink, tint), tint);
      seen.push(`${scene ?? 'base'} ${theme}: ${ratio.toFixed(2)}`);
      assert.ok(
        ratio >= 4.5,
        `${scene ?? 'base'} ${theme}: ${ink} on ${tint} = ${ratio.toFixed(2)}`,
      );
    }
  // The pairs, so a change is deliberate: the light tint with the darker warn ink (the Giving
  // set-up's #9a4405), or the reference's amber on its dark tint.
  assert.equal(blocks.light.get('--test-pill-fg'), '#9a4405');
  assert.equal(blocks.purple.get('--test-pill-fg'), '#9a4405');
  assert.equal(blocks.lilac.get('--test-pill-fg'), '#9a4405');
  assert.equal(blocks.dark.get('--test-pill-fg'), '#fbbf24');
  assert.equal(blocks.ink.get('--test-pill-fg'), '#fbbf24');
  // The reference's #b45309 on the light tint was 4.46:1.
  assert.ok(contrast('#b45309', '#fdf0dc') < 4.5);
});

// Not the purple scene: its cards are black, with a set of their own (dashboard-poster-ops.css).
test('a good, warning or bad tag reads 4.5:1 on its own tint', () => {
  const light = rule('.dps');
  const dark = rule(".dps[data-theme='dark']");
  for (const scene of ['base', 'lilac', 'ink'])
    for (const theme of ['light', 'dark']) {
      const own = scene === 'base' ? null : rule(`.dps[data-scene='${scene}']`);
      const token = (name) =>
        own?.get(name) ??
        (theme === 'dark' ? dark.get(name) : undefined) ??
        light.get(name);
      for (const kind of ['ok', 'warn', 'bad']) {
        const tint = over(token(`--${kind}bg`), token('--bg'));
        const ratio = contrast(over(token(`--${kind}`), tint), tint);
        assert.ok(
          ratio >= 4.5,
          `${kind}, ${scene} ${theme}: ${ratio.toFixed(2)}`,
        );
      }
    }
});

test('the shell’s reminders are the reference’s banners: icon, words and a black pill', () => {
  const banner = rule('.dps .dps-banners .dp-banner');
  assert.equal(banner.get('border-radius'), '22px');
  assert.equal(banner.get('background'), 'var(--paper)');
  assert.equal(banner.get('display'), 'flex');
  const pill = rule('.dps .dps-banners .dp-banner-pill');
  assert.equal(pill.get('background'), 'var(--fg)');
  assert.equal(pill.get('color'), 'var(--bg)');
  assert.equal(pill.get('height'), '44px');
  assert.equal(pill.get('border-radius'), '999px');
  assert.equal(
    rule('.dps .dps-banners .dp-banner-txt b').get('display'),
    'block',
  );
  // On purple the pill stays black with white words (reference line 507).
  const purple = rule(".dps[data-scene='purple'] .dps-banners .dp-banner");
  assert.equal(purple.get('--fg'), '#0b0b0b');
  assert.equal(purple.get('--bg'), '#ffffff');
});

test('the poster frame draws the reminders as banners; today’s shell keeps its slips', () => {
  const src = readFileSync(
    new URL('../src/app/dashboard/dashboard-shell.tsx', import.meta.url),
    'utf8',
  );
  assert.match(src, /posterAttention/);
  assert.match(src, /<Banner[\s\S]{0,200}bannerIcon\(item\.id\)/);
  assert.match(src, /\{attentionSlips\}/);
});

test('on purple, white words on the chip and the menu keep 4.5:1', () => {
  const home = readFileSync(
    new URL(
      '../src/components/dashboard-poster/dashboard-poster.css',
      import.meta.url,
    ),
    'utf8',
  );
  const channel = (v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const light = (rgb) =>
    [0.2126, 0.7152, 0.0722].reduce(
      (sum, weight, i) => sum + weight * channel(rgb[i] / 255),
      0,
    );
  for (const sheet of [css, home]) {
    const [, alpha] = /--chip: rgba\(255, 255, 255, ([\d.]+)\)/.exec(sheet);
    const chip = [0x7a, 0x32, 0xf9].map((v) => v + (255 - v) * Number(alpha));
    assert.ok(1.05 / (light(chip) + 0.05) >= 4.5, `chip at ${alpha}`);
  }
});
