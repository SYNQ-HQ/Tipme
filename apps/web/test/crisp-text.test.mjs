import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// Crisper text without a new style (owner, 8 Dec 2026): no text below 13 px, and quiet text
// (secondary and tertiary ink, and text at 13 px or less) at weight 500 rather than Manrope's 400.
// The look stays: only deliberate miniatures (drawings of a page, letter marks standing in for a
// logo, a tick in a disc) keep a smaller size, each named below with its reason.

const web = new URL('../src/', import.meta.url);
const uiCss = new URL(
  '../../../packages/ui/src/components.css',
  import.meta.url,
);

function cssFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) cssFiles(url, out);
    else if (entry.name.endsWith('.css')) out.push(url);
  }
  return out;
}
const name = (url) =>
  url.href.startsWith(web.href)
    ? url.href.slice(web.href.length)
    : 'packages/ui/src/components.css';

/** Every style rule (not keyframes) with its own declarations, comments removed. */
function rules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      stack.push({
        head: text.slice(start, i).trim().replace(/\s+/g, ' '),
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
      const inKeyframes = stack.some((s) => s.head.startsWith('@keyframes'));
      if (!open.head.startsWith('@') && !inKeyframes)
        found.push({
          selector: open.head,
          decls: body
            .split(';')
            .map((d) => d.trim().replace(/\s+/g, ' '))
            .filter((d) => d.includes(':') && !d.includes('}'))
            .map((d) => [
              d.slice(0, d.indexOf(':')).trim(),
              d.slice(d.indexOf(':') + 1).trim(),
            ]),
        });
      start = i + 1;
    }
  }
  return found;
}

const all = [...cssFiles(web), uiCss].flatMap((url) =>
  rules(readFileSync(url, 'utf8')).map((r) => ({ ...r, file: name(url) })),
);

