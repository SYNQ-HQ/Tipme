import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { StyleSheet, type ViewStyle } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { open, ROUTES, wordsOn } from './open';

/** Earnings on the iPhone (the board, batch 24): one stretch of time at a time, and the picture to share. */

const mockTaken = jest.fn<Promise<string>, []>();
jest.mock('react-native-view-shot', () => ({
  captureRef: () => mockTaken(),
}));
const EARNINGS = '/dashboard/earnings';
const WEEK = '/dashboard/reports/2026-W52';
const MONTH = '/dashboard/reports/month/2026-11';
const server = stubServer();
afterEach(async () => {
  writeAmountsHidden(false);
  await act(async () => say(''));
});
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const said = (what: string | RegExp) =>
  waitFor(
    () =>
      typeof what === 'string'
        ? expect(words()).toContain(what)
        : expect(words()).toMatch(what),
    { timeout: 3000 },
  );
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const pick = async (name: string) =>
  fireEvent.press(await screen.findByRole('radio', { name }));
const free = async (path: string) => {
  startOver();
  await apiFetch('/v1/me/profile', { method: 'PATCH', body: { plan: 'free' } });
  await renderRouter(ROUTES, { initialUrl: path });
};

test('it opens on this week, and steps back to a week with its days', async () => {
  await open(EARNINGS);
  await said('This week');
  expect(await screen.findByRole('button', { name: 'Later' })).toBeDisabled();
  await press('Earlier');
  await said('Week of 21 Dec');
  await said('₦25,850');
  await said('₦200 more than the week before');
  await said('Best day Friday');
  expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled();
  // A day pressed shows its own amount, and pressed again gives the week back.
  const friday = await screen.findByRole('button', { name: /^Friday, ₦/ });
  await fireEvent.press(friday);
  await said('Kept on Friday');
  expect(words()).not.toContain('₦25,850');
  await fireEvent.press(screen.getByRole('button', { name: /^Friday, ₦/ }));
  await said('₦25,850');
  // Its picture is a row away.
  await fireEvent.press(
    screen.getByRole('link', { name: 'Share your week 21 Dec to 27 Dec' }),
  );
  await waitFor(() => expect(screen).toHavePathname(WEEK));
});

test('one control: a month by its weeks, a year by its months', async () => {
  await open(EARNINGS);
  await pick('Month');
  await said('December');
  await said(/Best week 2[18] to/);
  await screen.findByRole('button', { name: /^21 to 27 December, ₦25,850$/ });
  await pick('Year');
  await said('2026');
  // Twelve are too narrow to press: they are one picture, said in words.
  const chart = await screen.findByRole('image', { name: /December ₦/ });
  expect(chart).toHaveAccessibleName(/^What you kept in 2026: January ₦0, /);
  await said('Since 2026');
});

test('what people gave, the fee and where tips came from say how long they are counted over', async () => {
  await open(EARNINGS);
  await said('Last 12 weeks');
  await said('People gave ₦76,000');
  expect(words()).toMatch(/TipMe’s fee, 5% ₦3,600/);
  expect(words()).toMatch(/Saved with Pro ₦200/);
  expect(words()).toContain('Where tips came from');
  expect(screen.getByLabelText('Your page, 87%')).toBeTruthy();
  await pick('Month');
  await said('Last 12 months');
});

test('hidden amounts leave neither a figure nor the height of a bar', async () => {
  writeAmountsHidden(true);
  await open(EARNINGS);
  await press('Earlier');
  await said('Week of 21 Dec');
  await screen.findByRole('button', { name: 'Friday, amount hidden' });
  const heights = screen
    .getAllByTestId('bar')
    .map((bar) => StyleSheet.flatten(bar.props.style as ViewStyle)?.height);
  expect(new Set(heights).size).toBe(1);
  await said('Last 12 weeks');
  expect(words()).not.toMatch(/₦\s?\d/);
});

