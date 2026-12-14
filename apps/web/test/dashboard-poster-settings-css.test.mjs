import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Settings' stylesheet (SCREENS.md §8). The dashboard layout links it on every dashboard
// page (route-css.test.mjs: no unused preload), so every rule sits under .dpst and today's Settings
// and every other page stay unchanged.

const NAME = 'dashboard-poster-settings.css';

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

test('every rule in the settings sheet is scoped to .dpst (or the dark frame around it)', () => {
  const all = blocks(read(NAME));
  assert.ok(all.length > 0, 'the sheet has its rules');
  for (const { head, parents } of all) {
    if (head.startsWith('@')) continue;
    if (parents.some((p) => p.startsWith('@keyframes'))) continue;
    for (const selector of head.split(',').map((s) => s.trim()))
      assert.match(
        selector,
        /^(\.dps\[data-theme='dark'\] )?\.dpst(?![\w-])/,
        `"${selector}" is not under .dpst`,
      );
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

test('the sheet is imported only by the dashboard layout', () => {
  const hits = sources().filter((file) =>
    readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').includes(
      NAME,
    ),
  );
  assert.deepEqual(hits, ['app/dashboard/layout.tsx']);
});

const inReduced = (b) =>
  b.parents.some((p) => /prefers-reduced-motion:\s*reduce/.test(p));

test('reduced motion stops every animation and transition in the settings sheet', () => {
  const all = blocks(read(NAME));
  const moving = all.filter(
    (b) =>
      !b.head.startsWith('@') &&
      !inReduced(b) &&
      /(^|;|\s)(animation|transition)(-[a-z]+)?:\s*(?!none)[^\s;]/.test(b.body),
  );
  assert.ok(moving.length > 0, 'the sheet does move something');
  for (const b of moving) {
    const stopped = all.filter(
      (r) =>
        inReduced(r) &&
        r.head
          .split(',')
          .some((s) => b.head.split(',').some((t) => s.trim() === t.trim())),
    );
    const kinds = ['animation', 'transition'].filter((k) =>
      new RegExp(`(^|;|\\s)${k}(-[a-z]+)?:\\s*(?!none)[^\\s;]`).test(b.body),
    );
    // A one-step animation (steps(1, end)) never moves: the toast still leaves, without a slide.
    for (const k of kinds)
      assert.ok(
        stopped.some((r) =>
          new RegExp(
            `${k}:\\s*(none|[\\w-]+ [\\d.]+m?s steps\\(1, end\\))`,
          ).test(r.body),
        ),
        `"${b.head}" has ${k} but no reduced-motion ${k}: none`,
      );
  }
});

test('the section links, pills, fields and switches are at least 44px', () => {
  const all = blocks(read(NAME)).filter((b) => !b.head.startsWith('@'));
  for (const cls of [
    '.dpst .dpst-nav a',
    '.dpst.dp .tm-button',
    '.dpst.dp .dpst-pill',
    '.dpst.dp .tm-input',
    '.dpst.dp .tip-remember',
  ]) {
    const heights = all
      .filter((b) => b.head.split(',').some((s) => s.trim() === cls))
      .flatMap((b) =>
        [...b.body.matchAll(/(?:^|;|\s)(?:min-)?height:\s*(\d+)px/g)].map((m) =>
          Number(m[1]),
        ),
      );
    assert.ok(
      heights.some((h) => h >= 44),
      `${cls} has a height of 44px or more`,
    );
  }
});

test('each part is a 32px card with a 20px title (SCREENS.md §8)', () => {
  const all = blocks(read(NAME));
  const card = all.find((b) =>
    b.head
      .split(',')
      .some((s) => s.trim() === '.dpst.dp .settings-section.tm-card'),
  );
  assert.ok(card, 'a card rule');
  assert.match(card.body, /border-radius:\s*32px/);
  const title = all.find((b) => b.head === '.dpst.dp .settings-section h3');
  assert.match(title.body, /font-size:\s*20px/);
});

test('a destructive pill is red-tinted, and saving shows as a toast that leaves', () => {
  const all = blocks(read(NAME));
  const danger = all.find((b) =>
    b.head.split(',').some((s) => s.trim() === '.dpst.dp .dpst-pill-danger'),
  );
  assert.match(danger.body, /background:\s*var\(--badbg\)/);
  assert.match(danger.body, /color:\s*var\(--bad\)/);
  const toast = all.find(
    (b) => b.head === '.dpst.dp .settings-saved:not(:empty)' && !inReduced(b),
  );
  assert.match(toast.body, /position:\s*fixed/);
  assert.match(toast.body, /animation:\s*dpst-toast/);
});

test('keyboard focus is a 3px purple ring, 4px away (lighter purple in the dark)', () => {
  const all = blocks(read(NAME));
  const ring = all.find((b) => b.head === '.dpst :focus-visible');
  assert.match(ring.body, /outline:\s*3px solid #7a32f9/i);
  assert.match(ring.body, /outline-offset:\s*4px/);
  const dark = all.find(
    (b) => b.head === ".dps[data-theme='dark'] .dpst :focus-visible",
  );
  assert.match(dark.body, /outline-color:\s*#b58cff/i);
});

const SWITCH = ".dpst.dp .tip-remember input[type='checkbox']";
const ruleFor = (all, selector, where = () => true) =>
  all.filter(
    (b) => where(b) && b.head.split(',').some((s) => s.trim() === selector),
  );

test('a switch is a 44px target, and its off track has a 3:1 edge (review I-1)', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const hit = ruleFor(all, `${SWITCH}::before`);
  assert.ok(hit.length, 'a hit-area ::before on the switch');
  assert.match(hit[0].body, /position:\s*absolute/);
  // 32px tall plus 6px above and below: 44px.
  assert.match(hit[0].body, /inset:\s*-6px\s/);
  const off = ruleFor(all, SWITCH);
  assert.ok(
    off.some((b) =>
      /box-shadow:\s*inset 0 0 0 1\.5px var\(--dpst-field\)/.test(b.body),
    ),
    'the off track carries the 3:1 field edge',
  );
});

test('switches keep a cue in forced colours', () => {
  const all = blocks(read(NAME));
  const forced = all.filter((b) =>
    b.parents.some((p) => /forced-colors:\s*active/.test(p)),
  );
  assert.ok(
    forced.some((b) => b.head.includes("input[type='checkbox']")),
    'a forced-colors rule for the switch',
  );
});

test('the current section is marked by more than colour (review M-4)', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const current = ruleFor(all, '.dpst .dpst-nav a[aria-current]');
  assert.ok(current.some((b) => /font-weight:\s*(7|8)00/.test(b.body)));
});

test('no rule declares animation twice (review M-5)', () => {
  for (const b of blocks(read(NAME)))
    assert.ok(
      (b.body.match(/(^|;|\s)animation:/g) ?? []).length <= 1,
      `"${b.head}" declares animation more than once`,
    );
});

test('lite mode stops the pulse and the switch spring, as on the other poster screens (review M-8)', () => {
  const all = blocks(read(NAME));
  const lite = all.filter((b) => b.head.includes('.dpst.dp[data-lite]'));
  assert.ok(
    lite.some(
      (b) =>
        b.head.includes('.page-state--live::before') &&
        /animation:\s*none/.test(b.body),
    ),
    'the live dot stays still in lite',
  );
  assert.ok(
    lite.some(
      (b) =>
        b.head.includes("input[type='checkbox']::after") &&
        /transition:\s*none/.test(b.body),
    ),
    'the switch knob does not spring in lite',
  );
});

test('Plan: the reference’s Free and Pro tiles, the current one black (reference .planx)', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const tile = ruleFor(all, '.dpst .dpst-planx');
  assert.match(tile[0].body, /border-radius:\s*24px/);
  const on = ruleFor(all, '.dpst .dpst-planx.is-current');
  assert.match(on[0].body, /background:\s*var\(--block\)/);
  // The reference's struck old price (.planx del) and its Price drop tag (violet, white text).
  assert.match(
    read(NAME),
    /\.dpst \.dpst-planx-pr del \{[^}]*opacity: 0\.5;[^}]*font-size: 18px;[^}]*margin-left: 6px;/,
  );
  assert.match(
    read(NAME),
    /\.dpst \.dpst-planx-drop \{[^}]*background: #7a32f9;[^}]*color: #ffffff;/,
  );
  // The owner asked for the reference's bullet points: the list shows its discs.
  const list = ruleFor(all, '.dpst .dpst-planx ul');
  assert.match(list[0].body, /list-style:\s*disc/);
});

