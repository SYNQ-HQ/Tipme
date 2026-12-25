import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lineWords,
  momentWords,
  newTips,
  parseSeen,
  placeFor,
  seenFrom,
} from '../src/lib/tip-arrival.ts';

const tip = (id, over = {}) => ({
  tipId: id,
  at: `2026-12-24T10:0${id}:00.000Z`,
  supporterLabel: `Person ${id}`,
  hasMessage: false,
  note: null,
  grossMinor: '200000',
  netMinor: '190000',
  state: 'paid',
  ...over,
});

test('a new browser has nothing to announce; after that only unseen paid tips are new', () => {
  assert.deepEqual(newTips(null, [tip(1)]), []);
  const seen = seenFrom('ada', [tip(2), tip(1)], false);
  assert.deepEqual(newTips(seen, [tip(2), tip(1)]), []);
  assert.deepEqual(
    newTips(seen, [tip(4), tip(3, { state: 'confirming' }), tip(2)]).map(
      (t) => t.tipId,
    ),
    [4],
  );
  // The first tip ever, for someone whose list was empty.
  assert.equal(newTips(seenFrom('ada', [], false), [tip(1)]).length, 1);
});

test('an older tip that slides into the page when another leaves it is not new', () => {
  const seen = seenFrom('ada', [tip(5), tip(4)], true);
  assert.deepEqual(newTips(seen, [tip(5), tip(3)]), []);
});

test('what was seen belongs to one person, and damaged storage is nothing seen', () => {
  const saved = JSON.stringify(seenFrom('ada', [tip(1)], false));
  assert.deepEqual(parseSeen(saved, 'ada').ids, ['1']);
  for (const bad of [null, '', '{', '[]', '{"handle":"ada"}'])
    assert.equal(parseSeen(bad, 'ada'), null);
  assert.equal(parseSeen(saved, 'tobi'), null);
});

test('the full moment plays only on a resting Home', () => {
  const rest = {
    visible: true,
    playing: false,
    sheetOpen: false,
    onHome: true,
    restedMs: 5000,
    momentsOn: true,
  };
  assert.equal(placeFor(rest), 'moment');
  assert.equal(placeFor({ ...rest, restedMs: 4999 }), 'line');
  assert.equal(placeFor({ ...rest, onHome: false }), 'line');
  assert.equal(placeFor({ ...rest, momentsOn: false }), 'line');
  assert.equal(placeFor({ ...rest, sheetOpen: true }), 'line-waiting');
  assert.equal(placeFor({ ...rest, visible: false }), 'hold');
  assert.equal(placeFor({ ...rest, playing: true, sheetOpen: true }), 'hold');
});

const plain = {
  detailsHidden: false,
  amountsHidden: false,
  away: false,
  more: false,
  first: false,
};

test('the moment says what was kept, who from, and one note', () => {
  assert.deepEqual(momentWords([tip(1, { note: 'Thank you' })], plain), {
    minor: 190000n,
    from: 'from Person 1',
    note: 'Thank you',
    noteFrom: null,
  });
  assert.equal(
    momentWords([tip(1)], { ...plain, first: true }).from,
    'from Person 1. Your first tip.',
  );
  assert.deepEqual(
    momentWords([tip(3), tip(2, { note: 'Hi' }), tip(1)], {
      ...plain,
      away: true,
    }),
    {
      minor: 570000n,
      from: 'from 3 people while you were away',
      note: 'Hi',
      noteFrom: 'Person 2',
    },
  );
});

test('people are counted only when their names prove it', () => {
  const said = (tips) => momentWords(tips, plain).from;
  assert.equal(said([tip(2, { supporterLabel: null }), tip(1)]), 'from 2 tips');
  assert.equal(
    said([
      tip(2, { supporterLabel: 'Ada' }),
      tip(1, { supporterLabel: 'Ada' }),
    ]),
    'from 2 tips',
  );
});

test('hidden details hide the amount too; hidden amounts keep the name and note', () => {
  const tips = [tip(1, { note: 'Thank you' })];
  assert.deepEqual(momentWords(tips, { ...plain, detailsHidden: true }), {
    minor: null,
    from: null,
    note: null,
    noteFrom: null,
  });
  const quiet = momentWords(tips, { ...plain, amountsHidden: true });
  assert.equal(quiet.minor, null);
  assert.equal(quiet.from, 'from Person 1');
  assert.equal(quiet.note, 'Thank you');
  assert.deepEqual(lineWords(tips, { detailsHidden: true, more: false }), {
    who: null,
    rest: 'You got a new tip',
    minor: null,
  });
});

test('more tips than were read give no figure that would be too small', () => {
  const tips = [tip(2), tip(1)];
  const words = momentWords(tips, { ...plain, more: true, away: true });
  assert.equal(words.minor, null);
  assert.equal(words.from, 'More than 2 tips while you were away');
  assert.equal(
    lineWords(tips, { detailsHidden: false, more: true }).minor,
    null,
  );
});

test('the line names one person, or counts', () => {
  const say = (tips) => lineWords(tips, { detailsHidden: false, more: false });
  assert.deepEqual(say([tip(1)]), {
    who: 'Person 1',
    rest: 'tipped you',
    minor: 190000n,
  });
  assert.equal(say([tip(2), tip(1)]).rest, '2 people tipped you');
  assert.equal(say([tip(2), tip(1)]).minor, 380000n);
});