test('a Free account has its totals, not Pro’s chart, and sees what Pro would have kept', async () => {
  await free(EARNINGS);
  await said('This week');
  expect(screen.queryByRole('button', { name: 'Earlier' })).toBeNull();
  await pick('Month');
  await said('December');
  await said(/more than the same days last month/);
  expect(screen.queryAllByTestId('bar')).toHaveLength(0);
  await said('All time');
  await said(/On Pro you’d have kept ₦[\d,]+ more/);
  await fireEvent.press(screen.getByRole('link', { name: /On Pro you’d/ }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro'));
});

test('with no tips there is one thing to do', async () => {
  const read = await apiFetch<object>('/v1/me/earnings');
  const data = read.ok ? read.data : {};
  server.answers['GET /v1/me/earnings'] = () =>
    json({ data: { ...data, allTime: { netMinor: '0', tips: 0 } } });
  await open(EARNINGS);
  await said('Nothing to add up yet');
  expect(screen.getByRole('button', { name: 'Share link' })).toBeTruthy();
  expect(barButton('Download')).toBeNull();
});

test('a stretch that can’t be read says so, and the rest stays', async () => {
  const path = 'GET /v1/me/earnings/period?period=month';
  server.answers[path] = () => refused('INTERNAL_ERROR');
  await open(EARNINGS);
  await pick('Month');
  await said('We couldn’t load this month.');
  await said('Last 12 months');
  delete server.answers[path];
  await press('Try again');
  await said(/December ₦/);
});

test('the file of every tip is one press away', async () => {
  await open(EARNINGS);
  await said('Last 12 weeks');
  server.answers['GET /v1/me/exports/tips.csv'] = () =>
    refused('INTERNAL_ERROR');
  await act(async () => barButton('Download')?.press());
  await said('We couldn’t prepare the file. Please try again.');
});

test('a week: the picture to share first, then what only its owner sees', async () => {
  await open(WEEK);
  await said('8 thank-yous');
  expect(words()).toContain('in one week');
  expect(words()).toMatch(/usetipme\.xyz\/@adaeze/);
  await said('21 Dec to 27 Dec ₦25,850');
  expect(words()).toContain('Bola T tips you most often');
  expect(words()).toContain('Only you can see this');
  const picture = screen.getByTestId('thank-you-picture', {
    includeHiddenElements: true,
  });
  expect(picture).toHaveTextContent(
    /^8 thank-yousin one week[\w.:]+\/@adaeze( · test mode)?$/,
  );
  mockTaken.mockRejectedValue(new Error('no picture'));
  await press('Share');
  await said('We couldn’t make the picture. Please try again.');
});

test('a month is Pro’s, and a Free account is shown the way there', async () => {
  await open(MONTH);
  await said('2 thank-yous');
  expect(words()).toContain('in November');
  await said('November 2026 ₦6,650');
  await said('Best week 16 to 22 Nov, 1 tip');
  await screen.unmount();
  await free(MONTH);
  await said('Your month comes with Pro');
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
});

test('a week or month that isn’t there says so, and leads back', async () => {
  await open('/dashboard/reports/2099-W01');
  await said('That week isn’t here');
  await fireEvent.press(screen.getByRole('link', { name: 'See earnings' }));
  await waitFor(() => expect(screen).toHavePathname(EARNINGS));
  await screen.unmount();
  await open('/dashboard/reports/soon');
  await said('That week isn’t here');
  await screen.unmount();
  await open('/dashboard/reports/month/2099-01');
  await said('That month isn’t here');
});

test('a quiet week has nothing to share but the link', async () => {
  const quiet = {
    week: '2026-W52',
    totalNetMinor: '0',
    tipCount: 0,
    changePct: null,
    notesCount: 0,
    bestDay: null,
    topSupporterLabel: null,
    moments: [],
  };
  server.answers['GET /v1/me/reports/2026-W52'] = () => json({ data: quiet });
  await open(WEEK);
  await said('No tips that week');
  expect(screen.getByRole('button', { name: 'Share link' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
});

test('hidden amounts stay hidden on a week and a month', async () => {
  writeAmountsHidden(true);
  await open(WEEK);
  await screen.findByRole('button', { name: 'Friday, amount hidden' });
  expect(words()).not.toMatch(/₦\s?\d/);
  await screen.unmount();
  await open(MONTH);
  await said('November 2026');
  expect(words()).not.toMatch(/₦\s?\d/);
});
