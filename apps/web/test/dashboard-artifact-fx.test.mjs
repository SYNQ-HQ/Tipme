import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  heartCursorOn,
  rippleBox,
  wipeColour,
  wipeTarget,
} from '../src/lib/dashboard-fx.ts';
import {
  heldNext,
  heldReleased,
  landedTip,
  tipActWords,
} from '../src/lib/money-moments.ts';
import { actWords } from '../src/lib/poster-withdraw.ts';
import { dragSwing, grabSwing, releaseSwing } from '../src/lib/tip-ropes.ts';

// Batch B of the guards-off effects (gap audit D #19, #20, #25, #26, #27, #32): the pure parts.

test('wipeColour: the next screen’s scene colour (MOTION §6), the base for the rest', () => {
  assert.equal(wipeColour('/dashboard', 'light'), '#7A32F9');
  assert.equal(wipeColour('/dashboard/withdraw', 'dark'), '#7A32F9');
  assert.equal(wipeColour('/dashboard/tips', 'light'), '#E9DDFF');
  assert.equal(wipeColour('/dashboard/business', 'light'), '#0b0b0b');
  assert.equal(wipeColour('/dashboard/settings', 'light'), '#f4f2ee');
  assert.equal(wipeColour('/dashboard/settings', 'dark'), '#0b0b0b');
});

const link = (o) => ({
  href: '/dashboard/tips',
  origin: 'https://usetipme.xyz',
  linkOrigin: 'https://usetipme.xyz',
  from: '/dashboard',
  button: 0,
  modified: false,
  target: '',
  download: false,
  reduced: false,
  lite: false,
  ...o,
});

test('wipeTarget: a plain click on another dashboard screen wipes to its path', () => {
  assert.equal(wipeTarget(link({})), '/dashboard/tips');
  assert.equal(
    wipeTarget(link({ href: '/dashboard/settings?x=1#get-paid' })),
    '/dashboard/settings',
  );
});

test('wipeTarget: no wipe for the same screen, other sites, new tabs, modifiers, reduced or lite', () => {
  assert.equal(
    wipeTarget(link({ href: '/dashboard', from: '/dashboard' })),
    null,
  );
  assert.equal(wipeTarget(link({ href: '/dashboard#x' })), null);
  assert.equal(wipeTarget(link({ href: '/pricing' })), null);
  assert.equal(wipeTarget(link({ linkOrigin: 'https://example.com' })), null);
  assert.equal(wipeTarget(link({ target: '_blank' })), null);
  assert.equal(wipeTarget(link({ download: true })), null);
  assert.equal(wipeTarget(link({ modified: true })), null);
  assert.equal(wipeTarget(link({ button: 1 })), null);
  assert.equal(wipeTarget(link({ reduced: true })), null);
  assert.equal(wipeTarget(link({ lite: true })), null);
});

test('heartCursorOn: fine pointer with hover only, never reduced or lite', () => {
  assert.equal(
    heartCursorOn({ fine: true, reduced: false, lite: false }),
    true,
  );
  assert.equal(
    heartCursorOn({ fine: false, reduced: false, lite: false }),
    false,
  );
  assert.equal(
    heartCursorOn({ fine: true, reduced: true, lite: false }),
    false,
  );
  assert.equal(
    heartCursorOn({ fine: true, reduced: false, lite: true }),
    false,
  );
});

const rounded = (box) =>
  Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v)]));

test('rippleBox: 2.2 × the longer side, centred on the tap (reference ripple)', () => {
  const rect = { left: 100, top: 50, width: 200, height: 60 };
  assert.deepEqual(rounded(rippleBox(rect, 150, 70)), {
    d: 440,
    left: -170,
    top: -200,
  });
});

test('rippleBox: a keyboard click (no point) ripples from the middle', () => {
  const rect = { left: 100, top: 50, width: 200, height: 60 };
  assert.deepEqual(rounded(rippleBox(rect, 0, 0)), {
    d: 440,
    left: -120,
    top: -190,
  });
});

const tip = (id, state, at = '2026-12-14T10:00:00Z') => ({
  kind: 'tip',
  id,
  at,
  amountMinor: '200000',
  state,
  supporterLabel: 'Ada',
  bank: null,
});

test('landedTip: nothing on the first read', () => {
  assert.equal(landedTip(null, [tip('a', 'paid')]), null);
});

test('landedTip: a paid tip not seen before lands; the newest when several', () => {
  const before = new Map([['tip-a', 'paid']]);
  const rows = [
    tip('c', 'paid', '2026-12-14T10:02:00Z'),
    tip('b', 'paid', '2026-12-14T10:01:00Z'),
    tip('a', 'paid'),
  ];
  assert.equal(landedTip(before, rows)?.id, 'c');
});

test('landedTip: a confirming tip that clears lands; an unpaid one or a withdrawal does not', () => {
  assert.equal(
    landedTip(new Map([['tip-a', 'confirming']]), [tip('a', 'paid')])?.id,
    'a',
  );
  assert.equal(landedTip(new Map(), [tip('a', 'confirming')]), null);
  assert.equal(
    landedTip(new Map(), [{ ...tip('w', 'paid'), kind: 'withdrawal' }]),
    null,
  );
  assert.equal(
    landedTip(new Map([['tip-a', 'paid']]), [tip('a', 'paid')]),
    null,
  );
});

