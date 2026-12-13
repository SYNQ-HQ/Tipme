import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, test } from 'node:test';

// The poster Withdraw's two stylesheets (plan 2026-12-12-dashboard-withdraw-fidelity, Task 1). The
// dashboard layout links them on every dashboard page (route-css.test.mjs: no unused preload), so
// every rule sits under .dpw and today's Withdraw and every other page stay unchanged.

const SHEETS = [
  'dashboard-poster-withdraw.css',
  'dashboard-poster-withdraw-lower.css',
];

const read = (name) =>
  readFileSync(
    new URL(`../src/components/dashboard-poster/${name}`, import.meta.url),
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

test('every rule in both withdraw sheets is scoped to .dpw (or the dark frame around it)', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-theme='dark'\] )?\.dpw(?![\w-])/,
          `${name}: "${selector}" is not under .dpw`,
        );
    }
  }
});

/** Every source file under src/, as a path relative to src/. */
function sources(dir = new URL('../src/', import.meta.url), base = '') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const url = new URL(entry, dir);
    if (statSync(url).isDirectory())
      out.push(...sources(new URL(`${entry}/`, dir), `${base}${entry}/`));
    else if (/\.(tsx?|mjs|css)$/.test(entry)) out.push(`${base}${entry}`);
  }
  return out;
}

test('both sheets are imported only by the dashboard layout', () => {
  const files = sources();
  for (const name of SHEETS) {
    const hits = files.filter((file) =>
      readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
        name,
      ),
    );
    assert.deepEqual(hits, ['app/dashboard/layout.tsx'], name);
  }
});

/** The declarations of `selector` in the top sheet, at the top level or inside `media`. */
function props(selector, media = null) {
  const found = blocks(read(SHEETS[0])).filter(
    ({ head, parents }) =>
      head.split(',').some((s) => s.trim() === selector) &&
      (media === null
        ? parents.length === 0
        : parents.some(
            (p) => p.replace(/\s+/g, '') === media.replace(/\s+/g, ''),
          )),
  );
  const map = new Map();
  for (const { body } of found)
    for (const d of body
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean)) {
      const at = d.indexOf(':');
      map.set(
        d.slice(0, at).trim(),
        d
          .slice(at + 1)
          .trim()
          .replace(/\s+/g, ''),
      );
    }
  return map;
}

test('the hold circle is 230px, 210px on phones', () => {
  assert.equal(props('.dpw .dpw-hcirc').get('width'), '230px');
  assert.equal(props('.dpw .dpw-hcirc').get('height'), '230px');
  const phone = props('.dpw .dpw-hcirc', '@media (max-width: 860px)');
  assert.equal(phone.get('width'), '210px');
  assert.equal(phone.get('height'), '210px');
});

test('the giant amount is the reference size on phones and desktops', () => {
  assert.equal(
    props('.dpw .dpw-amt input').get('font-size'),
    'clamp(64px,14vw,200px)',
  );
  assert.equal(
    props('.dpw .dpw-amt input', '@media (min-width: 861px)').get('font-size'),
    'clamp(64px,10.5vw,156px)',
  );
});

test('chips are 44px targets, Continue 58px, the bank card radius 22px', () => {
  assert.equal(props('.dpw .dpw-chipbtn').get('min-height'), '44px');
  assert.equal(props('.dpw .dpw-continue').get('height'), '58px');
  assert.equal(props('.dpw .dpw-bank').get('border-radius'), '22px');
});

test('the hold bar is 62px, round, filled from the left by --h', () => {
  assert.equal(props('.dpw .dpw-hold').get('height'), '62px');
  assert.equal(props('.dpw .dpw-hold').get('border-radius'), '999px');
  assert.equal(
    props('.dpw .dpw-hold::before').get('transform'),
    'scaleX(var(--h,0))',
  );
});

test('the money act covers the page, black once it lands, still under reduced motion', () => {
  assert.equal(props('.dpw .dpw-act').get('position'), 'fixed');
  assert.equal(props('.dpw .dpw-act').get('z-index'), '110');
  assert.equal(props('.dpw .dpw-act.landed').get('background'), '#0b0b0b');
  const reduced = '@media (prefers-reduced-motion: reduce)';
  assert.equal(props('.dpw .dpw-stampx', reduced).get('animation'), 'none');
  assert.equal(props('.dpw .dpw-runner', reduced).get('animation'), 'none');
});

