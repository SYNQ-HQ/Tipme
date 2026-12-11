import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Owner, 11 Dec 2026: "use the style exactly as in reference/index.html". The home page follows the
// prototype's visuals: its purple heart favicon, its 11 to 12.5px label sizes, its own font for
// amounts. The site-wide crisp-text and money-font guards stay enforced everywhere else.

const REFERENCE = process.env.TIPME_LANDING_REFERENCE
  ? new URL(`file://${process.env.TIPME_LANDING_REFERENCE}`)
  : new URL(
      '../../../.claude/skills/tipme-landing/reference/index.html',
      import.meta.url,
    );
const landing = new URL('../src/components/landing/', import.meta.url);
const read = (url) => readFileSync(url, 'utf8');

function parse(text, media = '', out = []) {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim().replace(/\s+/g, ' ');
    let depth = 1;
    let j = open + 1;
    while (depth && j < css.length) {
      if (css[j] === '{') depth += 1;
      else if (css[j] === '}') depth -= 1;
      j += 1;
    }
    const body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media')) parse(body, `${media}${head} `, out);
    else if (!head.startsWith('@')) out.push({ media, head, body });
    i = j;
  }
  return out;
}
const norm = (s) =>
  s
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/ ?([,>]) ?/g, '$1')
    .trim();
/** "media|selector" to its font-size, for every rule that sets one (landing's .lp prefix dropped). */
function sizes(css, scoped) {
  const map = new Map();
  for (const rule of parse(css)) {
    const m = /(?:^|;)\s*font-size:\s*([^;}]+)/.exec(rule.body);
    if (!m) continue;
    for (let sel of rule.head.split(',')) {
      sel = sel.trim();
      if (scoped) sel = sel.replace(/^\.lp\s+/, '');
      map.set(
        `${norm(rule.media)}|${norm(sel)}`,
        norm(m[1]).replace(/^0\./, '.'),
      );
    }
  }
  return map;
}

// The prototype lives in the (untracked) tipme-landing skill folder, so the rule-by-rule comparison
// runs where it is present; the pinned values below run everywhere.
const hasReference = existsSync(REFERENCE);
const referenceHtml = hasReference ? read(REFERENCE) : '';
const referenceCss = [
  ...referenceHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g),
]
  .map((m) => m[1])
  .join('\n');
const styles = new URL('styles/', landing);
const landingCss = readdirSync(styles)
  .map((name) => read(new URL(name, styles)))
  .join('\n');

test('the home favicon is the prototype purple heart, as a static SVG; the PNG set stays elsewhere', () => {
  const svg = new URL('../public/icons/heart.svg', import.meta.url);
  assert.ok(existsSync(svg), 'public/icons/heart.svg');
  const text = read(svg);
  assert.match(text, /viewBox="0 0 32 32"/);
  assert.match(text, /fill="#7A32F9"/);
  assert.match(
    text,
    /d="M16 29C6 21 1 15 1 9a7\.5 7\.5 0 0 1 15-2 7\.5 7\.5 0 0 1 15 2c0 6-5 12-15 20z"/,
  );
  const page = read(new URL('../src/app/page.tsx', import.meta.url));
  assert.match(page, /icons:\s*\{/);
  assert.match(page, /url:\s*'\/icons\/heart\.svg'/);
  assert.match(page, /type:\s*'image\/svg\+xml'/);
  // A page-level icons key replaces the layout's, so the touch icon is named again here.
  assert.match(page, /apple:[\s\S]*?\/icons\/apple-touch-icon\.png/);
  const layout = read(new URL('../src/app/layout.tsx', import.meta.url));
  assert.match(layout, /\/icons\/favicon-32\.png/);
});

test(
  'every landing rule that sets a font-size sets the reference value',
  { skip: !hasReference },
  () => {
    const ref = sizes(referenceCss, false);
    const port = sizes(landingCss, true);
    const wrong = [];
    let compared = 0;
    for (const [key, value] of ref) {
      if (!port.has(key)) continue;
      compared += 1;
      if (port.get(key) !== value)
        wrong.push(`${key}: ${port.get(key)} (reference ${value})`);
    }
    assert.ok(compared > 50, `compared ${compared} rules`);
    assert.deepEqual(wrong, []);
  },
);

test('the label sizes the port had raised to 13px are the reference sizes again', () => {
  const port = sizes(landingCss, true);
  const expected = {
    '|.tickrow': '12px',
    '|.nwho i': '12.5px',
    '|.nft': '12.5px',
    '|.phone .url': '11.5px',
    '|.phone .bio': '12px',
    '|.phone .msg': '11.5px',
    '|.phone .pay': '11px',
    '|.phone .chips .ch': '12.5px',
    '|.phone .phin': '12.5px',
    '|.phone .msgin': '11.5px',
    '|.fc small': '12.5px',
    '|.livecap': '12px',
    '|.person .ph small': '11px',
    '|.person .role': '12px',
    '|.peoplecap': '12px',
    '|.drop': '12px',
    // The reference sets this one inline on a .pill (11px); the port gave it a class.
    '|.protag': '11px',
    '|.face.b small': '13px',
  };
  for (const [key, value] of Object.entries(expected))
    assert.equal(port.get(key), value, key);
});

test('the who-carousel miniatures use the reference inline sizes (12px, not 13px)', () => {
  // reference/index.html, the four slides' inline font-size values (lines 555 to 558).
  const slides = [12, 12, 12, 12, 12, 12, 13, 14, 15, 17, 24];
  const tsx = read(new URL('who-carousel.tsx', landing));
  const port = [...tsx.matchAll(/fontSize:\s*(\d+)/g)]
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);
  // The shared `mini` style is spread into three chips, as the reference repeats it.
  const spread = (tsx.match(/\.\.\.mini\b|style=\{mini\}/g) ?? []).length;
  const counted = [...port];
  const miniSize = /const mini[\s\S]*?fontSize:\s*(\d+)/.exec(tsx)?.[1];
  for (let i = 1; i < spread; i += 1) counted.push(Number(miniSize));
  assert.deepEqual(
    counted.sort((a, b) => a - b),
    slides,
  );
});

