import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import { flip, open, wordsOn } from './open';

// Notifications on an iPhone (the board, batch 22): one page of switches, each saved as it is moved.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(() => say(''));

const PREFS = '/v1/me/notification-preferences';
const page = async (part = 'notifications') => {
  await open(`/dashboard/settings/${part}`);
  await screen.findByTestId('notifications');
};
const a = (name: string) => screen.findByRole('switch', { name });

test('the emails, by what they are, and what is always sent', async () => {
  await page();
  for (const name of [
    'Each tip',
    'Weekly report',
    'Milestones and rewards',
    'Referrals, once a day',
    'Getting started',
    'Greetings and updates',
    'News from TipMe',
  ])
    await a(name);
  expect(wordsOn(screen)).toContain(
    'Codes, security, bank changes and withdrawals are always sent.',
  );
});
test('one moved is saved with the rest as they were', async () => {
  await page();
  const tip = await a('Each tip');
  const was = Boolean(tip.props.accessibilityState?.checked ?? tip.props.value);
  await flip(tip);
  await waitFor(() =>
    expect(server.sent.filter((one) => one.url === PREFS)).toHaveLength(1),
  );
  expect(server.sent.at(-1)!.body).toMatchObject({ tipEmails: !was });
  expect(Object.keys(server.sent.at(-1)!.body as object).length).toBeGreaterThan(5);
});
test('one that wasn’t saved goes back, with words', async () => {
  server.answers[`PUT ${PREFS}`] = () => refused('INTERNAL_ERROR');
  await page();
  await flip(await a('Each tip'));
  await screen.findByText('We couldn’t save that. Please try again.');
  expect(await a('Each tip')).toBeChecked();
});
test('unread, it says so and tries again', async () => {
  server.answers[`GET ${PREFS}`] = () => refused('INTERNAL_ERROR');
  await page();
  await screen.findByRole('button', { name: 'Try again' });
});
test('what this phone does when a tip arrives is kept on this phone', async () => {
  await page();
  await flip(await a('Show it on Home and vibrate'));
  expect(momentsOnNow()).toBe(false);
  expect(server.sent).toEqual([]);
});
test('the website’s own two are named as the website’s', async () => {
  await page();
  await flip(await a('Hide the name, note and amount'));
  await waitFor(() =>
    expect(server.sent.at(-1)?.body).toMatchObject({
      hideTipDetailsInPopups: true,
    }),
  );
  await a('Play a sound');
  expect(wordsOn(screen)).toContain('On the website');
});
test('the website’s other names for it lead here', async () => {
  await page('emails');
  expect(screen).toHavePathname('/dashboard/settings/notifications');
});
test('a login with no page has its own few, and nothing about tips', async () => {
  server.answers['GET /v1/me/profile'] = () =>
    refused('PROFILE_NOT_FOUND', 404);
  server.answers['GET /v1/me/account'] = () =>
    json({
      data: {
        userId: '01a2afd1-0000-7000-8000-000000000002',
        email: 'chika@example.com',
        emailVerified: true,
        hasProfile: false,
        handle: null,
      },
    });
  await page();
  await a('Greetings and updates');
  await a('Referrals, once a day');
  expect(screen.queryByRole('switch', { name: 'Each tip' })).toBeNull();
  expect(wordsOn(screen)).not.toContain('When a tip arrives');
});
