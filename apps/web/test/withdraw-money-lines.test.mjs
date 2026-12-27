import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Money-safety proofs (withdraw-and-audit plan, carried over from states Task 12): the only
// reassuring money lines on Withdraw are the ones the code proves, and only where it proves them.
const src = fileURLToPath(new URL('../src', import.meta.url));
const VIEW = 'app/dashboard/withdraw/withdraw-view.tsx';
const view = readFileSync(join(src, VIEW), 'utf8');
// Per-provider balances, Task 9: a failed part of a split request is released on its own
// (releaseFailedPayout), so its line may say so too, only in partsView's failed case.
const STATE = 'lib/withdraw-state.ts';
const state = readFileSync(join(src, STATE), 'utf8');
// The poster Withdraw's money act (plan 2026-12-12-dashboard-withdraw-fidelity, Task 4) says it only
// for a withdrawal the API reports failed, in actWords's failed case.
const POSTER = 'lib/poster-withdraw.ts';
const poster = readFileSync(join(src, POSTER), 'utf8');
// The poster Withdraw's list of withdrawals (plan 2026-12-12-dashboard-withdraw-fidelity, Task 6):
// the same failed row's line, under the same one guard.
const LOWER = 'components/dashboard-poster/withdraw/lower.tsx';
const lower = readFileSync(join(src, LOWER), 'utf8');

// The redesigned Withdraw (24 Dec 2026): the sentence is one constant, said in outWords's failed case
// and beside a newest withdrawal that failed; the list's line shows only what backMinor() returns.
const REDESIGN = 'lib/redesign-withdraw.ts';
const REDESIGN_PAGE = 'components/dashboard-redesign/withdraw.tsx';
const REDESIGN_LIST = 'components/dashboard-redesign/withdraw-history.tsx';
// The redesigned Giving Money (27 Dec 2026): only for a withdrawal that came back, whole or in part
// (redesign-giving-money.test.mjs).
const GIVING = 'lib/redesign-giving-money.ts';

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [path] : [];
  });
}

/** The source from `start` to the first `end` after it (inclusive), or null. */
function between(text, start, end) {
  const from = text.indexOf(start);
  if (from === -1) return null;
  const to = text.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `no ${end} after ${start}`);
  return text.slice(from, to + end.length);
}

test('“back in your balance” appears only on Withdraw and in the design-system specimen', () => {
  const found = sourceFiles(src)
    .filter((path) => /back in your balance/i.test(readFileSync(path, 'utf8')))
    .map((path) => relative(src, path).split(sep).join('/'))
    .sort();
  for (const path of found)
    assert.ok(
      [
        VIEW,
        STATE,
        POSTER,
        LOWER,
        REDESIGN,
        REDESIGN_LIST,
        GIVING,
        'app/design-system/states-specimen.tsx',
      ].includes(path),
      `${path} says “back in your balance”`,
    );
});

