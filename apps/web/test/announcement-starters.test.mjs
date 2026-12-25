import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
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
    ['christmas-2026', 'greeting', 'tips'],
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
    '**Saviour and everyone at TipMe**',
  ])
    assert.ok(draft.text.includes(words), words);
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