// Builder B's lower sheet (Tasks 5 and 6): state compositions, the add-bank sheet, the cards row.
describe('the lower sheet', () => {
  /** The declarations of `selector` in the lower sheet, at the top level or inside `media`. */
  const lowerProps = (selector, media = null) => {
    const found = blocks(read(SHEETS[1])).filter(
      ({ head, parents }) =>
        head.split(',').some((s) => s.trim() === selector) &&
        (media === null
          ? parents.length === 0
          : parents.some(
              (p) => p.replace(/\s+/g, '') === media.replace(/\s+/g, ''),
            )),
    );
    const map = new Map();
    for (const { body } of found)
      for (const d of body
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)) {
        const at = d.indexOf(':');
        map.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
      }
    return map;
  };
  const REDUCED = '@media (prefers-reduced-motion: reduce)';

  test('an amber tag’s dot blinks, and stops for reduced motion', () => {
    assert.match(
      props('.dpw .dpw-tag-warn .dpw-dot').get('animation') ?? '',
      /^dpw-blink ?1\.4s ?ease-in-out ?infinite$/,
    );
    assert.equal(
      props('.dpw .dpw-tag-warn .dpw-dot', REDUCED).get('animation'),
      'none',
    );
    assert.match(read(SHEETS[0]), /@keyframes dpw-blink/);
  });

  test('the add-bank sheet’s fields are the reference’s .inp, its keys 48px pills', () => {
    const field = lowerProps('.dpw .dpw-sheet .tm-input');
    assert.equal(field.get('height'), '50px');
    assert.equal(field.get('border-radius'), '16px');
    const key = lowerProps('.dpw .dpw-sheet .tm-button');
    assert.equal(key.get('min-height'), '48px');
    assert.equal(key.get('border-radius'), '999px');
  });

  test('the cards row is three columns, one on phones', () => {
    assert.equal(
      lowerProps('.dpw .dpw-side').get('grid-template-columns'),
      'repeat(3, minmax(0, 1fr))',
    );
    assert.equal(
      lowerProps('.dpw .dpw-side', '@media (max-width: 860px)').get(
        'grid-template-columns',
      ),
      '1fr',
    );
  });

  test('the history: 40px bank avatars, a 44px Show more, the tape 34px below and 84px above', () => {
    const avatar = lowerProps('.dpw .dpw-wav');
    assert.equal(avatar.get('width'), '40px');
    assert.equal(avatar.get('height'), '40px');
    assert.equal(lowerProps('.dpw .dpw-more').get('min-height'), '44px');
    const tape = lowerProps('.dpw .dpw-tapegap .dp-tape');
    assert.equal(tape.get('margin-top'), '34px');
    assert.equal(tape.get('margin-bottom'), '84px');
  });

  test('the state action is the reference’s black 48px pill, no wider than 520px', () => {
    const pill = lowerProps('.dpw .dpw-spill');
    assert.equal(pill.get('height'), '48px');
    assert.equal(pill.get('max-width'), '520px');
    assert.equal(pill.get('background'), '#0b0b0b');
    assert.equal(pill.get('color'), '#fff');
  });

  test('the lower sheet never styles the money act’s .dpw-act', () => {
    assert.doesNotMatch(read(SHEETS[1]), /\.dpw-act\b/);
  });
});

test('no selector or keyframes is written in both sheets (one copy each)', () => {
  const heads = (name) =>
    new Set(
      blocks(read(name))
        .filter(({ head, parents }) => !parents.length && !/^@media/.test(head))
        .flatMap(({ head }) => head.split(',').map((s) => s.trim())),
    );
  const [top, lower] = SHEETS.map(heads);
  assert.deepEqual(
    [...lower].filter((s) => top.has(s)),
    [],
    'declared in both sheets',
  );
});

test('the slip’s Landed tag is light only inside the slip', () => {
  assert.equal(
    props('.dpw .dpw-slip .dpw-tag-ok').get('background'),
    '#e3f5ea',
  );
  assert.equal(props('.dpw .dpw-tag-ok').size, 0);
});

