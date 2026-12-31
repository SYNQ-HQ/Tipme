import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANNOUNCEMENT_PICTURES,
  announcementMarkProblems,
  announcementTextProblems,
  opsAnnouncementDraftSchema,
  opsAnnouncementEditSchema,
  opsAnnouncementSendSchema,
} from '../dist/index.js';

// Staff announcements (owner-approved, 14 Nov 2026).
const draft = (extra = {}) => ({
  subject: 'Lower fees on TipMe',
  preheader: 'TipMe’s fee is going down.',
  text: 'From 1 December, TipMe’s fee on each tip is going down.',
  buttonLabel: null,
  buttonUrl: null,
  audience: 'everyone',
  kind: 'news',
  ...extra,
});

test('a draft takes the words, an audience and an optional button', () => {
  assert.equal(opsAnnouncementDraftSchema.safeParse(draft()).success, true);
  assert.equal(
    opsAnnouncementDraftSchema.safeParse(
      draft({ buttonLabel: 'See the fees', buttonUrl: '/pro' }),
    ).success,
    true,
  );
  for (const audience of ['everyone', 'free', 'pro', 'business_owners'])
    assert.equal(
      opsAnnouncementDraftSchema.safeParse(draft({ audience })).success,
      true,
    );
});

test('a draft refuses what an announcement may not hold', () => {
  for (const change of [
    { subject: '' },
    { text: ' ' },
    { audience: 'staff' },
    { buttonLabel: 'Go', buttonUrl: null },
    { buttonLabel: null, buttonUrl: '/pro' },
    { buttonLabel: 'Go', buttonUrl: 'http://example.com' },
    { buttonLabel: 'Go', buttonUrl: 'javascript:alert(1)' },
    { text: 'Our partner Bachs charges a fee.' },
    { subject: 'TipMe is now licensed' },
    { extra: 1 },
  ])
    assert.equal(
      opsAnnouncementDraftSchema.safeParse(draft(change)).success,
      false,
      JSON.stringify(change),
    );
});

test('an edit carries the revision read; a send carries a reason and the revision', () => {
  assert.equal(opsAnnouncementEditSchema.safeParse(draft()).success, false);
  assert.equal(
    opsAnnouncementEditSchema.safeParse({ ...draft(), revision: 2 }).success,
    true,
  );
  assert.equal(
    opsAnnouncementSendSchema.safeParse({ reason: 'short', revision: 1 })
      .success,
    false,
  );
  assert.equal(
    opsAnnouncementSendSchema.safeParse({
      reason: 'Telling everyone about the new fees',
      revision: 1,
    }).success,
    true,
  );
});

test('text problems name the partner and approval claims', () => {
  assert.deepEqual(announcementTextProblems('Paid via bachs, CBN approved'), [
    'provider_name',
    'regulatory_claim',
  ]);
  assert.deepEqual(announcementTextProblems('Lower fees'), []);
});

// The owner's ruling (14 Nov 2026): news is opt-in; a service notice goes to everyone.
test('a draft says which kind it is; a service notice goes to everyone', () => {
  assert.equal(
    opsAnnouncementDraftSchema.safeParse({ ...draft(), kind: 'news' }).success,
    true,
  );
  assert.equal(
    opsAnnouncementDraftSchema.safeParse({ ...draft(), kind: 'service' })
      .success,
    true,
  );
  assert.equal(
    opsAnnouncementDraftSchema.safeParse({
      ...draft({ audience: 'pro' }),
      kind: 'service',
    }).success,
    false,
  );
  assert.equal(
    opsAnnouncementDraftSchema.safeParse({ ...draft(), kind: 'promo' }).success,
    false,
  );
});

test('Settings has a News and announcements switch, optional for older clients', async () => {
  const { notificationPrefsSchema } = await import('../dist/index.js');
  const base = {
    tipEmails: true,
    weeklyReports: true,
    milestones: true,
    guideEmails: true,
  };
  assert.equal(notificationPrefsSchema.safeParse(base).success, true);
  assert.equal(
    notificationPrefsSchema.safeParse({ ...base, newsEmails: true }).success,
    true,
  );
});

// The email maker, part 1 (owner-approved, 25 Dec 2026).
const greeting = (extra = {}) =>
  draft({
    kind: 'update',
    template: 'greeting',
    picture: 'heart-present',
    heading: 'Merry Christmas, {name}.\nSomeone wants to meet you.',
    text: 'Hello.\n\n[card] You are TipMe member | No. {number} | Thank you.',
    ...extra,
  });
const ok = (value) => opsAnnouncementDraftSchema.safeParse(value).success;

test('a draft without the new fields is a plain letter', () => {
  const { data } = opsAnnouncementDraftSchema.safeParse(draft());
  assert.equal(data.template, 'plain');
  assert.equal(data.picture, 'none');
  assert.equal(data.heading, null);
});

test('a plain letter has no heading or picture; the others need a heading', () => {
  assert.equal(ok(draft({ heading: 'Hi' })), false);
  assert.equal(ok(draft({ picture: 'heart-present' })), false);
  assert.equal(ok(greeting()), true);
  assert.equal(ok(greeting({ heading: null })), false);
  assert.equal(ok(greeting({ heading: ' ' })), false);
  assert.equal(ok(greeting({ heading: 'a'.repeat(161) })), false);
  assert.equal(ok(greeting({ template: 'poster' })), false);
  assert.equal(ok(greeting({ heading: 'TipMe is now licensed' })), false);
});

