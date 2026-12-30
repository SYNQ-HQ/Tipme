import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';

import type { MyPro } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { answer } from './steps';
import { Ask } from '~/ui/ask';

// Pro on an iPhone (the board, batch 22): one page, whichever address leads to it, and what is in it a page in.
const server = stubServer();
const asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
beforeEach(() => {
  localStorage.clear();
  asked.mockReset();
});
afterEach(() => {
  say('');
});
const link = (name: string | RegExp) => screen.findByRole('link', { name });

test('on Pro: that it is on, when it renews, and where what they pay for is used', async () => {
  await open('/dashboard/settings/plan');
  await screen.findByText('You’re on Pro');
  expect(wordsOn(screen)).toMatch(/through (the App Store|Google Play)/);
  await link('Design your page');
  await link('QR designs');
  await link('Your own amounts');
  await screen.findByRole('button', {
    name: /^Manage in (the App Store|Google Play)$/,
  });
  await fireEvent.press(await link('Everything in Pro'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro/all'));
  await screen.findByText('Your own tip amounts');
  // Only what is built is listed.
  expect(wordsOn(screen)).not.toContain('Coming');
});
test('designing the page takes this sheet’s place', async () => {
  await open('/dashboard/pro');
  await fireEvent.press(await link('Design your page'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/studio'));
  await barButton('Close')!.press();
  await answer(asked, 'Keep');
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
test('a plan that didn’t load says nothing changed, and offers nothing to buy', async () => {
  server.answers['GET /v1/me/pro'] = () => refused('INTERNAL_ERROR');
  await open('/dashboard/pro');
  await screen.findByText('We couldn’t load your plan');
  expect(screen.queryByRole('button', { name: /Get Pro|Pay/ })).toBeNull();
});
test('a card that renews it can be told to stop, after a question', async () => {
  const mine = await apiFetch<MyPro>('/v1/me/pro');
  if (!mine.ok) throw new Error('there is no plan');
  let on = true;
  server.answers['GET /v1/me/pro'] = () =>
    json({
      data: {
        ...mine.data,
        plan: 'pro',
        source: 'paid',
        store: null,
        next: null,
        current: {
          startsAt: '2026-12-28T09:00:00.000Z',
          endsAt: '2099-01-28T09:00:00.000Z',
          graceEndsAt: '2099-01-30T09:00:00.000Z',
          paidBy: 'card',
        },
        autoRenew: { available: true, on, refused: false },
      },
    });
  await open('/dashboard/settings/plan');
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Turn off auto-renew' }),
  );
  expect(asked.mock.calls[0]![0]).toBe('Turn off auto-renew?');
  expect(asked.mock.calls[0]![1]).toMatch(/won’t be charged.*28 Jan/);
  expect(server.sent).toEqual([]);
  on = false;
  server.answers['POST /v1/me/pro/auto-renew/off'] = () =>
    json({ data: { on: false } });
  await answer(asked, 'Turn it off');
  await waitFor(() => expect(server.sent).toHaveLength(1));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Turn off auto-renew' }),
    ).toBeNull(),
  );
});
