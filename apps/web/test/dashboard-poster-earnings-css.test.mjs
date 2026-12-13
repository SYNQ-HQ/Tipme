import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

// The poster Earnings' stylesheet (behind the dashboard_poster switch). The
// dashboard layout links them on every dashboard page (route-css.test.mjs: no unused preload), so
// every rule sits under .dpe and today's Earnings and every other page stay unchanged.

const SHEETS = ['dashboard-poster-earnings.css'];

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

test('every rule in the earnings sheet is scoped to .dpe (or the dark frame around it)', () => {
  for (const name of SHEETS) {
    const all = blocks(read(name));
    assert.ok(all.length > 0, `${name} has its rules`);
    for (const { head, parents } of all) {
      if (head.startsWith('@')) continue;
      if (parents.some((p) => p.startsWith('@keyframes'))) continue;
      for (const selector of head.split(',').map((s) => s.trim()))
        assert.match(
          selector,
          /^(\.dps\[data-theme='dark'\] )?\.dpe(?![\w-])/,
          `${name}: "${selector}" is not under .dpe`,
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

test('the sheet are imported only by the dashboard layout', () => {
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

test('on a phone the chart scrolls inside its card with every column at least 44px wide', () => {
  const all = blocks(read('dashboard-poster-earnings.css'));
  const phone = all.filter((b) =>
    b.parents.some((p) => /max-width:\s*700px/.test(p)),
  );
  const rule = (selector) =>
    phone.find((b) => b.head.split(',').some((s) => s.trim() === selector));
  const chart = rule('.dpe .dp-chart.dp-many');
  assert.ok(chart, 'the many-column chart has a phone rule');
  assert.match(chart.body, /overflow-x:\s*auto/);
  assert.match(chart.body, /justify-content:\s*flex-start/);
  const col = rule('.dpe .dp-chart.dp-many .dp-col');
  assert.ok(col, 'the columns have a phone rule');
  const basis = /flex:\s*0 0 (\d+)px/.exec(col.body);
  assert.ok(basis && Number(basis[1]) >= 44, 'each column is at least 44px');
  // Scrolling shows every label: none may be hidden to make room.
  assert.ok(!phone.some((b) => /nth-child\(even\)/.test(b.head)));
});

test('the chart scrolls to its latest column when it arrives', () => {
  const bars = readFileSync(
    new URL(
      '../src/components/dashboard-poster/lower/bars.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(bars, /scrollLeft\s*=\s*[^;]*scrollWidth/);
});

test('the ink scene gives the page root (.dp) its tokens, so Earnings is ink, not Home purple', () => {
  const block = blocks(read('dashboard-poster-shell.css')).find((b) =>
    b.head.split(',').some((s) => s.trim() === ".dps[data-scene='ink'] .dp"),
  );
  assert.ok(block, "the shell has a .dps[data-scene='ink'] .dp rule");
  assert.match(block.body, /--bg:\s*#0b0b0b/);
  assert.match(block.body, /--fg:\s*#ffffff/);
});

test('the Free card’s Go Pro is the reference’s .pill.p on ink: purple #7A32F9, white text', () => {
  const sheet = read('../dashboard-poster/dashboard-poster.css');
  const rule = sheet.match(/\.dp \.dp-pill-purple\s*\{([^}]*)\}/);
  assert.ok(rule, '.dp .dp-pill-purple is defined');
  assert.match(rule[1], /background:\s*#7a32f9/i);
  assert.match(rule[1], /color:\s*#fff\b/i);
  const card = readFileSync(
    new URL(
      '../src/components/dashboard-poster/earnings/earnings-sources.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(card, /<Pill tone="purple" href=\{PLAN_HREF\}>\s*Go Pro/);
});

test('the Go Pro pill sits at its own width, left, as the reference (align-self:flex-start)', () => {
  const sheet = read('dashboard-poster-earnings.css');
  const rule = sheet.match(/\.dpe \.dpe-prokept \.dp-pill\s*\{([^}]*)\}/);
  assert.ok(rule, '.dpe .dpe-prokept .dp-pill is defined');
  assert.match(rule[1], /align-self:\s*flex-start/);
});