test('“For everyone” takes any audience; a service notice only everyone', () => {
  for (const audience of ['everyone', 'free', 'pro', 'business_owners'])
    assert.equal(ok(greeting({ audience })), true, audience);
  assert.equal(ok(draft({ kind: 'service', audience: 'pro' })), false);
});

test('a name or number belongs in the heading and text, spelled exactly', () => {
  const problems = (extra) => announcementMarkProblems(greeting(extra));
  assert.deepEqual(problems(), []);
  assert.deepEqual(problems({ subject: 'Hi {name}' }), ['mark_outside_text']);
  assert.deepEqual(problems({ preheader: 'No. {number}' }), [
    'mark_outside_text',
  ]);
  assert.deepEqual(
    problems({ buttonLabel: 'Go {name}', buttonUrl: '/dashboard' }),
    ['mark_outside_text'],
  );
  for (const text of [
    'Hi {nmae}',
    'Hi {Name}',
    'Hi { name }',
    'Hi {first name}',
    'Hi {name',
    'Hi name}',
    'Hi {name-x}',
    'Hi {{name}}',
  ])
    assert.deepEqual(problems({ text }), ['unknown_mark'], text);
  assert.deepEqual(problems({ heading: 'Hi {nam}' }), ['unknown_mark']);
  // Outside them nothing is filled in, so any brace would show.
  for (const subject of ['Hi {Name}', 'Hi { name }', 'Hi {name'])
    assert.deepEqual(problems({ subject }), ['mark_outside_text'], subject);
  assert.equal(ok(greeting({ text: 'Hi {nmae}' })), false);
  assert.equal(ok(draft({ subject: 'Hi {name}' })), false);
});

test('a card, number or picture line has all its pieces', () => {
  for (const line of [
    '[card] one',
    '[card] a | b | c | d',
    '[card] a | | c',
    '[number] 199',
    '[number] | features',
    '[picture] cat',
    '[picture] none',
    '[crad] a | b',
    '[number] 1 | a\n[number] 2 | b\n[number] 3 | c\n[number] 4 | d',
    '[ card ] a | b',
    '- [card] a | b',
    '**[card] a | b**',
    '##No space',
    '### Too deep',
    '# One',
    '[number] Twelve thousand people | tipped',
  ]) {
    assert.deepEqual(
      announcementMarkProblems(greeting({ text: line })),
      ['broken_piece'],
      line,
    );
    // A plain letter has no such lines: the words stay words.
    assert.deepEqual(announcementMarkProblems(draft({ text: line })), [], line);
  }
  for (const line of [
    '[card] a | b',
    '[number] 10% → 5% | our fee',
    '[number] 1 | a\n[number] 2 | b\n[number] 3 | c\n\nThen\n\n[number] 4 | d',
    '[picture] home-present',
    '[picture] new-year',
    '[picture] home-soon',
    '[picture] dashboard-new',
    '[picture] apps-next',
    'See [this] page',
    'We are #1',
    '[number] ₦1,000,000 | tipped',
  ])
    assert.deepEqual(
      announcementMarkProblems(greeting({ text: line })),
      [],
      line,
    );
});

test('the pictures at the top are the ones the database takes; a text line may use any', () => {
  // announcements_picture (migration 0187) lists these three. A new picture goes in a text line, so
  // it needs no database change.
  assert.deepEqual(
    [...ANNOUNCEMENT_PICTURES],
    ['none', 'heart-present', 'home-present'],
  );
  assert.equal(ok(greeting({ picture: 'new-year' })), false);
  assert.equal(ok(greeting({ text: '[picture] new-year\n\nHello.' })), true);
});

test('a line that is only the name would be empty for someone with no page', () => {
  const problems = (extra) => announcementMarkProblems(greeting(extra));
  for (const extra of [
    { heading: '{name}' },
    { heading: 'Merry Christmas.\n{name}!' },
    { text: '## {name}' },
    { text: '1. {name}' },
    { text: '- **{name}**' },
    { text: '[card] This belongs to | {name}' },
    { text: 'Hello.\n\n{name},' },
  ])
    assert.deepEqual(problems(extra), ['name_alone'], JSON.stringify(extra));
  assert.deepEqual(problems({ text: '## Hi {name}' }), []);
});

test('an edit from a page older than the templates says nothing about them', () => {
  const { data } = opsAnnouncementEditSchema.safeParse({
    ...draft({ text: '## A heading\n\n[card] a | b' }),
    revision: 2,
  });
  for (const key of ['template', 'picture', 'heading'])
    assert.equal(key in data, false, key);
  const edit = (extra) =>
    opsAnnouncementEditSchema.safeParse({ ...greeting(extra), revision: 2 })
      .success;
  assert.equal(edit(), true);
  assert.equal(edit({ heading: null }), false);
  // All three or none.
  assert.equal(
    opsAnnouncementEditSchema.safeParse({
      ...draft({ template: 'greeting' }),
      revision: 2,
    }).success,
    false,
  );
});
