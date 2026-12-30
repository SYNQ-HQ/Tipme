import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { API, AT, changed } from './business-help';
import { refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { open, ROUTES, wordsOn } from './open';
import { at, button, link, press, type, words } from './seen';

// A business's share of tips to its bank, and that bank, on the iPhone (the board, batch 24): Withdraw's own
// steps, with the business's figures.
const server = stubServer();
const PIN = '4829';
const AMOUNT = 'Amount to withdraw, in naira';
const SHEET = `${AT}/withdraw`;
const SEND = `POST ${API}/withdrawals`;
const withdrawals = () =>
  server.sent.filter((one) => one.url === `${API}/withdrawals`);
afterEach(() => {
  writeAmountsHidden(false);
  // It would outlive its test.
  say('');
});

async function openWithPin(path = SHEET) {
  startOver();
  const set = await apiFetch('/v1/me/withdrawal-pin', {
    method: 'PUT',
    body: { emailCode: '123456', pin: PIN },
  });
  expect(set.ok).toBe(true);
  server.sent = [];
  await renderRouter(ROUTES, { initialUrl: path });
}
const field = () =>
  screen.findByLabelText(AMOUNT, undefined, { timeout: 4000 });
const quoted = (more: Record<string, unknown>) =>
  changed<Record<string, unknown>>(
    server,
    `${API}/withdrawal-quote`,
    (was) => ({
      ...was,
      ...more,
    }),
  );

describe('its share of tips', () => {
  test('goes to its bank with the PIN’s last digit, and its Home shows what is left', async () => {
    await openWithPin();
    expect(await field()).toHaveProp('value', '₦38,650');
    await words(/₦38,650\s+ready/);
    await button(/^To\s*Pretend bank ••4417/);
    await words(/You’ll receive\s+After the ₦50 transfer fee\s+₦38,600/);
    await type(AMOUNT, '₦20000');
    await press('Continue');
    await words(/₦19,950\s+to Pretend bank ••4417\s+MAMA PUT LEKKI/);
    await type('Withdrawal PIN', PIN);
    await words(/₦19,950\s+is on its way/);
    await words(/From the balance\s+₦20,000/);
    await words(/Transfer fee\s+₦50/);
    expect(withdrawals()).toHaveLength(1);
    expect(withdrawals()[0]!.body).toMatchObject({
      amountMinor: '2000000',
      pin: PIN,
    });
    expect(barButton('Close')).toBeNull();
    await barButton('Done')!.press();
    await at(AT);
    await words('₦18,650');
  });
  test('a wrong PIN is said under it, and nothing leaves', async () => {
    await openWithPin();
    await field();
    await press('Continue');
    server.answers[SEND] = () => refused('WITHDRAWAL_PIN_WRONG', 400);
    await type('Withdrawal PIN', '1111');
    await words(/That PIN isn’t right|wrong/i);
    expect(wordsOn(screen)).not.toMatch(/on its way/);
  });
  test('no answer: the same withdrawal is tried again, never a second one', async () => {
    await openWithPin();
    const keys: string[] = [];
    const plain = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.endsWith(`${API}/withdrawals`)) {
        keys.push(new Headers(init.headers).get('idempotency-key') ?? '');
        throw new TypeError('lost');
      }
      return plain(url, init);
    }) as typeof fetch;
    try {
      await field();
      await type(AMOUNT, '₦20000');
      await press('Continue');
      for (const tries of [1, 2]) {
        await type('Withdrawal PIN', PIN);
        await waitFor(() => expect(keys).toHaveLength(tries));
        await words(/We couldn’t confirm your withdrawal/);
        expect(await screen.findByLabelText('Withdrawal PIN')).toHaveProp(
          'value',
          '',
        );
      }
      expect(keys[0]).not.toBe('');
      expect(keys[1]).toBe(keys[0]);
    } finally {
      globalThis.fetch = plain;
    }
  });
  test('more than there is can’t go on', async () => {
    await openWithPin();
    await type(AMOUNT, '₦99000');
    await words('That’s more than you have ready.');
    expect(await button('Continue')).toBeDisabled();
  });
  test('over its limit for a day, it says how much can go now', async () => {
    await openWithPin('/dashboard/business');
    await quoted({
      withdrawableMinor: '3000000',
      dailyLimit: { limitMinor: '3000000', leftMinor: '3000000' },
    });
    await press('Withdraw');
    await words(/can withdraw up to\s+₦30,000\s+a day/);
    await type(AMOUNT, '₦35000');
    await words(
      'That’s over today’s limit. You can withdraw up to ₦30,000 now.',
    );
  });
  test('no PIN yet: it is set first', async () => {
    await open(SHEET);
    await screen.findByText('Set a withdrawal PIN', undefined, {
      timeout: 4000,
    });
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
  test('hidden amounts stay hidden', async () => {
    writeAmountsHidden(true);
    await openWithPin();
    await field();
    expect(wordsOn(screen)).not.toMatch(/38,6/);
    await fireEvent.press(await screen.findByRole('radio', { name: 'All' }));
    expect(wordsOn(screen)).not.toMatch(/38,6/);
    expect((await field()).props.value).toBe('₦••••');
  });
  test('it didn’t load', async () => {
    server.answers[`GET ${API}/balance`] = () => refused('INTERNAL_ERROR');
    await open(SHEET);
    await button('Try again');
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
});

describe('its bank', () => {
  const choose = async (name: string) => {
    const [search] = screen.container.queryAll(
      (one) => one.type === 'RNSSearchBar',
    );
    await fireEvent(search!, 'changeText', {
      nativeEvent: { text: name.slice(0, 3) },
    });
    await press(name);
  };
  test('Details shows it, and changing it takes a code; then withdrawals wait', async () => {
    await open(`${AT}/details/bank`);
    await words(
      /Bank\s+Pretend bank\s+Account\s+••4417\s+Name\s+MAMA PUT LEKKI/,
    );
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await press('Continue');
    await type('6-digit code', '222222');
    await words(/Account\s+••6789/);
    expect(
      server.sent.find((one) => one.url === `${API}/payout-destination`)?.body,
    ).toMatchObject({ bankCode: '50211', emailCode: '222222' });
    await words(/Withdrawals open/);
    await words(/We wait 24 hours after a bank change/);
  });
  test('a name the bank doesn’t give stops there, in words', async () => {
    server.answers[`POST ${API}/payout-destination/resolve`] = () =>
      new Response('{"data":{"resolved":false}}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    await open(`${AT}/details/bank`);
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await words(/The bank didn’t give a name for this account/);
    expect(await button('Continue')).toBeDisabled();
    expect(screen.queryByLabelText('Name on the account')).toBeNull();
  });
  test('just changed, the sheet says from when, and whom to tell if it wasn’t them', async () => {
    server.answers[`GET ${API}/withdrawal-quote`] = () =>
      new Response(
        JSON.stringify({
          data: {
            state: 'destination_pending',
            reason: 'new_bank',
            until: new Date(Date.now() + 20 * 3600_000).toISOString(),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    await openWithPin();
    await words(/Withdrawals open/);
    await link('This wasn’t me');
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
  test('none yet: choosing one is the one thing to do', async () => {
    server.answers[`GET ${API}/withdrawal-quote`] = () =>
      new Response('{"data":{"state":"no_destination"}}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    await openWithPin();
    await words('Where should its share go?');
    await press('Choose bank');
    await words('Choose bank');
    await button('Kuda');
  });
  test('its payout account is set up before its bank', async () => {
    await changed<Record<string, unknown>>(server, `${API}/balance`, (was) => ({
      ...was,
      payoutAccount: 'needed',
    }));
    server.answers[`POST ${API}/payout-account`] = () =>
      refused('PROVIDER_UNAVAILABLE', 503);
    await openWithPin();
    await words('Set up its payout account');
    await press('Continue');
    await words(/couldn’t reach our payment partner/);
  });
  test('the amount leads to it, and back', async () => {
    await openWithPin();
    await field();
    await press(/^To/);
    await button('Change bank account');
    await waitFor(() => expect(screen).toHavePathname(SHEET));
    await words(/MAMA PUT LEKKI/);
  });
});

test('Home opens Withdraw over itself, and its cross goes back there', async () => {
  await openWithPin(AT);
  await press('Withdraw');
  await at(SHEET);
  await field();
  await barButton('Close')!.press();
  await at(AT);
});
