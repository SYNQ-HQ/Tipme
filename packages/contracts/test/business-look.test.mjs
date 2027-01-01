import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUSINESS_COLOURS,
  businessHoursSchema,
  businessLookSchema,
  hoursLine,
  openLine,
} from '../dist/index.js';

// The customers' page (board batch 49): colour, welcome and opening hours. Hours are Lagos time, UTC+1.

const day = (open, close) => ({ open, close });
const week = (...days) => days;
const usual = week(
  ...Array(4).fill(day('09:00', '22:00')),
  ...Array(2).fill(day('09:00', '23:30')),
  null,
);
/** 4 January 2027 is a Monday. `n` is the day from Monday, the time is Lagos's. */
const at = (n, time) =>
  new Date(`2027-01-${String(4 + n).padStart(2, '0')}T${time}:00+01:00`);

test('white words on each of the six colours are easy to read', () => {
  const part = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  const line = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  assert.deepEqual(
    BUSINESS_COLOURS.map(({ name }) => name),
    ['TipMe purple', 'Pepper', 'Leaf', 'Ocean', 'Coffee', 'Black'],
  );
  for (const { name, hex } of BUSINESS_COLOURS) {
    const light =
      0.2126 * line(part(hex, 0)) +
      0.7152 * line(part(hex, 1)) +
      0.0722 * line(part(hex, 2));
    assert.ok(1.05 / (light + 0.05) >= 4.5, name);
  }
});

test('a welcome is tidied, and an empty one means none', () => {
  const read = (welcome) =>
    businessLookSchema.safeParse({ colour: 'leaf', welcome });
  assert.equal(read('  Eat \n well. ').data.welcome, 'Eat well.');
  assert.equal(read('   ').data.welcome, null);
  assert.equal(read('é'.repeat(120)).success, true);
  assert.equal(read('é'.repeat(121)).success, false);
  assert.equal(
    businessLookSchema.safeParse({ colour: '#ff0000', welcome: '' }).success,
    false,
  );
});

test('a welcome can’t carry a link, an email or a number to pay', () => {
  for (const welcome of [
    'Order at mamaput.ng',
    'Write to me@mamaput.ng',
    'Pay into 0123456789',
  ])
    assert.equal(
      businessLookSchema.safeParse({ colour: 'leaf', welcome }).success,
      false,
      welcome,
    );
});

test('hours are seven days of real times, and a week with none is no hours', () => {
  const read = (hours) => businessHoursSchema.safeParse({ hours });
  assert.deepEqual(read(usual).data.hours, usual);
  assert.equal(read(Array(7).fill(null)).data.hours, null);
  assert.equal(read(null).data.hours, null);
  assert.equal(read(usual.slice(1)).success, false);
  assert.equal(read([day('9:00', '22:00'), ...usual.slice(1)]).success, false);
  assert.equal(read([day('09:00', '24:00'), ...usual.slice(1)]).success, false);
});

test('a place says until when it is open, or when it opens', () => {
  assert.equal(openLine(usual, at(0, '12:00')), 'Open until 22:00');
  assert.equal(openLine(usual, at(0, '09:00')), 'Open until 22:00');
  assert.equal(openLine(usual, at(0, '08:59')), 'Closed now. Opens at 09:00');
  assert.equal(openLine(usual, at(0, '22:00')), 'Closed now. Opens at 09:00');
  // Saturday night: nothing on Sunday, so the day is said.
  assert.equal(
    openLine(usual, at(5, '23:45')),
    'Closed now. Opens on Monday at 09:00',
  );
  assert.equal(openLine(usual, at(6, '10:00')), 'Closed now. Opens at 09:00');
  assert.equal(openLine(null, at(0, '12:00')), null);
});

test('a place open past midnight is still open then', () => {
  const late = week(...Array(4).fill(null), day('18:00', '02:00'), null, null);
  assert.equal(openLine(late, at(4, '23:00')), 'Open until 02:00');
  assert.equal(openLine(late, at(5, '01:59')), 'Open until 02:00');
  assert.equal(
    openLine(late, at(5, '02:00')),
    'Closed now. Opens on Friday at 18:00',
  );
  // Sunday's night runs into Monday, across the week's end.
  const sunday = week(...Array(6).fill(null), day('20:00', '01:00'));
  assert.equal(openLine(sunday, at(0, '00:30')), 'Open until 01:00');
});

test('the same time twice is all day and night', () => {
  const always = week(...Array(7).fill(day('00:00', '00:00')));
  assert.equal(openLine(always, at(2, '03:00')), 'Open 24 hours');
  assert.equal(hoursLine(always), 'Open 24 hours');
  // One such day, then closed: it ends when it ends.
  const once = week(day('00:00', '00:00'), ...Array(6).fill(null));
  assert.equal(openLine(once, at(0, '12:00')), 'Open until 00:00');
  // Two together: the end is more than a day off, so its day is said.
  const two = week(
    ...Array(2).fill(day('00:00', '00:00')),
    ...Array(5).fill(null),
  );
  assert.equal(openLine(two, at(0, '12:00')), 'Open until Wednesday at 00:00');
});

test('the owner’s list says a place’s hours in one line', () => {
  assert.equal(hoursLine(usual), 'Open 09:00 to 22:00 most days');
  assert.equal(
    hoursLine(week(...Array(7).fill(day('08:00', '20:00')))),
    'Open 08:00 to 20:00 every day',
  );
  assert.equal(
    hoursLine(week(...Array(6).fill(null), day('10:00', '14:00'))),
    'Open 10:00 to 14:00 on Sunday',
  );
  assert.equal(
    hoursLine(
      week(
        day('08:00', '20:00'),
        day('09:00', '20:00'),
        ...Array(5).fill(null),
      ),
    ),
    'Open 2 days a week',
  );
  assert.equal(hoursLine(null), null);
});
