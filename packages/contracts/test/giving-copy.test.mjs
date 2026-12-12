import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DOCUMENT_PREVIEW_COPY,
  GIVING_COPY,
  GIVING_ROUTE_AUDIT_WORDS,
  GIVING_ROUTE_COPY,
  GIVING_ROUTE_NOTIFICATION_KINDS,
  GIVING_SETTLEMENT_AUDIT_WORDS,
  GIVING_SETTLEMENT_COPY,
  OPS_GIVING_DETAILS_COPY,
} from '../dist/copy.js';
import {
  GIVING_AUDIT_ACTIONS,
  GIVING_SETTLEMENT_AUDIT_ACTIONS,
} from '../dist/index.js';

const ORG = 'Grace Assembly';
const banned = /bachs|wallet|licen[cs]ed|regulated|approved|insured|protected/i;

/** Every string the copy can produce, functions called with plausible arguments. */
function everyString(value) {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function')
    return everyString(value(ORG, 'Offering', '₦5,000'));
  return Object.values(value).flatMap(everyString);
}

test('no Giving word names the partner or promises licence, approval or safety', () => {
  const words = everyString(GIVING_COPY);
  assert.ok(words.length > 8);
  for (const word of words) assert.doesNotMatch(word, banned, word);
  // The slices' own words are scanned too; they start empty and may stay so.
  for (const copy of [
    GIVING_ROUTE_COPY,
    GIVING_SETTLEMENT_COPY,
    GIVING_ROUTE_AUDIT_WORDS,
    GIVING_SETTLEMENT_AUDIT_WORDS,
  ])
    for (const word of everyString(copy))
      assert.doesNotMatch(word, banned, word);
});

test('the Giving audit words cover every audit action, slices included', () => {
  assert.deepEqual(
    Object.keys(GIVING_COPY.dashboard.audit.actions).sort(),
    [...GIVING_AUDIT_ACTIONS].sort(),
  );
});

test('the strings the spec fixes are exact', () => {
  assert.equal(GIVING_COPY.whatToGive, 'What would you like to give towards?');
  assert.equal(GIVING_COPY.notSure(ORG), 'Not sure? Give to Grace Assembly');
  assert.equal(
    GIVING_COPY.payingTo(ORG, 'Offering'),
    'Paying to Grace Assembly · Offering',
  );
  assert.equal(
    GIVING_COPY.payingTo(ORG, 'Offering', 'Ikeja'),
    'Paying to Grace Assembly · Ikeja · Offering',
  );
  assert.equal(GIVING_COPY.give('₦5,000'), 'Give ₦5,000');
  assert.equal(GIVING_COPY.paidVia(ORG), 'Paid via TipMe for Grace Assembly');
  assert.equal(
    GIVING_COPY.shareContact(ORG),
    'Share my contact with Grace Assembly',
  );
  assert.equal(GIVING_COPY.verified, 'Verified');
  assert.equal(
    GIVING_COPY.notTakingGifts(ORG),
    'Grace Assembly isn’t taking gifts yet.',
  );
  assert.equal(GIVING_COPY.partner, 'our payment partner');
  assert.equal(
    GIVING_COPY.notices.verifiedTitle(ORG),
    'Grace Assembly is verified',
  );
  assert.equal(GIVING_COPY.notices.moreBody('x'), 'TipMe’s note: x');
  const s = GIVING_COPY.setup;
  assert.equal(s.getReady.title, 'Get ready to take gifts');
  assert.equal(s.getReady.steps.created, 'Organisation created');
  assert.equal(s.getReady.steps.categories, 'Your categories are ready');
  assert.equal(s.getReady.steps.send, 'Send for verification');
  assert.equal(s.getReady.steps.checking, 'TipMe is checking');
  assert.equal(s.getReady.steps.verified, 'Verified');
  assert.equal(s.verification.send, 'Send to TipMe');
  assert.equal(s.verification.submittedTitle, 'TipMe is checking');
  assert.equal(
    s.verification.ownerSends,
    'Your organisation’s owner sends it for verification.',
  );
  assert.equal(s.categories.more, 'More');
  assert.equal(s.categories.moreLabel('Tithe'), 'More for Tithe');
});

test('the document preview and Reveal details words are clean and exact', () => {
  for (const copy of [DOCUMENT_PREVIEW_COPY, OPS_GIVING_DETAILS_COPY])
    for (const word of everyString(copy))
      assert.doesNotMatch(word, banned, word);
  assert.equal(OPS_GIVING_DETAILS_COPY.reveal, 'Reveal details');
  assert.equal(
    DOCUMENT_PREVIEW_COPY.openFullSizeOf('Registration certificate (CAC)'),
    'Open full size: Registration certificate (CAC)',
  );
  assert.equal(
    GIVING_COPY.setup.verification.caption('proof.pdf', '240 KB'),
    'proof.pdf · 240 KB',
  );
  assert.equal(
    GIVING_COPY.setup.verification.captionSaved('PDF', '240 KB', '3 Dec'),
    'PDF · 240 KB · added 3 Dec',
  );
});

test('every route word passes the ban', () => {
  const words = [
    ...everyString(GIVING_ROUTE_COPY),
    ...everyString(GIVING_ROUTE_COPY.notices.switchedTitle(ORG, 'direct')),
    ...everyString(GIVING_ROUTE_COPY.notices.switchedTitle(ORG, 'collect')),
    ...everyString(GIVING_ROUTE_COPY.notices.accountReadyTitle(ORG)),
    ...everyString(GIVING_ROUTE_COPY.notices.accountActionTitle(ORG)),
    ...everyString(GIVING_ROUTE_AUDIT_WORDS),
  ];
  assert.ok(words.length > 20);
  for (const word of words) assert.doesNotMatch(word, banned, word);
  assert.deepEqual(Object.keys(GIVING_ROUTE_AUDIT_WORDS).sort(), [
    'direct_account.started',
    'route.switched',
  ]);
});

