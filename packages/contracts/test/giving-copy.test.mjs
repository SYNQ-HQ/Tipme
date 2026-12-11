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
import { GIVING_AUDIT_ACTIONS } from '../dist/index.js';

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
