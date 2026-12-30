import { noteDay, soonDay } from '~/business/days';

const now = Date.parse('2027-01-02T08:00:00Z');
test('a note’s day is said as people say it, in Lagos', () => {
  expect(noteDay('2027-01-02', now)).toBe('Today');
  expect(noteDay('2027-01-03', now)).toBe('Today');
  expect(noteDay('2027-01-01', now)).toBe('Yesterday');
  expect(noteDay('2026-12-31', now)).toBe('31 Dec 2026');
  expect(noteDay('2027-01-02', Date.parse('2027-03-01T08:00:00Z'))).toBe(
    '2 Jan',
  );
  // Past midnight in Lagos already.
  expect(noteDay('2027-01-02', Date.parse('2027-01-02T23:30:00Z'))).toBe(
    'Yesterday',
  );
});
test('a day that is near needs no year', () => {
  expect(soonDay('2027-01-04T23:30:00Z')).toBe('5 January');
});