// Task 7: reduced motion, targets, focus.
const REDUCE = '@media (prefers-reduced-motion: reduce)';
/** Declarations of `selector` across both sheets (later sheet wins), top level or in `media`. */
function both(selector, media = null) {
  const map = new Map();
  for (const name of SHEETS)
    for (const { head, body, parents } of blocks(read(name))) {
      if (!head.split(',').some((s) => s.trim() === selector)) continue;
      const inMedia =
        media === null
          ? parents.length === 0
          : parents.some(
              (p) => p.replace(/\s+/g, '') === media.replace(/\s+/g, ''),
            );
      if (!inMedia) continue;
      for (const d of body
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)) {
        const at = d.indexOf(':');
        map.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
      }
    }
  return map;
}

test('reduced motion stops every animation and transition in both withdraw sheets', () => {
  const moving = [];
  for (const name of SHEETS)
    for (const { head, body, parents } of blocks(read(name))) {
      if (parents.length || head.startsWith('@')) continue;
      for (const selector of head.split(',').map((s) => s.trim())) {
        const reduced = both(selector, REDUCE);
        for (const prop of ['animation', 'transition'])
          if (
            new RegExp(`(^|; ?)${prop}:(?! ?none)`).test(body) &&
            reduced.get(prop) !== 'none'
          )
            moving.push(`${selector} ${prop}`);
        if (
          /:(hover|active)/.test(selector) &&
          /(^|; ?)transform:/.test(body) &&
          reduced.get('transform') !== 'none'
        )
          moving.push(`${selector} transform`);
      }
    }
  assert.deepEqual(moving, []);
});

test('reduced motion shows the stamp still, at its resting tilt', () => {
  const stamp = both('.dpw .dpw-stampx', REDUCE);
  assert.equal(stamp.get('transform'), 'rotate(-13deg)');
  assert.equal(stamp.get('opacity'), '0.95');
});

test('every Withdraw control is at least 44px tall', () => {
  for (const selector of [
    '.dpw .dpw-chipbtn',
    '.dpw .dpw-continue',
    '.dpw .dpw-link',
    '.dpw .dpw-hold',
    '.dpw .dpw-actx',
    '.dpw .dpw-act-link',
    '.dpw .dpw-more',
    '.dpw .dpw-spill',
  ]) {
    const css = both(selector);
    const px = Number.parseFloat(css.get('min-height') ?? css.get('height'));
    assert.ok(px >= 44, `${selector} is ${px}px`);
  }
});

test('focus: brand purple on the light sheet, a round 6px ring on the circle', () => {
  const ring = both('.dpw .dpw-sheet :focus-visible');
  assert.equal(ring.get('outline'), '3px solid #7a32f9');
  assert.equal(ring.get('outline-offset'), '4px');
  assert.equal(
    both('.dpw .dpw-hcirc:focus-visible').get('outline-offset'),
    '6px',
  );
});

test('the add-bank sheet’s fields are the reference’s light .inp, purple when focused', () => {
  const field = both('.dpw .dpw-sheet .tm-input');
  assert.equal(field.get('background'), '#faf9f6');
  assert.equal(field.get('color'), '#0b0b0b');
  assert.equal(
    both('.dpw .dpw-sheet .tm-input:focus').get('box-shadow'),
    'inset 0 0 0 2px #7a32f9',
  );
});

// Review fixes: the act is a native modal <dialog>, full screen; the empty block's pill is black.
test('the money act fills the screen as a modal dialog', () => {
  const act = both('.dpw .dpw-act');
  assert.equal(act.get('width'), '100%');
  assert.equal(act.get('height'), '100%');
  assert.equal(act.get('max-width'), 'none');
  assert.equal(act.get('max-height'), 'none');
  assert.equal(act.get('margin'), '0');
  assert.equal(act.get('border'), '0');
});

test('the empty block’s Share pill is the reference’s black .pill.p in .wmain', () => {
  const pill = both('.dpw .dpw-empty .dp-lpill');
  assert.equal(pill.get('background'), '#0b0b0b');
  assert.equal(pill.get('color'), '#fff');
});

