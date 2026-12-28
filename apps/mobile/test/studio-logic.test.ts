import '~/native/boot';
import {
  PREVIEW_URL,
  heardFrom,
  staysOnPreview,
} from '~/studio/preview-bridge';
import {
  eventDraft,
  readEvent,
  readService,
  serviceDraft,
} from '~/studio/item-form';
import { dateOf, dateTyped, timeTyped } from '~/studio/when';

const SHOWN = JSON.stringify({ type: 'x' });

test('the preview hears only its own page', () => {
  expect(heardFrom('https://example.com/studio-preview', SHOWN)).toBeNull();
  expect(heardFrom(PREVIEW_URL, 'not json')).toBeNull();
  expect(heardFrom(PREVIEW_URL, SHOWN)).toBeNull();
  expect(staysOnPreview('https://example.com/')).toBe(false);
  expect(staysOnPreview(PREVIEW_URL)).toBe(true);
});

test('a date is typed as numbers and must be a day there is', () => {
  expect(dateTyped('14022027')).toBe('14/02/2027');
  expect(dateOf('14/02/2027')).toBe('2027-02-14');
  expect(dateOf('30/02/2027')).toBeNull();
  expect(dateOf('14/02/20')).toBeNull();
  expect(timeTyped('1830')).toBe('18:30');
});

test('half a time is refused, never dropped', () => {
  const draft = { ...eventDraft(), date: '14/02/2027', title: 'Open mic' };
  expect(readEvent({ ...draft, time: '18' })).toEqual({
    ok: false,
    missing: 'Finish the time, or leave it empty.',
  });
  expect(readEvent({ ...draft, time: '18:30' })).toEqual({
    ok: true,
    item: { date: '2027-02-14', time: '18:30', title: 'Open mic' },
  });
});

test('a service needs a name and a price', () => {
  expect(readService(serviceDraft()).ok).toBe(false);
  expect(readService({ ...serviceDraft(), name: 'Trial', price: '0' }).ok).toBe(
    false,
  );
});