/** Pixels for a length the rules use; var(--text-xs) is 13 px (tokens.css). */
function px(value) {
  if (value === 'var(--text-xs)') return 13;
  const clamp = /^clamp\(\s*([^,]+),/.exec(value);
  if (clamp) return px(clamp[1].trim());
  const m = /^(\d*\.?\d+)(px|rem)$/.exec(value);
  if (!m) return null;
  return m[2] === 'px' ? Number(m[1]) : Number(m[1]) * 16;
}
const SIZE_IN_FONT =
  /(?:^|\s)(\d*\.?\d+(?:px|rem)|var\(--text-xs\))(?=\s*\/|\s|,|$)/;
function size(decls) {
  let found = null;
  for (const [prop, value] of decls) {
    if (prop === 'font-size') found = px(value);
    if (prop === 'font') {
      const m = SIZE_IN_FONT.exec(value);
      if (m) found = px(m[1]);
    }
  }
  return found;
}
/** The rule's own weight: a font-weight, or the weight of a `font:` shorthand (400 if none). */
function weight(decls) {
  let found = null;
  for (const [prop, value] of decls) {
    if (prop === 'font-weight') found = value;
    if (prop === 'font') {
      if (/^(inherit|initial|unset|revert)$/.test(value)) found = null;
      else
        found =
          /^(?:italic\s+)?(\d{3}|bold|normal)\b/.exec(value)?.[1] ?? '400';
    }
  }
  return found;
}
const key = (r) => `${r.file} | ${r.selector}`;

// The one exemption: the marketing home page keeps the prototype's 11 to 12.5px labels and its
// own weights (owner 11 Dec: home follows reference/index.html exactly). Everything else, the
// rest of the site included, stays under the 8 Dec rule above.
const LANDING_HOME = /^components\/landing\//;
// Sheets outside the 8 Dec rule, one entry each, each with its reason.
const EXEMPT_SHEETS = [
  // The poster dashboard's frame and Home, behind the dashboard_poster switch: the owner's override
  // of 12 Dec 2026 ("The reference and the dashboard skill wins") keeps the tipme-dashboard
  // reference's own sizes and weights there (its 11 px tab bar, 12 px tags, 12.5 px labels).
  // Named one sheet at a time, never the whole folder.
  /^components\/dashboard-poster\/dashboard-poster\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-shell\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-lower\.css$/,
  // The poster Withdraw, under the same override of 12 Dec 2026 (its 12.5 px act labels and
  // .actnote, 12 px tags).
  /^components\/dashboard-poster\/dashboard-poster-withdraw\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-withdraw-lower\.css$/,
  // The poster Tips, under the same override of 12 Dec 2026 (its 12.5 px stamp labels and note
  // bylines).
  /^components\/dashboard-poster\/dashboard-poster-tips\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-tips-sheet\.css$/,
  // The poster My QR, under the same override (its 12.5 px notes and 11 px lock mark).
  /^components\/dashboard-poster\/dashboard-poster-qr\.css$/,
  // The poster Earnings, under the same override of 12 Dec 2026 (its 12.5 px example tag and
  // 13 px tile labels).
  /^components\/dashboard-poster\/dashboard-poster-earnings\.css$/,
  // The poster Campaigns, under the same override of 12 Dec 2026 (its 12.5 px table headings and
  // sub-lines).
  /^components\/dashboard-poster\/dashboard-poster-campaigns\.css$/,
  // The poster notifications sheet, same override.
  /^components\/dashboard-poster\/dashboard-poster-notifs\.css$/,
  // The poster What's new, Get help and 404, same override.
  /^components\/dashboard-poster\/dashboard-poster-news\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-help\.css$/,
  /^components\/dashboard-poster\/dashboard-poster-lost\.css$/,
  // The poster Pro, under the same override (its 12.5 px stamp labels).
  /^components\/dashboard-poster\/dashboard-poster-pro\.css$/,
  // The poster Settings, under the same override of 12 Dec 2026 (its 13 px hints and switch notes,
  // the reference's .mute and .row small).
  /^components\/dashboard-poster\/dashboard-poster-settings\.css$/,
  // The poster Reports, under the same override of 12 Dec 2026 (its 12.5 px stamp labels and the
  // card sheet's 13 px switch line).
  /^components\/dashboard-poster\/dashboard-poster-reports\.css$/,
  // The poster Page Studio, under the same override of 12 Dec 2026 (its 12.5 px lock chip and
  // 10.5 px cover names, 12 px phone small print).
  /^components\/dashboard-poster\/dashboard-poster-studio\.css$/,
  // The poster Business, under the same override of 12 Dec 2026 (its 12 px tags and scan label,
  // 12.5 px place addresses).
  /^components\/dashboard-poster\/dashboard-poster-business\.css$/,
];
const enforced = all.filter(
  (r) =>
    !LANDING_HOME.test(r.file) &&
    !EXEMPT_SHEETS.some((sheet) => sheet.test(r.file)),
);

// Text below 13 px that stays: drawings and marks, where a bigger letter would break the picture.
const MINIATURES = new Map([
  [
    'app/globals.css | .home-postcard__postmark',
    'the postmark drawn on the home postcard',
  ],
  [
    'app/globals.css | .link-badge',
    'letters standing in for a brand logo, in a 30 px tile',
  ],
  [
    'app/globals.css | .link-badge[data-small]',
    'the same logo letters in a 22 px tile',
  ],
  [
    'app/globals.css | .auth-promises li::before',
    'a tick glyph in a 24 px disc',
  ],
  [
    'app/dashboard/dashboard.css | .bank-badge',
    'a bank’s initials as its logo, in a 30 px tile',
  ],
  [
    'app/dashboard/dashboard.css | .bank-picker__key .bank-badge',
    'the same bank logo, smaller',
  ],
  [
    'app/dashboard/dashboard.css | .bank-found__tick',
    'a tick glyph in a 22 px disc',
  ],
  [
    'app/dashboard/dashboard.css | .settings-preview__links',
    'link chips inside the drawn phone preview',
  ],
  [
    'app/dashboard/studio/cards.css | .pst-pro',
    'the PRO pill drawn on style and template cards',
  ],
  [
    'app/dashboard/studio/cards.css | .pst-pro[data-large]',
    'the PRO pill, large',
  ],
  ...[
    'classic',
    'clear',
    'signboard',
    'tiles',
    'horizon',
    'creator',
    'professional',
  ].map((style) => [
    `app/dashboard/studio/cards.css | .pst-mini[data-mini='${style}'] .pst-mini__name`,
    'a style card’s mini page',
  ]),
  [
    "app/dashboard/studio/cards.css | .pst-mini[data-mini='journal'] .pst-mini__quote",
    'a style card’s mini page',
  ],
  ...['creator', 'professional'].map((style) => [
    `components/studio-styles/${style}.css | .studio[data-style='${style}'] .studio-icon .link-badge`,
    'logo letters in the style’s icon row',
  ]),
  ...['professional', 'signboard', 'tiles'].map((style) => [
    `components/studio-styles/${style}.css | .studio[data-style='${style}'] .studio-link .link-badge`,
    'logo letters in the style’s link tile',
  ]),
]);

test('no text in the web app is set below 13 px, apart from the named miniatures', () => {
  const small = enforced.filter(
    (r) =>
      r.file !== 'packages/ui/src/components.css' && (size(r.decls) ?? 13) < 13,
  );
  const unexpected = small.filter((r) => !MINIATURES.has(key(r)));
  assert.deepEqual(
    unexpected.map(key),
    [],
    'raise these to 13 px (var(--text-xs))',
  );
  // Every miniature named is still there, so the list never outlives its reason.
  const seen = new Set(small.map(key));
  for (const miniature of MINIATURES.keys())
    assert.ok(
      seen.has(miniature),
      `${miniature} is no longer below 13 px: drop it`,
    );
});

// Rules that colour text quietly or set it at 13 px or less but must not take the quiet weight:
// each refines a rule with its own weight (which it would override), or sits on a bold element,
// or is not Manrope.
const KEEP = new Map([
  [
    'app/globals.css | .composer-topline .eyebrow',
    'an eyebrow, 700 (.eyebrow)',
  ],
  [
    'app/dashboard/dashboard.css | .composer-topline .eyebrow',
    'an eyebrow, 700 (.eyebrow)',
  ],
  ['app/globals.css | .composer-topline .tm-badge', 'a badge, 700 (.tm-badge)'],
  [
    'app/globals.css | .link-badge[data-small]',
    'a logo mark, 800 (.link-badge)',
  ],
  ['app/globals.css | .site-nav .tm-button', 'a button, 700 (.tm-button)'],
  ['app/globals.css | .meet .tm-lever__option', 'a lever option, 700'],
  [
    'app/dashboard/dashboard.css | .meet .tm-lever__option',
    'a lever option, 700',
  ],
  [
    "app/dashboard/dashboard.css | .link-row__tool[aria-disabled='true']",
    'a tool key, 700',
  ],
  [
    'app/dashboard/dashboard.css | .welcome-plan li::before',
    'a step number, 600 from its <li>',
  ],
  [
    'app/dashboard/dashboard.css | .image-picker-crop__zoom-key:disabled',
    'a zoom key, 700',
  ],
  [
    'app/dashboard/dashboard.css | .bank-picker__key .bank-badge',
    'a logo mark, 800',
  ],
  [
    'app/dashboard/dashboard.css | .hat-menu__initial .avatar--initials',
    'initials, 700',
  ],
  [
    'app/dashboard/dashboard.css | .recipient-setup__later strong',
    'bold by element',
  ],
  [
    'app/dashboard/dashboard.css | .business-waiting__meanwhile strong',
    'bold by element',
  ],
  [
    "app/dashboard/dashboard.css | .tip-row:not([data-state='paid']) .tip-row__money strong",
    'money, bold by element',
  ],
  [
    'app/dashboard/dashboard.css | .giving-table thead th',
    'a header cell, bold by element',
  ],
  [
    'app/careers/careers.css | .role-table thead th',
    'a header cell, bold by element',
  ],
  [
    'app/dashboard/studio/cards.css | .pst-pro[data-large]',
    'the PRO pill, 750',
  ],
  [
    "app/dashboard/studio/studio-editor.css | .pst-note__action[aria-disabled='true']",
    'an action, 700',
  ],
  [
    'app/ops/ops.css | .ops-people__chips .tm-button.ops-people__chip',
    'a chip button, 700',
  ],
  ['app/ops/ops.css | .ops-mono', 'monospace, also on <strong>'],
  [
    'packages/ui/src/components.css | .tm-slip--dense .tm-slip__stamp',
    'a stamp, 800',
  ],
  [
    'packages/ui/src/components.css | .tm-slip--stamped > .tm-slip__stamp, .tm-slip--dense .tm-slip__stamp',
    'a stamp, 800',
  ],
]);
// Other Studio styles keep their own faces and weights; Classic is today's page and follows it.
const STYLE_OWN = /^components\/studio-styles\/(?!classic\.css)/;
const NOT_MANROPE = /font-family|^font$/;
const isQuiet = (r) =>
  r.decls.some(
    ([prop, value]) =>
      prop === 'color' && /^var\(--text-(secondary|tertiary)\)$/.test(value),
  );
const otherFace = (r) =>
  r.decls.some(
    ([prop, value]) =>
      NOT_MANROPE.test(prop) &&
      /editorial|dm-serif|money|inter\b|Serif|Unbounded|monospace/i.test(value),
  );

test('quiet text and text at 13 px or less take the quiet weight (500), not Manrope’s 400', () => {
  const tokens = readFileSync(
    new URL('../../../packages/ui/src/tokens.css', import.meta.url),
    'utf8',
  );
  assert.match(tokens, /--weight-quiet:\s*500;/);
  const missing = [];
  for (const r of enforced) {
    if (
      STYLE_OWN.test(r.file) ||
      KEEP.has(key(r)) ||
      MINIATURES.has(key(r)) ||
      otherFace(r)
    )
      continue;
    // An icon's colour, not text.
    if (/(^|\s)svg$/.test(r.selector)) continue;
    const s = size(r.decls);
    if (!isQuiet(r) && !(s !== null && s <= 13)) continue;
    const w = weight(r.decls);
    if (w === null || w === '400' || w === 'normal') missing.push(key(r));
  }
  assert.deepEqual(missing, [], 'add font-weight: var(--weight-quiet)');
  for (const k of KEEP.keys())
    assert.ok(
      all.some((r) => key(r) === k),
      `${k} is gone: drop it from KEEP`,
    );
});

test('the quiet weight never reaches DM Serif headings or money in Inter', () => {
  for (const r of all) {
    if (weight(r.decls) !== 'var(--weight-quiet)') continue;
    assert.ok(!otherFace(r), `${key(r)} sets another face`);
    assert.doesNotMatch(r.selector, /\.money\b/, key(r));
  }
  // An amount field's hint (a money input's placeholder) keeps the money's own weight.
  const hint = all.find(
    (r) =>
      key(r) ===
      'packages/ui/src/components.css | .tm-input.money::placeholder',
  );
  assert.equal(weight(hint?.decls ?? []), 'inherit');
});

test('a bare <small> keeps the browser’s 80% but never drops below 13 px', () => {
  const rule = all.find(
    (r) => r.file === 'app/globals.css' && r.selector === 'small',
  );
  assert.deepEqual(rule?.decls, [['font-size', 'max(0.8em, var(--text-xs))']]);
});

// With the darker quiet ink, a link's colour alone no longer stands 3:1 apart from the quiet text
// around it (axe link-in-text-block): a link inside quiet text is underlined, or set bolder.
test('a link inside quiet text is marked by more than its colour', () => {
  const quiet = new Set(
    all
      .filter(isQuiet)
      .flatMap((r) => r.selector.split(',').map((s) => s.trim())),
  );
  const plain = [];
  for (const r of all)
    for (const part of r.selector.split(',').map((s) => s.trim())) {
      const m = /^(.*\S)\s+a(\[[^\]]*\])?$/.exec(part);
      if (!m || !quiet.has(m[1])) continue;
      const underlined = r.decls.some(
        ([prop, value]) =>
          /^text-decoration(-line)?$/.test(prop) && /underline/.test(value),
      );
      const bolder = Number(weight(r.decls)) >= 600;
      // The footer's links are a row of their own, not words in a sentence.
      if (!underlined && !bolder && part !== '.profile-foot a')
        plain.push(`${r.file} | ${part}`);
    }
  assert.deepEqual(plain, [], 'underline these links');
});