test('Getting paid: the saved bank is the reference’s .bankcard row', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const row = ruleFor(all, '.dpst .dpst-bankcard');
  assert.match(row[0].body, /border-radius:\s*22px/);
  assert.match(row[0].body, /background:\s*var\(--card2\)/);
});

test('Pro locks read as the reference’s lock chip, and card styles as its swatches', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const lock = all.find(
    (b) =>
      b.head.includes('dpst-lock') ||
      b.head.includes(":has(> a[href='#plan'])"),
  );
  assert.ok(lock, 'a lock chip rule');
  assert.match(lock.body, /color:\s*var\(--hl\)/);
  assert.match(lock.body, /font-weight:\s*800/);
  const swatch = ruleFor(all, '.dpst.dp .miy-style__swatch');
  assert.match(swatch[0].body, /width:\s*40px/);
  assert.match(swatch[0].body, /border-radius:\s*50%/);
});

test('Plan: the Business price is bold in the text colour, and its pill is black (reference .pill.k)', () => {
  const all = blocks(read(NAME)).filter((b) => !b.parents.length);
  const price = ruleFor(all, '.dpst.dp .dpst-bizprice b');
  assert.match(price[0].body, /color:\s*var\(--fg\)/);
  assert.match(price[0].body, /font-weight:\s*700/);
  assert.match(price[0].body, /font-size:\s*32px/);
  assert.match(price[0].body, /letter-spacing:\s*-0\.04em/);
  const mute = ruleFor(all, '.dpst.dp .dpst-bizprice span');
  assert.match(mute[0].body, /color:\s*var\(--mute\)/);
  const k = ruleFor(all, '.dpst.dp .dpst-pill-k');
  assert.match(k[0].body, /background:\s*var\(--fg\)/);
  assert.match(k[0].body, /color:\s*var\(--bg\)/);
  const src = readFileSync(
    new URL(
      '../src/components/dashboard-poster/settings/plan.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(src, /dpst-pill dpst-pill-k/);
});

test('Plan: no old Pro card; its actions live on the tiles and its notices are poster banners (owner, 13 Dec)', () => {
  const src = readFileSync(
    new URL(
      '../src/components/dashboard-poster/settings/plan.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.doesNotMatch(src, /<ProPlan\b|\bProPlan\b/);
  assert.doesNotMatch(src, /\bSlip\b/);
  // Today's purchase state, shared with the old card (one source of truth for paying).
  assert.match(src, /useProPlan\(\)/);
  assert.match(src, /planNotices\(/);
  assert.match(src, /<Banner\b/);
  // Every action the old card held.
  for (const action of [
    'Go Pro',
    'Pay for next month',
    'Continue to payment',
    'from your balance',
    'Not now',
    'Turn off auto-renew',
    'Renew automatically on this card',
    'Ask for Pro',
    'Check again',
    'Try again',
    'More about Pro',
  ])
    assert.ok(src.includes(action), action);
  // Old links to #pro still land on the Pro tile.
  assert.match(src, /id=\{tile\.id === 'pro' \? 'pro' : undefined\}/);
  // A checkout link is read only by today's plan code (pay-path.test.mjs).
  assert.doesNotMatch(src, /checkoutUrl/);
});

test('a kept section is out of the layout and the reading order; the shown one lays out as before', () => {
  // Drafts survive a section switch (owner, 13 Dec): each visited section stays mounted in a pane,
  // hidden while another is shown, and the shown pane adds no box of its own.
  const all = blocks(read(NAME));
  const rule = (head) => all.find((b) => b.head === head)?.body ?? '';
  assert.match(rule('.dpst .dpst-pane'), /display: contents/);
  assert.match(rule('.dpst .dpst-pane[hidden]'), /display: none/);
});