// Task 8 fidelity round 1 (side-by-side against every-screen.html at 390 and 1440).
test('round 1: the reference’s 15px body on the bank card, the sheet rows and the state banner', () => {
  assert.equal(both('.dpw .dpw-link').get('font-size'), '14px');
  assert.equal(both('.dpw .dpw-bank').get('font-size'), '15px');
  assert.equal(both('.dpw .dpw-bank-line').get('font-weight'), '700');
  assert.equal(both('.dpw .dpw-kv').get('font-size'), '15px');
  const banner = both('.dpw .dpw-state > .dp-banner');
  assert.equal(banner.get('align-self'), 'flex-start');
  assert.equal(banner.get('font-size'), '15px');
  assert.equal(
    both('.dpw .dpw-state > .dp-banner small').get('font-size'),
    '13px',
  );
});

test('round 1: the act’s ₦ is DM Serif (ltype keeps the act’s .cur), its sentence ltype 500', () => {
  const cur = both('.dpw .dpw-act .dpw-cur');
  assert.equal(cur.get('font-family'), 'var(--font-dm-serif)');
  assert.equal(cur.get('font-size'), '0.46em');
  assert.equal(cur.get('text-shadow'), 'none');
  const say = both('.dpw .dpw-lsay');
  assert.equal(say.get('font-weight'), '500');
  assert.equal(say.get('font-size'), 'clamp(23px, 2.5vw, 36px)');
  assert.equal(
    both('.dpw .dpw-act.landed .dpw-lsay em').get('color'),
    '#7a32f9',
  );
});

// Owner, 13 Dec 2026: the reference's exact colours on Withdraw ("they are readable"). The
// reference's .wmain is a .card on the purple scene (every-screen.html 416, 581, 596), so it takes
// the dark card set: "Available" is .mute #8f8b85, and an amber tag in a white banner keeps the
// card's #fbbf24 on rgba(251,191,36,.12). The toast, the act and the slip sit outside the shell
// (848–855, 1208), on the page's root tokens, light or dark.
describe('the reference’s exact colours (owner, 13 Dec)', () => {
  test('the amount and state column takes the reference’s dark card set', () => {
    const main = both('.dpw .dpw-main');
    const want = {
      '--fg': '#ffffff',
      '--sub': '#c9c6c0',
      '--mute': '#8f8b85',
      '--line': 'rgba(255, 255, 255, 0.14)',
      '--chip': '#262626',
      '--hl': '#b58cff',
      '--warn': '#fbbf24',
      '--warnbg': 'rgba(251, 191, 36, 0.12)',
      '--bad': '#f87171',
      '--badbg': 'rgba(248, 113, 113, 0.12)',
      '--ok': '#4ade80',
      '--okbg': 'rgba(74, 222, 128, 0.12)',
    };
    for (const [name, value] of Object.entries(want))
      assert.equal(main.get(name), value, `.dpw-main ${name}`);
  });

  test('"Available" and the empty block’s words are the card’s .mute, not white', () => {
    assert.equal(both('.dpw .dpw-cap').get('color'), 'var(--mute)');
    assert.equal(both('.dpw .dpw-mute').get('color'), 'var(--mute)');
  });

  test('an amber tag in a white banner is the reference’s #fbbf24, not a darker amber', () => {
    assert.equal(both('.dpw .dp-banner .dpw-tag-warn').size, 0);
    const warn = both('.dpw .dpw-tag-warn');
    assert.equal(warn.get('background'), 'rgba(251, 191, 36, 0.12)');
    assert.equal(warn.get('color'), '#fbbf24');
  });

  test('the toast is the root .toast: black on light, white on dark', () => {
    const light = both('.dpw .dpw-toast');
    assert.equal(light.get('background'), '#0b0b0b');
    assert.equal(light.get('color'), '#f4f2ee');
    const dark = both(".dps[data-theme='dark'] .dpw .dpw-toast");
    assert.equal(dark.get('background'), '#ffffff');
    assert.equal(dark.get('color'), '#0b0b0b');
  });

  test('on dark, the slip’s Landed tag and the act’s bold words take the dark root set', () => {
    const tag = both(".dps[data-theme='dark'] .dpw .dpw-slip .dpw-tag-ok");
    assert.equal(tag.get('background'), 'rgba(74, 222, 128, 0.12)');
    assert.equal(tag.get('color'), '#4ade80');
    assert.equal(
      both(".dps[data-theme='dark'] .dpw .dpw-act .dpw-lsay em").get('color'),
      '#b58cff',
    );
  });
});