test('landing amounts are not set in Inter: no money class in the landing markup', () => {
  const offenders = [];
  for (const name of readdirSync(landing)) {
    if (!/\.tsx$/.test(name)) continue;
    const text = read(new URL(name, landing));
    for (const m of text.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g))
      if (/(?<![\w-])money(?![\w-])/.test(m[1] ?? m[2]))
        offenders.push(`${name}: ${m[0]}`);
  }
  assert.deepEqual(offenders, []);
  // The amounts keep the reference's tabular figures where it set them (.big, .get, .nstamp).
  for (const selector of ['big', 'get', 'nstamp'])
    assert.match(
      landingCss,
      new RegExp(
        `\\.lp \\.${selector} \\{[^}]*font-variant-numeric: tabular-nums`,
      ),
    );
});

test('the crisp-text and money-font guards exempt only the landing home, citing the owner', () => {
  for (const name of ['crisp-text', 'money-font']) {
    const guard = read(new URL(`./${name}.test.mjs`, import.meta.url));
    assert.match(
      guard,
      /owner 11 Dec: home follows reference\/index\.html exactly/,
    );
    assert.match(guard, /components\\?\/landing\\?\//);
  }
  assert.ok(
    sizes(landingCss, true).get('|.phone .pay') === '11px',
    'the exemption is in use',
  );
});

// Side-by-side with the prototype (final review, 11 Dec): the site's own type rules and stacks
// leaked into the landing. The prototype's stacks are "Manrope, system-ui, sans-serif" and
// "DM Serif Display, serif" (letters Manrope lacks, ₦ and →, come from the system font), the
// browser's default text smoothing, and paragraphs and headings at the inherited line height.
test('landing type: next/font faces in the prototype stacks, never a literal family name', async () => {
  const { faceOf } = await import('../src/lib/font-stack.ts');
  assert.equal(
    faceOf("'__manrope_1a2b', '__manrope_Fallback_1a2b'"),
    "'__manrope_1a2b'",
  );
  assert.equal(faceOf("'Manrope'"), "'Manrope'");
  const layout = read(new URL('../src/app/layout.tsx', import.meta.url));
  assert.match(
    layout,
    /'--font-manrope-face': faceOf\(manrope\.style\.fontFamily\)/,
  );
  assert.match(
    layout,
    /'--font-dm-serif-face': faceOf\(dmSerif\.style\.fontFamily\)/,
  );
  const families = [...landingCss.matchAll(/font-family:\s*([^;]+);/g)].map(
    (m) => m[1].replace(/\s+/g, ' ').trim(),
  );
  assert.ok(families.length >= 4);
  for (const f of families)
    assert.ok(
      [
        'var(--font-manrope-face), system-ui, sans-serif',
        'var(--font-manrope-face), sans-serif',
        'var(--font-dm-serif-face), serif',
        'inherit',
      ].includes(f) || /monospace/.test(f),
      `landing font-family: ${f}`,
    );
  // Canvas text resolves the same face, never the bare name next/font does not define.
  for (const name of ['hold-to-tip.tsx', 'hero-scene.ts']) {
    const src = read(new URL(name, landing));
    assert.match(src, /--font-manrope-face/, name);
    assert.doesNotMatch(src, /px Manrope/, name);
  }
});

test('landing text: default smoothing, inherited line height for p and headings', () => {
  const base = read(new URL('styles/base.css', landing));
  assert.match(
    base,
    /\n\.lp \{[^}]*-webkit-font-smoothing: auto;[^}]*-moz-osx-font-smoothing: auto;/,
  );
  assert.match(
    base,
    /\.lp :where\(h1, h2, h3, p\) \{\s*line-height: inherit;\s*\}/,
  );
});