/** The failed row's own line: from `row.state === 'failed' && (` to the `)}` after its `</p>`. */
const FAILED_GUARD = "row.state === 'failed' && (";
function failedGuard() {
  const from = view.indexOf(FAILED_GUARD);
  if (from === -1) return null;
  const close = view.indexOf('</p>', from);
  assert.notEqual(close, -1, 'the failed line is one paragraph');
  const to = view.indexOf(')}', close);
  assert.doesNotMatch(
    view.slice(close + '</p>'.length, to),
    /<|\{/,
    'nothing else is guarded',
  );
  return { from, to };
}

test('on Withdraw, a balance line or a safe line is only in the failed row', () => {
  // Every such line sits under `case 'failed':` in describe(), before the next case, or inside
  // the ledger's one `row.state === 'failed' && (…)` expression.
  const guard = failedGuard();
  for (const pattern of [/back in your balance/gi, /\bsafe=/g]) {
    for (const match of view.matchAll(pattern)) {
      const before = view.slice(0, match.index);
      const lastCase = [...before.matchAll(/case '([a-z_]+)':/g)].at(-1);
      const describeEnd = view.indexOf('function History');
      const inDescribe =
        lastCase && lastCase[1] === 'failed' && match.index < describeEnd;
      const inGuard =
        guard !== null && match.index > guard.from && match.index < guard.to;
      assert.ok(
        inDescribe || inGuard,
        `${match[0]} at ${match.index} is outside the failed row`,
      );
    }
  }
});

test('“Back in your balance” is written only for a failed row, once, with that row’s amount', () => {
  const lines = [...view.matchAll(/Back in your balance:/g)];
  assert.equal(lines.length, 1, 'one “Back in your balance:” line');
  const guard = failedGuard();
  assert.ok(guard, `the line is guarded by ${FAILED_GUARD}`);
  assert.equal(
    view.indexOf(FAILED_GUARD, guard.from + 1),
    -1,
    'one failed guard',
  );
  const expression = view.slice(guard.from, guard.to);
  assert.match(
    expression,
    /Back in your balance: <Money minor=\{row\.amountMinor\} \/>/,
  );
  assert.ok(lines[0].index > guard.from && lines[0].index < guard.to);
});

test('the unconfirmed slip carries no safe line and no money words', () => {
  const slip = between(view, '<Slip tone="unsure"', '</Slip>');
  assert.ok(slip, 'withdraw-view.tsx renders an unsure slip');
  assert.doesNotMatch(slip, /\bsafe=/);
  assert.doesNotMatch(slip, /money|balance|paid|safe/i);
});

test('the instrument carries no reassurance', () => {
  const meter = between(view, 'className="withdraw__meter"', '</section>');
  assert.ok(meter, 'withdraw-view.tsx renders the instrument');
  assert.doesNotMatch(meter, /safe|protected|guarantee/i);
});

test('a split request’s failed part says its money is back, only in partsView’s failed case', () => {
  const from = state.indexOf('export function partsView(');
  assert.notEqual(from, -1, 'withdraw-state.ts has partsView');
  const to = state.indexOf('\n}\n', from);
  const matches = [...state.matchAll(/back in your balance/gi)];
  assert.equal(matches.length, 1, 'one failed-part line');
  for (const match of matches) {
    assert.ok(
      match.index > from && match.index < to,
      'the line is inside partsView',
    );
    const lastCase = [
      ...state.slice(from, match.index).matchAll(/case '([a-z_]+)':/g),
    ].at(-1);
    assert.equal(lastCase?.[1], 'failed', 'the line is the failed case');
  }
});

test('the poster’s act says the money is back only in actWords’s failed case', () => {
  const from = poster.indexOf('export function actWords(');
  assert.notEqual(from, -1, 'poster-withdraw.ts has actWords');
  const to = poster.indexOf('\n}\n', from);
  const matches = [...poster.matchAll(/back in your balance/gi)];
  assert.equal(matches.length, 1, 'one failed line');
  for (const match of matches) {
    assert.ok(
      match.index > from && match.index < to,
      'the line is inside actWords',
    );
    const lastCase = [
      ...poster.slice(from, match.index).matchAll(/case '([a-z_]+)':/g),
    ].at(-1);
    assert.equal(lastCase?.[1], 'failed', 'the line is the failed case');
  }
});

test('the poster’s list says “Back in your balance” only for a failed row, once, with its amount', () => {
  const from = lower.indexOf(FAILED_GUARD);
  assert.notEqual(from, -1, `lower.tsx guards the line with ${FAILED_GUARD}`);
  assert.equal(lower.indexOf(FAILED_GUARD, from + 1), -1, 'one failed guard');
  const close = lower.indexOf('</p>', from);
  assert.notEqual(close, -1, 'the failed line is one paragraph');
  const to = lower.indexOf(')}', close);
  assert.doesNotMatch(
    lower.slice(close + '</p>'.length, to),
    /<|\{/,
    'nothing else is guarded',
  );
  const lines = [...lower.matchAll(/back in your balance/gi)];
  assert.equal(lines.length, 1, 'one “Back in your balance:” line');
  assert.ok(lines[0].index > from && lines[0].index < to);
  assert.match(
    lower.slice(from, to),
    // Amount: Money that hides with Hide balance (G2 fix round 1).
    /Back in your balance: <Amount minor=\{row\.amountMinor\} \/>/,
  );
  for (const match of lower.matchAll(/\bsafe=/g))
    assert.ok(match.index > from && match.index < to, 'safe= only there');
});

// The one receipt-email line lives in actWords (lib/poster-withdraw), said only when the account has a
// verified email (poster-withdraw.test.mjs). The screens never say it themselves: phone sign-in
// accounts have none.
test('the poster Withdraw screens never promise an email themselves', () => {
  const dir = join(src, 'components/dashboard-poster/withdraw');
  for (const path of [...sourceFiles(dir), join(src, LOWER)])
    assert.doesNotMatch(
      readFileSync(path, 'utf8'),
      /\bemail(ed)? you\b/i,
      `${relative(src, path)} promises an email`,
    );
});

test('the redesigned Withdraw says money is back only where a payout failed', () => {
  const read = (path) => readFileSync(join(src, path), 'utf8');
  const words = read(REDESIGN);
  const uses = (text) => [...text.matchAll(/\bBACK\b/g)].length;
  assert.equal(uses(words), 2, 'its definition and one use');
  const failed = words.slice(words.indexOf('export function outWords('));
  assert.match(between(failed, "case 'failed':", 'case '), /\$\{BACK\}/);
  const page = read(REDESIGN_PAGE);
  assert.equal(uses(page), 2, 'its import and one use');
  assert.match(
    between(page, "outKind(newest) === 'failed' && (", '</span>'),
    /\{BACK\}/,
  );
  const list = read(REDESIGN_LIST);
  assert.equal([...list.matchAll(/back in your balance/gi)].length, 1);
  assert.match(
    between(list, '{back !== null && (', '</small>'),
    /Back in your balance/,
  );
});
