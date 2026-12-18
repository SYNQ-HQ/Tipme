import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  COLLECT_BANK_NAME_NOTICES,
  COLLECT_COPY,
  COLLECT_WITHDRAW_WORDS,
} from '@tipme/contracts/copy';

// You collect (spec §10, plan Task 14): every recipient and supporter string comes from one
// constant, word for word as the spec writes it. The spec's table is read here, so a change to
// either side fails this test.
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path) => readFileSync(`${repoRoot}/${path}`, 'utf8');

/** The quoted texts of §10's table, by its "Where" column. */
function specTable() {
  const spec = read('docs/superpowers/specs/2026-11-19-you-collect-design.md');
  const section = spec.slice(
    spec.indexOf('## 10. Copy'),
    spec.indexOf('## 11. '),
  );
  const rows = {};
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 4 || !cells[2]?.startsWith('"')) continue;
    rows[cells[1]] = [...cells[2].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  }
  return rows;
}

/** Every string the constant can produce, with a sample value put in where one is taken. */
function everyString() {
  return Object.entries(COLLECT_COPY).map(([key, value]) => [
    key,
    typeof value === 'function' ? value('Ada') : value,
  ]);
}

test('collect copy is the spec’s, and never names the partner or says wallet, protected or insured', () => {
  const table = specTable();
  const expected = {
    'Dashboard, no bank yet': [COLLECT_COPY.dashboardNoBank],
    'Balance note': [COLLECT_COPY.balanceNote],
    'Withdraw, no bank': [
      COLLECT_COPY.withdrawNoBank,
      COLLECT_COPY.withdrawOwnName,
    ],
    'Name hint': [COLLECT_COPY.nameHint],
    'Name missing': [
      COLLECT_COPY.firstNameMissing,
      COLLECT_COPY.lastNameMissing,
    ],
    'Finding the account': [COLLECT_COPY.findingAccount],
    'Account not found': [COLLECT_COPY.accountNotFound],
    'Name confirm': [COLLECT_COPY.nameConfirm('{BANK NAME}')],
    Checking: [COLLECT_COPY.checking],
    'Manual check': [COLLECT_COPY.manualCheck],
    'Name mismatch': [COLLECT_COPY.nameMismatch],
    Verified: [COLLECT_COPY.verified],
    'On its way': [COLLECT_COPY.onItsWay],
    'Reminder, day 7 / 21': [COLLECT_COPY.reminder('{amount}')],
    'Reminder, day 28': [COLLECT_COPY.reminderLast('{date}')],
    'Paused (recipient)': [COLLECT_COPY.pausedRecipient],
    'Paused (supporter)': [COLLECT_COPY.pausedSupporter('{Name}')],
    Receipt: [
      COLLECT_COPY.receipt('{Name}'),
      COLLECT_COPY.receiptPassOn('{Name}'),
    ],
    'First withdrawal cap': [COLLECT_COPY.firstWithdrawalCap('{amount}')],
    'Dispute hold': [COLLECT_COPY.disputeHold('{amount}')],
  };
  // Every row of the table, and nothing the table doesn't have.
  assert.deepEqual(table, expected);
  assert.equal(
    Object.keys(COLLECT_COPY).length,
    Object.values(expected).flat().length,
  );

  for (const [key, text] of everyString()) {
    assert.equal(typeof text, 'string', key);
    // The partner is never named (owner rule, 1 Nov 2026), and nothing implies a licence or a bank.
    assert.doesNotMatch(text, /bachs/i, key);
    assert.doesNotMatch(
      text,
      /wallet|protected|insured|account with TipMe|licen[cs]e|regulat/i,
      key,
    );
  }
});

test('the API’s mismatch words are the same as the form’s', () => {
  const filter = read('apps/api/src/http/api-exception.filter.ts');
  const words = (code) =>
    new RegExp(`\\b${code}:\\s*(['"])(.*?)\\1,`).exec(filter)?.[2];
  assert.equal(words('NAME_MISMATCH'), COLLECT_COPY.nameMismatch);
  assert.equal(words('BANK_NAME_UNKNOWN'), COLLECT_COPY.accountNotFound);
});

test('the strings that take a value put it where the spec does', () => {
  assert.equal(
    COLLECT_COPY.nameConfirm('ADA OKAFOR'),
    'Is this you? ADA OKAFOR',
  );
  assert.equal(
    COLLECT_COPY.pausedSupporter('Ada'),
    'Ada can’t take tips right now. Please try again later.',
  );
  assert.equal(COLLECT_COPY.receipt('Ada'), 'Paid to TipMe for Ada');
  assert.equal(
    COLLECT_COPY.firstWithdrawalCap('₦20,000'),
    'Your first withdrawal can be up to ₦20,000.',
  );
  assert.equal(
    COLLECT_COPY.receiptPassOn('Ada'),
    'TipMe passes your tip on to Ada.',
  );
  assert.equal(
    COLLECT_COPY.verified,
    'You’re all set. Your tips are arriving, and you can withdraw them once they’re ready.',
  );
  assert.equal(COLLECT_COPY.onItsWay, 'Arriving');
  // Flow fixes #10: never "on their way to you", which read as money already going to the bank.
  assert.doesNotMatch(COLLECT_COPY.verified, /on (its|their) way/i);
});

test('the Withdraw wait lines and daily line are the spec’s words, shortened for the New accounts box (spec §4.6, flow fixes #12)', () => {
  assert.equal(COLLECT_WITHDRAW_WORDS.newAccountsTitle, 'New accounts');
  assert.equal(
    COLLECT_WITHDRAW_WORDS.waitFirst('₦50,000'),
    'Your first ₦50,000 in tips arrives straight away.',
  );
  assert.equal(
    COLLECT_WITHDRAW_WORDS.waitAfter('12 hours'),
    'After that, tips arrive 12 hours after they’re received.',
  );
  assert.equal(
    COLLECT_WITHDRAW_WORDS.waitLineNoAllowance('12 hours'),
    'Tips arrive 12 hours after they’re received.',
  );
  assert.equal(
    COLLECT_WITHDRAW_WORDS.dailyLimit('₦200,000'),
    'You can withdraw up to ₦200,000 a day.',
  );
  for (const text of [
    COLLECT_WITHDRAW_WORDS.waitFirst('₦1'),
    COLLECT_WITHDRAW_WORDS.waitAfter('1 hour'),
    COLLECT_WITHDRAW_WORDS.dailyLimit('₦1'),
  ])
    assert.doesNotMatch(text, /bachs|verified identity|KYC|wallet|insured/i);
});

// Bank-name check (spec 2026-12-09 §3.4, plan Task 7): the person's notices, word for word.
test('the bank-name notices are the plan’s words', () => {
  assert.deepEqual(COLLECT_BANK_NAME_NOTICES, {
    review: {
      title: 'We’re checking your bank account',
      body: 'We’re checking your bank account by hand. Withdrawals wait until we’re done. We’ll tell you when it’s done.',
    },
    approved: {
      title: 'Your bank account is checked',
      body: 'Your bank account is checked. You can withdraw again.',
    },
    refused: {
      title: 'Add a bank account in your name',
      body: 'We couldn’t match this bank account to your name, so we removed it. Add an account in your name to withdraw.',
    },
  });
});

test('notice copy names no provider', () => {
  for (const [kind, notice] of Object.entries(COLLECT_BANK_NAME_NOTICES))
    for (const text of Object.values(notice))
      for (const word of [
        /bachs/i,
        /kyc/i,
        /verified identity/i,
        /licen[cs]e/i,
      ])
        assert.doesNotMatch(text, word, kind);
});
