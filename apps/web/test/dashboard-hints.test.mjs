import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADMIN_HINTS,
  DASHBOARD_HINTS,
  EMPTY_SESSION,
  HINT_MOVES,
  HINT_VISITS,
  HINT_WORDS,
  HINTS_KEY,
  HINTS_SESSION_KEY,
  allHintsDone,
  countHintVisit,
  hintActive,
  markHintDone,
  markHintNudged,
  hintNudgeDue,
  parseHintSession,
  parseHintStore,
  pickEverywhere,
  resetHints,
  retireHints,
} from '../src/lib/dashboard-hints.ts';

// The dashboard hints (owner, 15 Dec 2026; hints board H1–H16, S1, S2, W1): small tips beside
// hidden moves. A hint goes for good on this device once the move is made, or after it has been on
// screen on 3 visits; a visit is a browser session (the board's approved default). "Show tips
// again" (Settings, On this device) brings the dashboard's back, or ends them all.

const none = () => parseHintStore(null);

test('the keys and the visit limit', () => {
  assert.equal(HINTS_KEY, 'tm-dp-hints');
  assert.equal(HINTS_SESSION_KEY, 'tm-dp-hints-s');
  assert.equal(HINT_VISITS, 3);
  assert.deepEqual(DASHBOARD_HINTS, [
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'H7',
    'H8',
    'H9',
    'H10',
    'H11',
    'H12',
    'H13',
  ]);
  assert.deepEqual(ADMIN_HINTS, ['H14', 'H15', 'H16']);
});

test('the words are the board’s, word for word', () => {
  assert.equal(HINT_WORDS.H1, 'Hold the number to withdraw');
  assert.equal(HINT_WORDS.H2, 'Tap the eye to hide your balance');
  assert.equal(HINT_WORDS.H4, 'Drag a note around. Tap one to read it.');
  assert.equal(HINT_WORDS.H4mouse, 'Drag a note around. Click one to read it.');
  assert.equal(HINT_WORDS.H5, 'Grab a note and let go. It swings.');
  assert.equal(HINT_WORDS.H6, 'Type an amount, or pick one below.');
  assert.equal(HINT_WORDS.H8, 'Keep holding until the bar fills.');
  assert.equal(HINT_WORDS.H9, 'Slap a sticker anywhere on the page.');
  assert.equal(
    HINT_WORDS.H10,
    'Drag it anywhere. Double-click it, or select it and press Delete, to peel it off.',
  );
  assert.equal(
    HINT_WORDS.H10touch,
    'Drag it anywhere. Drop it on “Drop here to remove” to peel it off.',
  );
  assert.equal(HINT_WORDS.H11, 'Tap for sound.');
  assert.equal(HINT_WORDS.H12, 'Money moments can be turned off in Settings.');
  assert.equal(
    HINT_WORDS.H13,
    'Your cursor is a heart here. You can change it in Settings.',
  );
  assert.equal(HINT_WORDS.H14, 'Hold the word to change it.');
  assert.equal(
    HINT_WORDS.H15,
    'Hold to confirm. Letting go early does nothing.',
  );
});

test('the Get help list has the board’s twelve moves, in order', () => {
  assert.equal(HINT_MOVES.length, 12);
  assert.deepEqual(
    HINT_MOVES.map((m) => m.title),
    [
      'Hold your balance',
      'Hide your balance',
      'Throw the coins',
      'Move the notes',
      'Swing the notes on Tips',
      'Type how much',
      'Or hold the circle',
      'Hold to send',
      'Stickers',
      'Sound',
      'Moments, cursor and tips',
      'Screen wipes',
    ],
  );
  assert.equal(
    HINT_MOVES[0].say,
    'On Home, press and hold the big number to go to Withdraw. With a keyboard, select it and press Enter.',
  );
  // Never a payment partner's name, never a promise about money.
  for (const m of HINT_MOVES) assert.doesNotMatch(m.say, /bachs|guarantee/i);
});

test('a broken or missing store reads as nothing seen', () => {
  assert.deepEqual(parseHintStore(null), {});
  assert.deepEqual(parseHintStore('not json'), {});
  assert.deepEqual(parseHintStore('[1,2]'), {});
  assert.deepEqual(parseHintStore('{"H1":{"v":"x","d":1},"Q":{"v":1}}'), {
    H1: { v: 0, d: false },
  });
  assert.deepEqual(parseHintSession(null), EMPTY_SESSION);
  assert.deepEqual(parseHintSession('{"seen":{"H1":1,"zz":1},"g":"H11"}'), {
    seen: { H1: 1 },
    nudged: {},
    g: 'H11',
  });
  assert.deepEqual(parseHintSession('{"g":"nope"}'), EMPTY_SESSION);
});

test('a new hint is active; done ends it for good', () => {
  const store = none();
  assert.equal(hintActive(store, EMPTY_SESSION, 'H1'), true);
  const done = markHintDone(store, 'H1');
  assert.equal(hintActive(done, EMPTY_SESSION, 'H1'), false);
  assert.equal(hintActive(done, EMPTY_SESSION, 'H2'), true);
  // Pure: the old store is untouched.
  assert.deepEqual(store, {});
});

