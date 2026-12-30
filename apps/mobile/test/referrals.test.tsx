import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { Platform } from 'react-native';
import type { MyReferrals } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

const server = stubServer();
// The iPhone's own pages: referrals.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

onAndroid(
  'Referrals shows the link, its code and who came, by the furthest stage',
  async () => {
    const screen = await open('/dashboard/referrals');
    await screen.findByText('usetipme.xyz/r/ADAEZE');
    expect(screen.getByLabelText('QR code for your invite link')).toBeTruthy();
    expect(wordsOn(screen)).toContain('@chefngozi');
    await fireEvent.press(screen.getByRole('radio', { name: 'Page live 1' }));
    expect(wordsOn(screen)).toContain('Mainland Barbers');
    expect(wordsOn(screen)).not.toContain('@chefngozi');
  },
);

onAndroid(
  'a link that is switched off has nothing to copy, share or scan',
  async () => {
    const mine = await apiFetch<MyReferrals>('/v1/referrals/me');
    server.answers = {
      'GET /v1/referrals/me': () =>
        json({ data: { ...(mine.ok ? mine.data : {}), codeActive: false } }),
    };
    const screen = await open('/dashboard/referrals');
    await screen.findByText('Your link is switched off');
    for (const name of ['Copy', 'Share', 'Download QR code'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByLabelText('QR code for your invite link')).toBeNull();
  },
);

onAndroid('with referrals off, it says so and shows no link', async () => {
  server.answers = {
    'GET /v1/referrals/me': () => refused('NOT_FOUND', 404),
  };
  const screen = await open('/dashboard/referrals');
  await screen.findByText('Referral links aren’t on yet');
});
