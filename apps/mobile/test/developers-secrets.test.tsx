import '~/native/boot';
import { Platform } from 'react-native';
import { fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { screen, type RenderRouterResult } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import type { WebhookEndpointView } from '@tipme/contracts';
import {
  answer,
  APP,
  button,
  forgetAnswers,
  HOOK,
  press,
  type,
  watch,
} from './developers-help';
import { open, wordsOn } from './open';

// The iPhone's own pages have their own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

let copy: jest.SpyInstance;
beforeEach(() => {
  localStorage.removeItem('tipme-developer-mode');
  copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
});
afterEach(() => {
  forgetAnswers();
  copy.mockRestore();
  writeAmountsHidden(false);
});

/** The one webhook the server has, a live one. */
const liveHook = (more: Partial<WebhookEndpointView> = {}) =>
  answer('GET', '/webhook-endpoints', ({ query }) => ({
    data:
      query.get('mode') === 'live'
        ? [
            {
              id: HOOK,
              mode: 'live',
              url: 'https://bookings.example.com/live',
              events: ['*'],
              description: null,
              enabled: true,
              disabledReason: null,
              disabledAt: null,
              secretLast4: '0001',
              previousSecretUntil: null,
              createdAt: '2026-12-01T09:00:00.000Z',
              ...more,
            } satisfies WebhookEndpointView,
          ]
        : [],
  }));
const shown = async () =>
  String((await screen.findByTestId('dev-once-value')).props.children);
/** Everything the app writes down from here on, and the address it is at. */
const watchKept = () => {
  const writes = [localStorage, sessionStorage].map((all) =>
    jest.spyOn(all, 'setItem'),
  );
  return () => {
    const at = screen as RenderRouterResult;
    const all = JSON.stringify([
      writes.map((one) => one.mock.calls),
      at.getSearchParams(),
      at.getPathname(),
    ]);
    writes.forEach((one) => one.mockRestore());
    return all;
  };
};

onAndroid(
  'a new key is shown once: held until it is copied, then gone from the screen and kept nowhere',
  async () => {
    const logged = (['log', 'info', 'warn', 'error'] as const).map((how) =>
      jest.spyOn(console, how),
    );
    const kept = watchKept();
    await open('/dashboard/developers/keys?make=test');
    await type('Name', 'Till');
    await press('Make the key');
    const value = await shown();
    expect(value).toContain('not_a_real_key');
    expect(wordsOn(screen)).toContain('You won’t see it again.');
    // No way out but its own button, which asks while nothing has been copied.
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    await press('I’ve saved it');
    await screen.findByText('Close without copying?');
    await press('Keep it open');
    await press('Copy key');
    expect(copy).toHaveBeenCalledWith(value);
    await press('I’ve saved it');
    await waitFor(() => expect(wordsOn(screen)).not.toContain(value));
    expect(screen.queryByTestId('dev-once-value')).toBeNull();
    const written = kept();
    // The mode is kept, so the watch works; the key isn't.
    expect(written).toContain('tipme-developer-mode');
    expect(written).not.toContain(value);
    for (const how of logged) {
      expect(JSON.stringify(how.mock.calls)).not.toContain(value);
      how.mockRestore();
    }
    // The list has only its name and last figures.
    expect(wordsOn(screen)).toContain('Till');
  },
);

onAndroid('a copy the phone refuses doesn’t count as one', async () => {
  copy.mockResolvedValue(false);
  await open('/dashboard/developers/keys?make=test');
  await type('Name', 'Till');
  await press('Make the key');
  await shown();
  await press('Copy key');
  await screen.findByText(/We couldn’t copy it/);
  await press('I’ve saved it');
  await screen.findByText('Close without copying?');
});

onAndroid(
  'a live key is made only with the emailed code, and a wrong one is said where it is typed',
  async () => {
    const sent = watch('POST', '/keys/code');
    const made = answer('POST', '/keys', () => ({
      status: 400,
      error: { code: 'CODE_INVALID' },
    }));
    await open('/dashboard/developers/keys?make=live');
    await press('Make the key');
    // A mistake is found before a code is sent for it.
    await screen.findByText('Give it a name.');
    expect(sent).not.toHaveBeenCalled();
    await type('Name', 'Shop');
    await press('Make the key');
    await screen.findByLabelText('The 6-digit code');
    expect(made).not.toHaveBeenCalled();
    await press('Make the key');
    await screen.findByText('Enter the 6-digit code we emailed you.');
    expect(made).not.toHaveBeenCalled();
    await type('The 6-digit code', '000000');
    await press('Make the key');
    await screen.findByText(/That code isn’t right/);
    expect(made.mock.lastCall[0].body.emailCode).toBe('000000');
    expect(screen.queryByTestId('dev-once-value')).toBeNull();
  },
);

onAndroid(
  'a live webhook takes the emailed code before its address is added',
  async () => {
    const sent = watch('POST', '/keys/code');
    const added = answer('POST', '/webhook-endpoints', () => ({
      status: 400,
      error: { code: 'CODE_INVALID' },
    }));
    await open('/dashboard/developers/webhooks?add=live');
    await type('Address', 'https://bookings.example.com/live');
    await press('Add it');
    await screen.findByLabelText('The 6-digit code');
    expect(sent).toHaveBeenCalledTimes(1);
    expect(added).not.toHaveBeenCalled();
    await type('The 6-digit code', '000000');
    await press('Add it');
    await screen.findByText(/That code isn’t right/);
    expect(added.mock.lastCall[0].body).toMatchObject({
      mode: 'live',
      url: 'https://bookings.example.com/live',
      emailCode: '000000',
    });
  },
);

onAndroid('a live webhook’s new secret takes the emailed code', async () => {
  liveHook();
  const sent = watch('POST', '/keys/code');
  const rolled = watch('POST', `/webhook-endpoints/${HOOK}/roll-secret`);
  await open(`/dashboard/developers/webhooks?id=${HOOK}`);
  await press(/^Signing secret/);
  await press('Make a new one');
  await screen.findByLabelText('The 6-digit code');
  expect(sent).toHaveBeenCalledTimes(1);
  expect(rolled).not.toHaveBeenCalled();
  await type('The 6-digit code', '123456');
  await press('Make a new one');
  await shown();
  expect(rolled.mock.lastCall[0].body).toEqual({ emailCode: '123456' });
});

onAndroid(
  'a webhook TipMe turned off after a recovery says so, and to check it first',
  async () => {
    liveHook({ enabled: false, disabledReason: 'recovered' });
    await open(`/dashboard/developers/webhooks?id=${HOOK}`);
    await screen.findByText(
      'TipMe turned this off when your account was recovered.',
    );
  },
);

onAndroid('a key is turned off only after it is asked about', async () => {
  const off = watch('DELETE', '/keys/key_demo00000000000000000001');
  await open('/dashboard/developers/keys');
  await press(/Bookings site/);
  await press('Turn it off');
  await screen.findByText(/You can’t turn it back on/);
  expect(off).not.toHaveBeenCalled();
  await press('Turn it off');
  await waitFor(() => expect(off).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(wordsOn(screen)).toContain('2 keys turned off'));
});

onAndroid(
  'a server app’s secrets come one after the other, each held until it is copied',
  async () => {
    await open('/dashboard/developers/apps/new');
    await type('Name', 'Market Days');
    await type('Website', 'https://market.example.com');
    await type('Privacy policy', 'https://market.example.com/privacy');
    await type(
      'Where people go after connecting',
      'https://market.example.com/ok',
    );
    await press('Payments and webhooks');
    await type('Test webhook, if you like', 'https://market.example.com/hook');
    await press('Make it');
    await type('The 6-digit code', '123456');
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Make it' }).at(-1)!,
    );
    await screen.findByText('Copy your client secret');
    const first = await shown();
    await press('Copy secret');
    await press('I’ve saved it');
    await screen.findByText('Copy your test signing secret');
    expect(await shown()).not.toBe(first);
    expect(wordsOn(screen)).not.toContain(first);
    await press('I’ve saved it');
    await screen.findByText('Close without copying?');
    await press('Close anyway');
    // Its own page, at its credentials, takes the form's place.
    await screen.findByText('Client id');
    expect(wordsOn(screen)).toContain('Market Days');
  },
);