test('a visit counts once per session, however often the hint is seen in it', () => {
  let store = none();
  let session = EMPTY_SESSION;
  for (let i = 0; i < 5; i += 1)
    ({ store, session } = countHintVisit(store, session, 'H1'));
  assert.equal(store.H1.v, 1);
  assert.equal(session.seen.H1, 1);
});

test('after 3 visits the hint goes, but stays for the rest of the third', () => {
  let store = none();
  for (let visit = 1; visit <= 3; visit += 1) {
    let session = EMPTY_SESSION;
    assert.equal(hintActive(store, session, 'H6'), true, `visit ${visit}`);
    ({ store, session } = countHintVisit(store, session, 'H6'));
    // Still on screen for the rest of this visit.
    assert.equal(hintActive(store, session, 'H6'), true);
  }
  assert.equal(store.H6.v, HINT_VISITS);
  assert.equal(hintActive(store, EMPTY_SESSION, 'H6'), false);
});

test('a done hint is never counted again', () => {
  const store = markHintDone(none(), 'H2');
  const { store: after } = countHintVisit(store, EMPTY_SESSION, 'H2');
  assert.equal(after.H2.v, 0);
});

test('the nudge plays once per session, and never once the hint is done', () => {
  let session = EMPTY_SESSION;
  const store = none();
  assert.equal(hintNudgeDue(store, session, 'H1'), true);
  session = markHintNudged(session, 'H1');
  assert.equal(hintNudgeDue(store, session, 'H1'), false);
  assert.equal(hintNudgeDue(store, EMPTY_SESSION, 'H2'), true);
  assert.equal(
    hintNudgeDue(markHintDone(store, 'H2'), EMPTY_SESSION, 'H2'),
    false,
  );
});

test('Show tips again: on brings the dashboard’s back from the start; admin ones stay', () => {
  let store = none();
  store = markHintDone(store, 'H1');
  store = markHintDone(store, 'H14');
  store = countHintVisit(store, EMPTY_SESSION, 'H6').store;
  const back = resetHints(store);
  assert.equal(hintActive(back, EMPTY_SESSION, 'H1'), true);
  assert.equal(back.H6, undefined);
  assert.deepEqual(back.H14, { v: 0, d: true });
});

test('Show tips again: off ends every dashboard hint now', () => {
  const off = retireHints(none());
  for (const id of DASHBOARD_HINTS)
    assert.equal(hintActive(off, EMPTY_SESSION, id), false, id);
  assert.equal(hintActive(off, EMPTY_SESSION, 'H14'), true);
  assert.equal(allHintsDone(off, EMPTY_SESSION), true);
  assert.equal(allHintsDone(none(), EMPTY_SESSION), false);
});

test('all done counts a hint still showing in this session as not done', () => {
  let store = retireHints(none());
  store = { ...store, H6: { v: 3, d: false } };
  assert.equal(allHintsDone(store, EMPTY_SESSION), true);
  assert.equal(
    allHintsDone(store, { ...EMPTY_SESSION, seen: { H6: 1 } }),
    false,
  );
});

const where = (o = {}) => ({
  stickers: true,
  hasSticker: false,
  heart: false,
  ...o,
});

test('one Everywhere hint per session, in order: + Sticker, sound, heart cursor', () => {
  const store = none();
  const first = pickEverywhere(store, EMPTY_SESSION, where({ heart: true }));
  assert.equal(first.id, 'H9');
  assert.equal(first.session.g, 'H9');
  // The same one for the rest of the session, wherever the person goes.
  assert.equal(pickEverywhere(store, first.session, where()).id, 'H9');
  // No stickers on this screen (Withdraw): it waits, and nothing else takes its place.
  assert.equal(
    pickEverywhere(store, first.session, where({ stickers: false })).id,
    null,
  );
  const s9 = markHintDone(store, 'H9');
  const next = pickEverywhere(s9, EMPTY_SESSION, where({ heart: true }));
  assert.equal(next.id, 'H11');
  const s11 = markHintDone(s9, 'H11');
  assert.equal(
    pickEverywhere(s11, EMPTY_SESSION, where({ heart: true })).id,
    'H13',
  );
  // The heart cursor's hint only where the heart shows (mouse or pen, not reduced, not lite).
  assert.equal(pickEverywhere(s11, EMPTY_SESSION, where()).id, null);
});

test('the first sticker hands the slot to H10 in the same session', () => {
  const picked = pickEverywhere(none(), EMPTY_SESSION, where());
  const store = markHintDone(none(), 'H9');
  assert.equal(
    pickEverywhere(store, picked.session, where({ hasSticker: true })).id,
    'H10',
  );
  // A later session: H10 again while stickers are on the page, never before the first one.
  assert.equal(
    pickEverywhere(store, EMPTY_SESSION, where({ hasSticker: true })).id,
    'H10',
  );
  assert.equal(pickEverywhere(store, EMPTY_SESSION, where()).id, 'H11');
});

test('a session whose Everywhere hint has gone shows no other one', () => {
  const picked = pickEverywhere(
    none(),
    EMPTY_SESSION,
    where({ stickers: false }),
  );
  assert.equal(picked.id, 'H11');
  const done = markHintDone(none(), 'H11');
  assert.equal(pickEverywhere(done, picked.session, where()).id, null);
});
