import '~/native/boot';
import { Platform } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { withoutSelling } from '~/shell/notice-words';
import { BUSINESS_PRO_NOTICES } from '@tipme/contracts';
import { notActedOut } from './made-up';
import { open } from './open';

// The iPhone's own look has its own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

test('a notice about a plan the app doesn’t sell asks for no payment', () => {
  const { ending, renewalFailed } = BUSINESS_PRO_NOTICES;
  const shop = 'Mama’s Kitchen';
  expect(
    withoutSelling('business_pro_ending', ending(shop, '3 Jan').body),
  ).toBe('Business Pro for Mama’s Kitchen ends on 3 Jan.');
  expect(
    withoutSelling(
      'business_pro_renewal_failed',
      renewalFailed(shop, '3 Jan').body,
    ),
  ).toBe('The payment for Mama’s Kitchen didn’t go through on the saved card.');
  // What a supporter wrote is never touched.
  expect(withoutSelling('tip', 'Hi. Renew my faith.')).toBe(
    'Hi. Renew my faith.',
  );
});

onAndroid(
  'seen notifications count as read, and stay marked as new while the page is open',
  async () => {
    const screen = await open('/dashboard/notifications');
    await screen.findAllByText(/You got a tip/);
    expect(screen.getAllByLabelText('new').length).toBeGreaterThan(0);
    expect(await apiFetch('/v1/me/notifications?unreadOnly=1')).toMatchObject({
      ok: true,
      data: [],
    });
    expect(notActedOut).toEqual([]);
  },
);
