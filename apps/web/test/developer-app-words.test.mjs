import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bodyOf,
  blankAppForm,
  connectionsLine,
  fieldErrors,
  formErrorsOf,
  limitWords,
  markedLine,
  reviewTag,
  reviewWords,
} from '../src/lib/developers/app-words.ts';
import {
  SCOPE_WORDS,
  appLetter,
  appLogoSrc,
  possessive,
  siteLabel,
} from '../src/lib/oauth/scope-words.ts';

// Connect with TipMe (public API step 8, boards A1–A6): the words and the form's conversions.

test('each review state has the board’s tag; a reviewed app with changes waits', () => {
  assert.deepEqual(reviewTag('draft'), {
    tone: '',
    label: 'Not reviewed',
    dot: false,
  });
  assert.equal(reviewTag('under').label, 'Under review');
  assert.equal(reviewTag('reviewed').label, 'Reviewed');
  assert.equal(reviewTag('reviewed', true).label, 'Changes waiting for review');
  assert.equal(reviewTag('suspended').label, 'Suspended by TipMe');
  assert.equal(reviewTag('rejected').tone, 'bad');
});

test('A4’s giant words: Waiting., Not yet., Reviewed., Stopped.; none before review', () => {
  const words = (reviewState, pendingRevision = null) =>
    reviewWords({ reviewState, pendingRevision }).word;
  assert.equal(words('draft'), null);
  assert.equal(words('under'), 'Waiting.');
  assert.equal(words('rejected'), 'Not yet.');
  assert.equal(words('reviewed'), 'Reviewed.');
  assert.equal(words('suspended'), 'Stopped.');
  assert.match(
    reviewWords({ reviewState: 'reviewed', pendingRevision: {} }).em,
    /waiting for review/,
  );
});

test('the form becomes the API body: one address per line, blanks dropped, empty webhooks null', () => {
  const body = bodyOf({
    ...blankAppForm(),
    name: '  Example Books ',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris:
      'https://books.example.com/back\n\n  http://localhost:3000/back  ',
    returnUrls: '',
    webhookUrlLive: ' ',
  });
  assert.equal(body.name, 'Example Books');
  assert.deepEqual(body.redirectUris, [
    'https://books.example.com/back',
    'http://localhost:3000/back',
  ]);
  assert.deepEqual(body.returnUrls, []);
  assert.equal(body.webhookUrlTest, null);
  assert.equal(body.webhookUrlLive, null);
  assert.equal(body.logoUploadId, null);
  assert.deepEqual(body.scopes, ['pages:read']);
});

test('refused fields are marked with the board’s words; unknown ones are left out', () => {
  const marked = fieldErrors(['website', 'redirectUris.1', 'kind']);
  assert.deepEqual(Object.keys(marked), ['website', 'redirectUris']);
  assert.match(marked.website, /https:\/\//);
  assert.equal(markedLine(4), 'Check the 4 fields marked below.');
  assert.equal(markedLine(1), 'Check the field marked below.');
});

test('limits point up a plan, and Business Pro asks for an agreement', () => {
  assert.equal(limitWords('free').upgrade, 'Pro');
  assert.equal(limitWords('pro').upgrade, 'Business Pro');
  assert.equal(limitWords('business_pro').upgrade, null);
  assert.equal(
    connectionsLine({ live: 128, test: 3 }),
    '128 live connections · 3 test',
  );
  assert.equal(
    connectionsLine({ live: 0, test: 0 }),
    'No live connections · no test',
  );
});

test('every scope has plain words; only messages are private; letters and sites read cleanly', () => {
  assert.equal(Object.keys(SCOPE_WORDS).length, 7);
  assert.deepEqual(
    Object.entries(SCOPE_WORDS)
      .filter(([, w]) => w.private)
      .map(([id]) => id),
    ['tips.messages:read'],
  );
  assert.equal(appLetter(' example'), 'E');
  assert.equal(siteLabel('https://books.example.com/'), 'books.example.com');
  assert.equal(siteLabel('not a url'), 'not a url');
});

test('fix round 1: "Books’" and "Ledger’s"; a logo only from a logo id', () => {
  assert.equal(possessive('Example Books'), 'Example Books’');
  assert.equal(possessive('Ledger'), 'Ledger’s');
  const id = '0193f5a4-1111-7aaa-8bbb-123456789abc';
  assert.match(
    appLogoSrc(id),
    /\/v1\/app-logos\/0193f5a4-1111-7aaa-8bbb-123456789abc\.webp$/,
  );
  assert.equal(appLogoSrc(null), null);
  assert.equal(appLogoSrc('../x'), null);
  assert.equal(appLogoSrc('https://evil.example/x.png'), null);
});

test('fix round 1: the uploaded logo goes in the body, and a refused logo is marked', () => {
  const id = '0193f5a4-1111-7aaa-8bbb-123456789abc';
  assert.equal(
    bodyOf({ ...blankAppForm(), logoUploadId: id }).logoUploadId,
    id,
  );
  assert.equal(blankAppForm().logoUploadId, null);
  assert.deepEqual(Object.keys(fieldErrors(['logoUploadId'])), [
    'logoUploadId',
  ]);
});

test('F1: a fee above the cap marks the fee field with the board’s words; other refusals mark none', () => {
  assert.deepEqual(formErrorsOf({ code: 'APP_FEE_TOO_HIGH' }), {
    fee: 'That’s above the cap TipMe sets. Lower it to the cap or under.',
  });
  assert.deepEqual(
    formErrorsOf({ code: 'VALIDATION_FAILED', fields: ['name'] }),
    fieldErrors(['name']),
  );
  assert.deepEqual(formErrorsOf({ code: 'OAUTH_APP_STATE' }), {});
});

test('I-3 (round 6): an owner not on You collect sends no fee with Save; a refusal marks the fee field', () => {
  const form = {
    ...blankAppForm(),
    name: 'Example Books',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: 'https://books.example.com/back',
    feesOpen: true,
    fee: { kind: 'percent', percent: '5', naira: '' },
  };
  assert.deepEqual(bodyOf({ ...form, ownerOnCollect: true }).fee, {
    kind: 'percent',
    bps: 500,
  });
  // The field is off: a fee saved before stays as it is, and other edits still save.
  assert.equal('fee' in bodyOf({ ...form, ownerOnCollect: false }), false);
  assert.deepEqual(formErrorsOf({ code: 'APP_FEE_OWNER_NOT_COLLECT' }), {
    fee: 'Move to You collect to add a fee. Ask us from Get help and we’ll move your account.',
  });
});
