import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { screen } from 'expo-router/testing-library';
import type { MyReferrals } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';
import { press } from './signed-out';
import { goBack, pages } from './steps';

// Referrals on an iPhone (the board, batch 22): the link first, how far people got, and who they are.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(() => say(''));
const mine = async (change: Partial<MyReferrals>) => {
  const read = await apiFetch<MyReferrals>('/v1/referrals/me');
  if (!read.ok) throw new Error('there are no referrals');
  server.answers['GET /v1/referrals/me'] = () =>
    json({ data: { ...read.data, ...change } });
};
const referrals = () => open('/dashboard/referrals');

test('the link, how far people got, and each at the furthest stage', async () => {
  await referrals();
  await screen.findByRole('button', { name: 'Copy usetipme.xyz/r/ADAEZE' });
  await screen.findByRole('button', { name: 'Share invite link' });
  const words = wordsOn(screen);
  for (const stage of ['Signed up', 'Page live', 'First tip', 'Qualified'])
    expect(words).toContain(stage);
  // Words as large as the iPhone's here: each count says what it is under its name.
  if (Platform.OS === 'ios')
    expect(words).toContain('Their page or business went live');
  else {
    expect(words).toContain('Qualified: they reached the tipping milestone.');
    screen.getByLabelText(
      /^Page live: \d+\. Their page or business went live$/,
    );
  }
  expect(words).toContain('@chefngozi');
  await pullChoice('Page live, 1')!.press();
  expect(wordsOn(screen)).toContain('Mainland Barbers');
  expect(wordsOn(screen)).not.toContain('@chefngozi');
});
test('its code is a page in, to share as a picture', async () => {
  await referrals();
  await press('QR code');
  await screen.findByLabelText('QR code for your invite link');
  expect(pages()).toEqual(['referrals', 'code']);
  expect(wordsOn(screen)).toContain('Join TipMe');
  await screen.findByRole('button', { name: 'Share' });
  await goBack();
  await waitFor(() => expect(pages()).toEqual(['referrals']));
});
test('nobody yet: the link is there to share, and no row of noughts', async () => {
  await mine({
    counts: { signedUp: 0, pageLive: 0, firstTip: 0, qualified: 0 },
    people: [],
  });
  await referrals();
  await screen.findByText('Nobody yet');
  await screen.findByRole('button', { name: 'Share invite link' });
  expect(wordsOn(screen)).not.toContain('Qualified');
});
test('a link that is switched off has nothing to copy, share or scan', async () => {
  await mine({ codeActive: false });
  await referrals();
  await screen.findByText('Your link is switched off');
  for (const name of [/^Copy/, 'Share invite link', 'QR code'])
    expect(screen.queryByRole('button', { name })).toBeNull();
});
test('with referrals off, it says so and shows no link', async () => {
  server.answers['GET /v1/referrals/me'] = () => refused('NOT_FOUND', 404);
  await referrals();
  await screen.findByText('Referral links aren’t on yet');
});
test('unread, it can be tried again', async () => {
  server.answers['GET /v1/referrals/me'] = () => refused('INTERNAL_ERROR');
  await referrals();
  server.answers = {};
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Try again' }),
  );
  await screen.findByRole('button', { name: 'Share invite link' });
});