const w = (payoutId, state) => ({ payoutId, state, amountMinor: '2000000' });

test('heldReleased: an in-review withdrawal that moves on is released', () => {
  const before = new Map([['p1', 'in_review']]);
  assert.equal(heldReleased(before, [w('p1', 'processing')])?.payoutId, 'p1');
  assert.equal(heldReleased(before, [w('p1', 'sent')])?.payoutId, 'p1');
});

test('heldReleased: not on the first read, not while held, not when it failed, not the act’s own', () => {
  assert.equal(heldReleased(null, [w('p1', 'processing')]), null);
  const before = new Map([['p1', 'in_review']]);
  assert.equal(heldReleased(before, [w('p1', 'in_review')]), null);
  assert.equal(heldReleased(before, [w('p1', 'failed')]), null);
  assert.equal(heldReleased(before, [w('p1', 'reversed')]), null);
  assert.equal(heldReleased(before, [w('p1', 'processing')], 'p1'), null);
  assert.equal(
    heldReleased(new Map([['p1', 'processing']]), [w('p1', 'sent')]),
    null,
  );
});

test('heldNext: On hold → Released → the ending, one beat at a time', () => {
  assert.equal(heldNext('checking', 'checking'), 'checking');
  assert.equal(heldNext('checking', 'way'), 'way');
  assert.equal(heldNext('checking', 'landed'), 'way');
  assert.equal(heldNext('way', 'way'), 'way');
  assert.equal(heldNext('way', 'landed'), 'landed');
  assert.equal(heldNext('way', 'failed'), 'failed');
  assert.equal(heldNext('landed', 'way'), 'landed');
});

test('actWords held: "On hold", then "Released" (reference holdAct)', () => {
  const o = {
    amount: '₦20,000',
    receive: '₦20,000',
    bank: 'GTBank ••4821',
    held: true,
  };
  assert.equal(actWords('checking', o).title, 'On hold');
  assert.match(actWords('checking', o).say, /Your money is safe\.$/);
  assert.equal(actWords('way', o).title, 'Released');
  assert.equal(
    actWords('way', o).say,
    'Check passed. It’s on its way to your bank.',
  );
  assert.equal(actWords('landed', o).title, 'Landed.');
  // The withdrawal act's own words are unchanged.
  assert.equal(
    actWords('checking', { ...o, held: false }).title,
    'Being checked',
  );
});

test('tipActWords: landing then tipped, with the note and the name (reference tipAct)', () => {
  const o = {
    supporter: 'Amaka',
    note: 'Thanks for the call.',
    hideDetails: false,
  };
  assert.deepEqual(tipActWords(false, o), {
    title: 'A tip is landing',
    say: 'From Amaka, right now.',
    em: 'Amaka',
    from: 'Amaka',
    stamp: 'TIPPED',
  });
  assert.deepEqual(tipActWords(true, o), {
    title: 'You got tipped.',
    say: '“Thanks for the call.” Amaka',
    em: 'Amaka',
    from: 'Amaka',
    stamp: 'TIPPED',
  });
});

test('tipActWords: hidden details never name the supporter or show the note', () => {
  const o = { supporter: 'Amaka', note: 'Secret', hideDetails: true };
  const words = tipActWords(true, o);
  assert.equal(words.from, 'A supporter');
  assert.doesNotMatch(words.say, /Amaka|Secret/);
  assert.equal(
    tipActWords(true, { supporter: null, note: null, hideDetails: false }).from,
    'A supporter',
  );
  // No note: the landing line stays.
  assert.equal(
    tipActWords(true, { supporter: 'Bo', note: null, hideDetails: false }).say,
    'From Bo, right now.',
  );
});

const card = () => ({ a: 4, v: 3, len: 120, g: 1, ph: 0 });

test('grab/drag/release: past 6px the card follows (dx × .3, ±65°), keeps the last speed', () => {
  const s = card();
  const grab = grabSwing(s, 100);
  dragSwing(s, grab, 104);
  assert.equal(s.held, undefined);
  assert.equal(s.a, 4);
  dragSwing(s, grab, 150);
  assert.equal(s.held, true);
  assert.equal(s.a, 4 + 50 * 0.3);
  // The last point is the press: lastX moves only once the card is held (reference).
  assert.equal(grab.dv, (150 - 100) * 22);
  dragSwing(s, grab, 1000);
  assert.equal(s.a, 65);
  assert.equal(releaseSwing(s, grab), true);
  assert.equal(s.held, false);
  assert.equal(s.v, (1000 - 150) * 22);
});

test('release without a drag is a click, not a fling', () => {
  const s = card();
  const grab = grabSwing(s, 100);
  dragSwing(s, grab, 103);
  assert.equal(releaseSwing(s, grab), false);
  assert.equal(s.v, 3);
});
