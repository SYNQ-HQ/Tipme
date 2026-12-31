import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ANNOUNCEMENT_TEXT_PICTURES,
  announcementMarkProblems,
  opsAnnouncementDraftSchema,
} from '@tipme/contracts';
import {
  draftOf,
  KINDS,
  MARKS,
  markProblemWords,
  sameDraft,
  STARTERS,
  withTemplate,
} from '../src/lib/ops-announcement-words.ts';

// The email maker, part 1 (owner-approved, 25 Dec 2026): what staff can start an announcement from.
const starter = (id) => STARTERS.find((s) => s.id === id).draft;

test('every starter can be saved as it is', () => {
  assert.deepEqual(
    STARTERS.map((s) => s.id),
    ['new-year-2027', 'christmas-2026', 'greeting', 'tips'],
  );
  for (const { id, draft } of STARTERS) {
    const parsed = opsAnnouncementDraftSchema.safeParse(draft);
    assert.equal(parsed.success, true, id);
    // Saving changes nothing, so the form doesn't say "unsaved" straight after.
    assert.equal(sameDraft(parsed.data, draft), true, id);
    assert.equal(draft.kind, 'update', id);
  }
});

test('the Christmas starter is the email the owner approved', () => {
  const draft = starter('christmas-2026');
  assert.equal(draft.subject, 'Merry Christmas. Someone wants to meet you.');
  assert.equal(
    draft.preheader,
    'Plus your TipMe number, and a peek at what’s next.',
  );
  assert.equal(
    draft.heading,
    'Merry Christmas, {name}.\nSomeone wants to meet you.',
  );
  assert.equal(draft.picture, 'heart-present');
  assert.equal(draft.audience, 'everyone');
  assert.equal(draft.buttonLabel, null);
  for (const words of [
    '[card] You are TipMe member | No. {number} | However big this gets, that number is yours.',
    '[number] 199 | features and fixes built',
    '[number] 10% → 5% | our fee on each tip, cut in half',
    '[picture] home-present',
    '**Reply to this email with one.**',
    '**The team at TipMe**',
  ])
    assert.ok(draft.text.includes(words), words);
});

test('the New Year starter is the email the owner approved', async () => {
  const { NEW_YEAR } =
    await import('../../../packages/mail/test/fixtures/new-year.mjs');
  const { subject, preheader, template, picture, heading, text, ...rest } =
    starter('new-year-2027');
  assert.deepEqual(
    { subject, preheader, template, picture, heading, text },
    NEW_YEAR,
  );
  assert.equal(rest.kind, 'update');
  assert.equal(rest.audience, 'everyone');
  assert.equal(rest.buttonLabel, 'See your new dashboard');
  assert.equal(rest.buttonUrl, '/dashboard');
});

test('changing the template keeps the words and never leaves a draft that can’t be saved', () => {
  const plain = withTemplate(starter('christmas-2026'), 'plain');
  assert.equal(plain.heading, null);
  assert.equal(plain.picture, 'none');
  assert.equal(plain.text, starter('christmas-2026').text);
  const back = withTemplate({ ...plain, subject: 'Hello' }, 'greeting');
  assert.equal(back.heading, 'Hello');
  assert.equal(opsAnnouncementDraftSchema.safeParse(back).success, true);
  // Trying Plain and coming back brings the heading and picture back.
  const again = withTemplate(plain, 'greeting', starter('christmas-2026'));
  assert.equal(again.heading, starter('christmas-2026').heading);
  assert.equal(again.picture, 'heart-present');
  // Between the two designed ones, the heading and picture stay.
  const tips = withTemplate(starter('christmas-2026'), 'tips');
  assert.equal(tips.heading, starter('christmas-2026').heading);
  assert.equal(tips.picture, 'heart-present');
});

test('every picture the text may name is one the email can draw, and the help lists it', async () => {
  const { ANNOUNCEMENT_PICTURE_FILES } =
    await import('../../../packages/mail/src/templates/types/announcement-text.ts');
  assert.deepEqual(
    [...ANNOUNCEMENT_TEXT_PICTURES].sort(),
    Object.keys(ANNOUNCEMENT_PICTURE_FILES).sort(),
  );
  const help = MARKS.find((m) => m.example.startsWith('[picture]')).means;
  for (const key of ANNOUNCEMENT_TEXT_PICTURES)
    assert.ok(help.includes(key), key);
});

test('each mark in the help is one the email takes', () => {
  for (const { example } of MARKS)
    assert.deepEqual(
      announcementMarkProblems({ ...starter('greeting'), text: example }),
      [],
      example,
    );
  for (const problem of [
    'mark_outside_text',
    'unknown_mark',
    'broken_piece',
    'name_alone',
  ])
    assert.ok(markProblemWords[problem].length > 20, problem);
});

test('the three kinds say who gets each, and an opened draft keeps its design', () => {
  assert.deepEqual(
    KINDS.map((k) => k.value),
    ['update', 'news', 'service'],
  );
  assert.match(KINDS[0].hint, /^Every account with a confirmed email/);
  const draft = starter('greeting');
  assert.equal(
    sameDraft(draftOf({ ...draft, id: 'x', state: 'draft' }), draft),
    true,
  );
});