const AMOUNT = 'Amount to withdraw, in naira';
async function toWithdraw() {
  await open(`/dashboard/developers/apps/${APP}?tab=earnings`);
  await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: '4829' },
  });
  await press('Withdraw');
  await type(AMOUNT, '2000');
  await type('Withdrawal PIN', '4829');
}
const send = () =>
  fireEvent.press(screen.getAllByRole('button', { name: /^Withdraw/ }).at(-1)!);

onAndroid(
  'two presses send the app’s money once, and the sheet stays until the answer is back',
  async () => {
    let back = (_: { data: unknown }) => undefined as void;
    const asked = answer(
      'POST',
      `/apps/${APP}/earnings/withdrawals`,
      () => new Promise((done) => (back = done)),
    );
    await toWithdraw();
    await send();
    await fireEvent.press(button('Sending…'));
    await fireEvent.press(button('Close'));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]![0].body).toEqual({
      amountMinor: '200000',
      pin: '4829',
    });
    expect(screen.getByLabelText(AMOUNT)).toBeOnTheScreen();
    back({
      data: {
        payoutId: 'p',
        reference: 'R',
        amountMinor: '200000',
        feeMinor: '5000',
        arrivesMinor: '195000',
        bank: { name: 'Pretend bank', last4: '0000' },
      },
    });
    await screen.findByText('On its way');
    expect(wordsOn(screen)).toContain('₦1,950');
  },
);

onAndroid(
  'no answer is never called sent, and trying again goes with the same key',
  async () => {
    const keys: (string | null)[] = [];
    const demo = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      if (!input.endsWith('/earnings/withdrawals')) return demo(input, init);
      keys.push(new Headers(init?.headers).get('idempotency-key'));
      throw new Error('no signal');
    }) as typeof fetch;
    try {
      await toWithdraw();
      await send();
      await screen.findByText(/We couldn’t confirm your withdrawal/);
      await type('Withdrawal PIN', '4829');
      await send();
      await waitFor(() => expect(keys).toHaveLength(2));
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
      expect(screen.queryByText('On its way')).toBeNull();
    } finally {
      globalThis.fetch = demo;
    }
  },
);

test('what the app earned is hidden with every other amount', async () => {
  writeAmountsHidden(true);
  await open(`/dashboard/developers/apps/${APP}?tab=earnings`);
  await screen.findByText('Ready to withdraw');
  expect(wordsOn(screen)).toContain('₦••••');
  // Only the fixed prices keep their figures.
  expect(wordsOn(screen)).not.toMatch(/₦\d/);
});