test('the route lines are the spec sentences with a full stop', () => {
  const plain = (text) => text.replaceAll('’', "'");
  assert.equal(
    plain(GIVING_ROUTE_COPY.dashboard.line.direct),
    "Gifts go into your organisation's account with our payment partner.",
  );
  assert.equal(
    GIVING_ROUTE_COPY.dashboard.line.collect,
    'TipMe collects your gifts and pays them out to you.',
  );
  assert.equal(
    GIVING_ROUTE_COPY.notices.switchedTitle(ORG, 'collect'),
    'Grace Assembly now receives gifts through TipMe',
  );
  assert.deepEqual(
    [...GIVING_ROUTE_NOTIFICATION_KINDS],
    [
      'giving_route_switched',
      'giving_direct_account_ready',
      'giving_direct_account_action_needed',
    ],
  );
});

test('every settlement audit action has words', () => {
  assert.ok(GIVING_SETTLEMENT_AUDIT_ACTIONS.length >= 4);
  for (const action of GIVING_SETTLEMENT_AUDIT_ACTIONS) {
    assert.ok(GIVING_SETTLEMENT_AUDIT_WORDS[action]?.length > 0, action);
  }
});

test('the owner’s bank words: the step, the card and its states are clean and exact', () => {
  const words = GIVING_SETTLEMENT_COPY.bank;
  assert.equal(
    GIVING_COPY.setup.getReady.steps.bank,
    GIVING_SETTLEMENT_COPY.getReady.bank,
  );
  assert.equal(GIVING_COPY.setup.sections.bank, 'Your organisation’s bank');
  assert.equal(words.checking.title, 'We’re checking this bank’s name');
  assert.equal(
    words.account('Guaranty Trust Bank', '6789'),
    'Guaranty Trust Bank ••6789',
  );
  assert.match(words.held.body('12 Dec, 10:30'), /12 Dec, 10:30/);
  // Nothing promises an email that isn't sent, or withdrawals 3a doesn't make.
  assert.doesNotMatch(words.checking.body, /email/i);
  assert.doesNotMatch(
    GIVING_SETTLEMENT_COPY.bankNotices.approved.body,
    /withdraw/i,
  );
  // A name staff accepted doesn't claim it matches.
  assert.doesNotMatch(words.ready.acceptedBody, /matches/);
  // Still being set up: our payment partner, never its name.
  assert.match(words.settingUp.body, /our payment partner/i);
  // No refusal, state or step line names the partner or promises approval, licence or safety.
  for (const word of [
    ...everyString(words),
    ...everyString(GIVING_SETTLEMENT_COPY.getReady),
    ...everyString(GIVING_COPY.setup.getReady),
  ])
    assert.doesNotMatch(word, banned, word);
  // Every refusal the owner's bank routes can answer has its words.
  for (const code of [
    'GIVING_BANK_NAME_MISMATCH',
    'GIVING_REGISTERED_NAME_MISSING',
    'GIVING_SETTLEMENT_NOT_ALLOWED',
    'WITHDRAWALS_PAUSED',
    'BANK_NAME_UNKNOWN',
    'CODE_INVALID',
    'TOO_MANY_CODES',
  ])
    assert.equal(typeof words.refusals[code], 'string', code);
});

test('slice 3b’s Settlement, Withdraw and Paid out words are clean, exact and never say safe', () => {
  const words = everyString(GIVING_SETTLEMENT_COPY);
  assert.ok(words.length > 40);
  for (const word of words) {
    assert.doesNotMatch(word, banned, word);
    assert.doesNotMatch(word, /\bsafe|protected/i, word);
  }
  const s = GIVING_SETTLEMENT_COPY;
  assert.equal(
    s.settlement.differences,
    'We’re checking a difference between our records. We’ll tell you when it’s sorted.',
  );
  assert.equal(s.gift.paidOutToAccount, 'Sent to your organisation’s account');
  assert.equal(s.gift.paidOutToBank, 'Paid to your bank');
  assert.equal(
    s.gift.feeLine('₦3,000', '₦97,000'),
    'Fee ₦3,000 · To your organisation ₦97,000',
  );
  assert.equal(
    s.withdraw.tipmePays('₦50'),
    'Fee ₦0. TipMe pays the ₦50 withdrawal fee.',
  );
  assert.equal(
    s.withdrawals.status.part_paid,
    'Part paid, part back in your balance',
  );
  assert.equal(s.nav, 'Settlement');
  assert.equal(s.admins.canWithdraw, 'Can withdraw');
  // Every refusal a withdrawal can answer has its words.
  for (const code of [
    'GIVING_WITHDRAW_NOT_ALLOWED',
    'GIVING_BANK_NEEDED',
    'WITHDRAWAL_FIRST_CAP',
    'WITHDRAWAL_DAILY_LIMIT',
    'INSUFFICIENT_BALANCE',
    'WITHDRAWAL_TOO_SMALL',
    'WITHDRAWAL_BELOW_FEE',
    'WITHDRAWAL_FEE_CHANGED',
    'WITHDRAWALS_PAUSED',
    'WITHDRAWALS_SWITCHED_OFF',
    'PAYOUT_DESTINATION_NEEDED',
    'PAYOUT_SETUP_NEEDED',
    'PAYOUT_PROVIDER_UNAVAILABLE',
    'CODE_INVALID',
    'SIGN_IN_LOCKED',
    'TOO_MANY_CODES',
    'EMAIL_VERIFICATION_REQUIRED',
    'IDEMPOTENCY_CONFLICT',
  ])
    assert.equal(typeof s.withdraw.refusals[code], 'string', code);
});
