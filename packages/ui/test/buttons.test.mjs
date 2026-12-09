import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

// The button rules (9 Dec 2026): flat colour fills, soft and springy, defined once as tokens.

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const tokens = await read('../src/tokens.css');
const components = await read('../src/components.css');
const component = await read('../src/components.tsx');

/** The text of every rule whose selector names a tm-button, nested media included. */
function buttonRules(css) {
  const found = [];
  for (const match of css.matchAll(/([^{}]*\.tm-button[^{}]*)\{([^{}]*)\}/g))
    found.push({ selector: match[1].trim(), body: match[2] });
  return found;
}

test('the variants use the design colours, defined once as tokens', () => {
  for (const [name, value] of [
    ['btn-purple', '#7a32f9'],
    ['btn-purple-hover', '#6a22ea'],
    ['btn-ink', '#0b0b0b'],
    ['btn-ink-hover', '#1c1b19'],
    ['btn-paper', '#fffefa'],
    ['btn-line', '#e4e1da'],
    ['btn-line-hover', '#cfcac0'],
    ['btn-focus', '#7a32f9'],
    ['btn-focus-on-dark', '#b48cff'],
  ])
    assert.match(tokens, new RegExp(`--${name}: ${value};`), name);
  assert.match(tokens, /--btn-ease: cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/);
  assert.match(tokens, /--btn-spring: cubic-bezier\(0\.3, 1\.4, 0\.5, 1\)/);
});

test('the sizes are 40, 48 and 60 high with 16, 20 and 26 of padding', () => {
  assert.match(
    components,
    /\.tm-button \{[^}]*--btn-h: 48px;[^}]*--btn-px: 20px;[^}]*--btn-fs: 15px;/s,
  );
  assert.match(
    components,
    /\.tm-button--sm \{\s*--btn-h: 40px;\s*--btn-px: 16px;\s*--btn-fs: 14px;/,
  );
  assert.match(
    components,
    /\.tm-button--lg \{\s*--btn-h: 60px;\s*--btn-px: 26px;\s*--btn-fs: 16px;/,
  );
  // A small button still has a hit area of 44px.
  assert.match(components, /\.tm-button--sm::before \{[^}]*inset: -2px 0;/);
});

test('no button rule has a gradient, a bevel or a glossy shadow, and none transitions "all"', async () => {
  for (const { selector, body } of buttonRules(components)) {
    assert.doesNotMatch(body, /gradient|inset 0 1px|shadow-raised/, selector);
    assert.doesNotMatch(body, /transition:\s*all/, selector);
  }
  // The dashboard and the shared sheet: no tm-button rule re-adds one.
  for (const file of [
    '../../../apps/web/src/app/globals.css',
    '../../../apps/web/src/app/dashboard/dashboard.css',
  ])
    for (const { selector, body } of buttonRules(await read(file)))
      assert.doesNotMatch(
        body,
        /gradient|inset 0 1px|shadow-raised/,
        `${file}: ${selector}`,
      );
});

test('hover is for a real pointer, a press goes in at once, and the release springs', () => {
  assert.match(
    components,
    /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.tm-button:not\([^)]*\):hover \{[^}]*translateY\(-2px\)/s,
  );
  assert.match(
    components,
    /:active \{[^}]*box-shadow: none;[^}]*translateY\(0\) scale\(0\.97\);[^}]*var\(--btn-duration-press\)/s,
  );
  assert.match(
    components,
    /transform var\(--btn-duration-release\) var\(--btn-spring\)/,
  );
  assert.match(components, /\.tm-button__arrow[^}]*\}[^]*translateX\(3px\)/);
});

test('reduced motion keeps the colour changes and drops the movement', () => {
  const block = components.slice(
    components.indexOf(
      '@media (prefers-reduced-motion: reduce) {\n  .tm-button,',
    ),
  );
  assert.match(block, /transform: none;/);
  assert.match(block, /background-color var\(--btn-duration\)/);
  assert.doesNotMatch(
    block.slice(0, block.indexOf('@keyframes tm-btn-pulse')),
    /scale\(/,
  );
});

test('focus is for the keyboard: 2px purple, 2px out, lighter on a dark ground', () => {
  assert.match(
    components,
    /\.tm-button:focus-visible \{\s*outline: 2px solid var\(--btn-focus-ring\);\s*outline-offset: 2px;/,
  );
  assert.match(
    components,
    /\.tm-button--inverse \{[^}]*--btn-focus-ring: var\(--btn-focus-on-dark\)/s,
  );
});

test('disabled is 45% with no motion, and busy keeps the width and takes no click', () => {
  const disabled = components.match(
    /\.tm-button\[aria-disabled='true'\] \{([^}]*)\}/,
  )[1];
  assert.match(disabled, /opacity: 0\.45;/);
  assert.match(disabled, /cursor: not-allowed;/);
  assert.match(disabled, /transform: none;/);
  assert.match(
    components,
    /\.tm-button\[aria-busy='true'\] \{\s*color: transparent;/,
  );
  assert.match(
    components,
    /\.tm-button\[aria-busy='true'\]::after \{[^}]*width: 16px;[^}]*height: 16px;/s,
  );
  // A busy button stays focusable (no click by pointer) and an off link has no href; neither takes a handler, so the
  // component still renders on the server.
  assert.doesNotMatch(component, /disabled: true/);
  assert.match(
    components,
    /\.tm-button\[aria-busy='true'\] \{[^}]*pointer-events: none;/s,
  );
  assert.match(component, /href: undefined/);
  assert.doesNotMatch(component, /onClick/);
});

test('the component keeps its props, and adds the outline and inverse variants and a size', () => {
  assert.match(
    component,
    /'primary' \| 'secondary' \| 'quiet' \| 'continue' \| 'outline' \| 'inverse'/,
  );
  assert.match(component, /type Size = 'sm' \| 'md' \| 'lg'/);
  assert.doesNotMatch(component, /data-material=\{variant/);
});
