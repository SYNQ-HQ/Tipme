import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { Platform } from 'react-native';
import { flip, open, wordsOn } from './open';

// The phone's web view (the robot check) has no native half here.

const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** Everything asked for, with some answers changed: `METHOD /path` to what the server says instead. */
function watch(says: Record<string, () => Response | Promise<Response>> = {}) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const to = `${init?.method ?? 'GET'} ${input.replace(/^https?:\/\/[^/]+/, '')}`;
    asked.push(to);
    return says[to]?.() ?? answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
const said = (words: string | RegExp) =>
  waitFor(() =>
    typeof words === 'string'
      ? expect(wordsOn(screen)).toContain(words)
      : expect(wordsOn(screen)).toMatch(words),
  );
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const onIPhone = Platform.OS === 'ios';
test.each([
  ['paid', 'Change bank account'],
  ['notifications', 'Each tip'],
  ['security', 'Chrome on Windows'],
  ['plan', onIPhone ? 'Everything in Pro' : 'Side by side'],
  ['device', onIPhone ? 'follows your iPhone' : 'Dashboard colour'],
  ['data', onIPhone ? 'Close account' : 'Close your account'],
  // Ids other screens and emails use: a part, and the sheet they meant.
  ['recovery', 'A second way in, if you lose the first.'],
  ['get-paid', 'Change bank account'],
])('/dashboard/settings/%s opens', async (part, words) => {
  await open(`/dashboard/settings/${part}`);
  await said(words);
});

test('an email choice that isn’t saved goes back, with words', async () => {
  await open('/dashboard/settings/notifications');
  const tip = await screen.findByRole('switch', { name: 'Each tip' });
  watch({
    'PUT /v1/me/notification-preferences': () =>
      reply(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } }),
  });
  await flip(tip);
  await said('We couldn’t save that. Please try again.');
  expect(screen.getByRole('switch', { name: 'Each tip' })).toBeChecked();
});

describe('a page whose tips go to its own payment account', () => {
  const account = (status: string | null, requirementsDue: string[] = []) =>
    reply(200, {
      data: {
        enabled: true,
        environment: 'live',
        status,
        chargesEnabled: false,
        payoutsEnabled: false,
        feeCollector: null,
        requirementsDue,
        lastSyncedAt: null,
        collecting: false,
        paused: false,
        bank: null,
        tipsStartSoon: false,
      },
    });
  test('sees the three steps, and a refusal in words', async () => {
    watch({
      'GET /v1/me/payment-account': () => account(null),
      'POST /v1/me/payment-account/onboarding': () =>
        reply(409, {
          error: { code: 'PROVIDER_OUTCOME_UNKNOWN', message: 'x' },
        }),
    });
    await open('/dashboard/settings/payments');
    await screen.findByLabelText(/Step 1: Set up your payment account\. To do/);
    expect(
      screen.getByLabelText(/Step 3: Confirm who you are\. After step 1/),
    ).toBeTruthy();
    await press('Set up payments');
    await said('TipMe support will check it. Please don’t try again.');
  });
});
