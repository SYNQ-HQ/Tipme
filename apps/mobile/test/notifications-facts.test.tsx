import '~/native/boot';
import { withoutSelling } from '~/shell/notice-words';
import { BUSINESS_PRO_NOTICES } from '@tipme/contracts';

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
