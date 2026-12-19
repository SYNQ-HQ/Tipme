// The payment account card's words, by payment environment. A live copy pays real recipients, so
// its card never calls itself a test; null is before the account (and so its environment) loads.
export type PaymentAccountCopy = {
  heading: string;
  intro: string;
  /**
   * Step 1's line once the account is set up: in test mode, that it is a test (G2 #3: it moved out
   * of step 3, Confirm who you are). Empty for live.
   */
  testLine: string;
  /** Step 3's intro (Confirm who you are): the partner's page, never the test-mode line. */
  confirmIntro: string;
  ready: string;
  setUp: string;
  verifyEmailFirst: string;
};

const SANDBOX: PaymentAccountCopy = {
  heading: 'Test payments',
  intro:
    'Sandbox only: no real money moves. Set up a test payment account so supporters can tip you during testing.',
  testLine: 'Sandbox only: no real money moves.',
  confirmIntro:
    'You’ll finish setting it up on our payment partner’s secure page.',
  ready: 'Ready to receive test tips',
  setUp: 'Set up test payments',
  verifyEmailFirst:
    'Verify your email address first, then set up test payments.',
};

const LIVE_INTRO =
  'This is the account your tips are paid into. You’ll finish setting it up on our payment partner’s secure page.';

const LIVE: PaymentAccountCopy = {
  heading: 'Payments',
  intro: LIVE_INTRO,
  testLine: '',
  confirmIntro: LIVE_INTRO,
  ready: 'Ready to receive tips',
  setUp: 'Set up payments',
  verifyEmailFirst: 'Verify your email address first, then set up payments.',
};

export function paymentAccountCopy(
  environment: 'sandbox' | 'live' | null,
): PaymentAccountCopy {
  if (environment === 'sandbox') return SANDBOX;
  // Live, and the neutral loading state: only the heading is ever shown before the account loads.
  return LIVE;
}
