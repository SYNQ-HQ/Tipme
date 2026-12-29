import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { NotificationView } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

/** Notifications on the iPhone (the board, batch 24). */
const LIST = '/dashboard/notifications';
const server = stubServer();
afterEach(() => writeAmountsHidden(false));
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const said = (what: string) =>
  waitFor(() => expect(words()).toContain(what), { timeout: 3000 });
const one = (over: Partial<NotificationView>): NotificationView => ({
  id: crypto.randomUUID(),
  kind: 'tip',
  tipId: null,
  momentId: null,
  reportId: null,
  invitationId: null,
  givingOrganisationId: null,
  businessId: null,
  title: 'You got a tip',
  body: '₦4,850 from Femi',
  read: true,
  createdAt: new Date().toISOString(),
  ...over,
});

test('today first, then what came earlier; a tip says who and how much', async () => {
  server.answers['GET /v1/me/notifications'] = () =>
    json({
      data: [
        one({}),
        one({
          body: '₦1,900 from Anonymous',
          createdAt: '2026-11-05T13:05:00Z',
        }),
      ],
    });
  await open(LIST);
  await said('Today F Femi tipped you Just now ₦4,850');
  expect(words()).toContain('Earlier Anonymous tipped you 5 Nov, 14:05 ₦1,900');
});

test('opened, they count as read, and the new ones stay marked while it is open', async () => {
  await open(LIST);
  await said('Femi tipped you');
  expect(
    screen.getByRole('link', { name: /^New Femi tipped you/ }),
  ).toBeTruthy();
  await waitFor(() =>
    expect(server.sent.map(({ url }) => url)).toContain(
      '/v1/me/notifications/read',
    ),
  );
  await fireEvent.press(
    screen.getByRole('link', { name: /^New Femi tipped you/ }),
  );
  await waitFor(() =>
    expect(screen).toHavePathname(
      '/dashboard/tips/01a2afd1-d1de-768a-87ff-19a4aa5b3123',
    ),
  );
});

test('hidden amounts stay hidden here too', async () => {
  writeAmountsHidden(true);
  await open(LIST);
  await said('Femi tipped you');
  expect(words()).not.toMatch(/₦\s?\d/);
});

test('nothing yet says what will be', async () => {
  server.answers['GET /v1/me/notifications'] = () => json({ data: [] });
  server.answers['GET /v1/me/notifications?unreadOnly=1'] = () =>
    json({ data: [] });
  await open(LIST);
  await said('Nothing yet Tips, withdrawals and milestones show here.');
});

test('a list that didn’t load offers another try', async () => {
  server.answers['GET /v1/me/notifications'] = () => refused('INTERNAL_ERROR');
  await open(LIST);
  await said('That didn’t load');
  delete server.answers['GET /v1/me/notifications'];
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await said('Femi tipped you');
});
