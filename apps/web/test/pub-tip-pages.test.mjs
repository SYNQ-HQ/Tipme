import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { test } from 'node:test';
import { pageGuardProblems } from './shown-page.mjs';

register('./tsx-alias-loader.mjs', import.meta.url);
const { tipTrouble } = await import('../src/components/pub/tip-trouble.ts');
const { CONNECTION_COPY } = await import('../src/lib/connection-copy.ts');
const {
  AMOUNT_MISMATCH,
  CHECK_UNREACHED,
  DOLLARS_CLOSED,
  QUOTE_STALE,
  START_ENDED,
  START_UNKNOWN,
  amountsChanged,
} = await import('../src/lib/tip-form-words.ts');
const { failureMessage } =
  await import('../src/components/use-appreciation-form.ts');

// The redesigned pages about a tip (25 Dec 2026), behind public_redesign.

const rangeText = '₦2,000 or more';
const trouble = (answer, waited) =>
  tipTrouble({ answer, recipient: 'Adaeze', rangeText, waited });

test('nothing wrong says nothing', () => assert.equal(trouble(''), null));

test('a payment that may have started is never offered again', () => {
  const said = trouble(START_UNKNOWN);
  assert.equal(said.next, 'wait');
  assert.equal(said.tone, 'warn');
  assert.equal(said.title, 'Don’t tip again yet');
  assert.doesNotMatch(said.words, /haven’t paid|wasn’t charged|nothing was/i);
});

test('a few minutes on it can be asked about, still never as a new tip', () => {
  for (const said of [trouble(START_UNKNOWN, true), trouble(CHECK_UNREACHED)]) {
    assert.equal(said.next, 'check');
    assert.equal(said.title, 'Don’t tip again yet');
    assert.doesNotMatch(said.words, /haven’t paid|wasn’t charged|nothing was/i);
  }
  assert.equal(trouble(START_ENDED).next, 'tip');
});

test('someone paused at a business: nothing charged, and no reason given', () => {
  const said = failureMessage(
    { ok: false, status: 409, code: 'TIPS_PAUSED_HERE' },
    rangeText,
    'Adaeze',
  );
  assert.equal(
    said,
    'This person isn’t taking tips here right now. Nothing was charged.',
  );
  assert.doesNotMatch(said, /limit|Pro|free|business/i);
});

test('“You haven’t paid anything” only for a tip that never reached TipMe', () => {
  for (const answer of [
    CONNECTION_COPY.tipOffline,
    CONNECTION_COPY.tipDropped,
  ]) {
    assert.match(trouble(answer).words, /You haven’t paid anything\.$/);
    assert.equal(trouble(answer).next, 'again');
  }
  for (const answer of [AMOUNT_MISMATCH, QUOTE_STALE, 'Anything else.'])
    assert.equal(trouble(answer).words, answer);
});

test('amounts that no longer hold ask for a fresh page, not another try', () => {
  assert.equal(trouble(amountsChanged(rangeText)).next, 'refresh');
  assert.equal(
    trouble(amountsChanged(rangeText)).title,
    'Adaeze’s amounts have changed',
  );
  assert.equal(trouble(AMOUNT_MISMATCH).next, 'refresh');
  assert.equal(trouble(QUOTE_STALE).next, 'tip');
});

test('dollars closed: said once, and naira is the way on', () => {
  const answer = failureMessage(
    { ok: false, status: 409, code: 'DOLLAR_TIPS_CLOSED' },
    '$5 or more',
    'Adaeze',
  );
  assert.equal(answer, DOLLARS_CLOSED);
  assert.deepEqual(trouble(answer), {
    title: 'Dollar tips are closed right now',
    words: 'You can still tip in naira.',
    tone: 'warn',
    next: 'naira',
  });
});

const SRC = new URL('../src/', import.meta.url);
const PUB = new URL('components/pub/', SRC);
const read = (path) => readFileSync(new URL(path, SRC), 'utf8');
/** Each sheet beside pub.css, and the one module that may link it. */
const SHEETS = readdirSync(PUB).filter((name) => /^pub-.+\.css$/.test(name));

test('every rule of these sheets sits under .pub, or reads it from the document', () => {
  assert.ok(SHEETS.length >= 2);
  for (const sheet of SHEETS) {
    const css = read(`components/pub/${sheet}`);
    const heads = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('{')
      .slice(0, -1)
      .map((part) => part.split(/[;}]/).at(-1).trim())
      .filter((head) => !/^(@|from|to|\d+%)/.test(head));
    for (const head of heads)
      assert.match(
        head,
        /^(\.pub|(body|html):has\(\s*\.pub)/,
        `${sheet}: ${head}`,
      );
    assert.deepEqual(pageGuardProblems(css, sheet), []);
  }
});

test('they are linked only by their own loaders, never by a page', () => {
  const importers = {};
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(dir, SRC))) {
      const path = `${dir}${entry}`;
      if (statSync(new URL(path, SRC)).isDirectory()) walk(`${path}/`);
      else if (/\.tsx?$/.test(path))
        for (const sheet of SHEETS)
          if (read(path).includes(`${sheet}'`))
            (importers[sheet] ??= []).push(path);
    }
  };
  walk('');
  for (const sheet of SHEETS)
    for (const path of importers[sheet] ?? [''])
      assert.match(path, /^components\/pub\/pub-[a-z]+-sheet\.tsx$/, sheet);
});
