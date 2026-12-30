import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import type { AppEarningsView, OAuthAppView } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { answer, APP, forgetAnswers, watch } from './developers-help';
import { flip, open, wordsOn } from './open';
import { at, button, follow, link, press, type, words } from './seen';
import { answer as choose, pages } from './steps';

// What other people connect their page to, on the iPhone (the board, batch 26): the apps, one app and what it
// earned, and what is made or changed in a sheet.
const AT = '/dashboard/developers/apps';
const ONE = `${AT}/${APP}`;
const CODE = '6-digit code';
const AMOUNT = 'Amount to withdraw, in naira';
let alert: jest.SpyInstance;
let copy: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
});
afterEach(() => {
  forgetAnswers();
  writeAmountsHidden(false);
  alert.mockRestore();
  copy.mockRestore();
  say('');
});
const tap = async (name: string) => {
  await waitFor(() => expect(barButton(name)?.off).toBe(false), {
    timeout: 4000,
  });
  await barButton(name)!.press();
};
const pick = async (name: RegExp | string) =>
  fireEvent.press(await screen.findByRole('radio', { name }));
const shown = async () =>
  String((await screen.findByTestId('dev-once-value')).props.children);
const read = async <T,>(path = '') =>
  (
    (await (
      await fetch(`https://api.test/v1/me/developer/apps/${APP}${path}`)
    ).json()) as { data: T }
  ).data;
/** The app, with something else about it. */
async function appIs(more: Partial<OAuthAppView>) {
  const app = { ...(await read<OAuthAppView>()), ...more };
  answer('GET', `/apps/${APP}`, () => ({ data: app }));
  return app;
}
async function earned(more: Partial<AppEarningsView>) {
  const view = { ...(await read<AppEarningsView>('/earnings')), ...more };
  answer('GET', `/apps/${APP}/earnings`, () => ({ data: view }));
}
const listIs = (more: Record<string, unknown>) =>
  answer('GET', '/apps', () => ({
    data: { apps: [], deleted: [], plan: 'free', limit: 1, ...more },
  }));

describe('the apps', () => {
  test('each with who is connected, or that it isn’t reviewed', async () => {
    await open(AT);
    await link(/Bridal Bookings\s*42 people connected/);
    await link(/Owambe Stories\s*Not reviewed yet/);
    await tap('New app');
    await at('/dashboard/dev/app');
  });
  test('none yet: what one is for, and how to make one', async () => {
    listIs({});
    await open(AT);
    await words('No apps yet');
    await words(
      'An app lets other people connect their TipMe to what you build.',
    );
    await press('New app');
    await at('/dashboard/dev/app');
  });
  test('no room for another: said, with nothing to make one with', async () => {
    const app = await read<OAuthAppView>();
    listIs({ apps: [app] });
    await open(AT);
    await words('You’re using your 1 app on Free.');
    expect(barButton('New app')).toBeNull();
    await link('See Pro');
  });
  test('no room on Pro: nothing else is sold here', async () => {
    const app = await read<OAuthAppView>();
    listIs({ apps: [app], plan: 'pro' });
    await open(AT);
    await words('You’re using your 1 app on Pro.');
    expect(wordsOn(screen)).not.toMatch(/Business Pro/);
    await link('Get help');
  });
  test('a deleted one with money still in it leads to its money', async () => {
    const app = await read<OAuthAppView>();
    listIs({
      apps: [],
      deleted: [{ ...app, deletedAt: '2026-12-20T09:00:00.000Z' }],
    });
    await open(AT);
    await words('Deleted, with money still in them');
    await follow(/Bridal Bookings/);
    await words('Ready to withdraw');
  });
  test('not open yet', async () => {
    answer('GET', '/apps', () => ({
      status: 404,
      error: { code: 'NOT_FOUND' },
    }));
    await open(AT);
    await words('Apps aren’t open yet');
    expect(barButton('New app')).toBeNull();
  });
  test('an older address asks for a new one at once', async () => {
    await open(`${AT}/new`);
    await at('/dashboard/dev/app');
  });
});

describe('a new app', () => {
  const fill = async () => {
    await type('Name', 'Salon till');
    await type('Website', 'https://salon.example.com');
    await type('Privacy', 'https://salon.example.com/privacy');
    await type('Go back to', 'https://salon.example.com/done');
  };
  test('a server’s: the emailed code, each secret in turn, then its page', async () => {
    const sent = watch('POST', '/keys/code');
    const made = watch('POST', '/apps');
    await open(AT);
    await tap('New app');
    await fill();
    await type('Test webhook', 'https://salon.example.com/hook');
    await tap('Make');
    await words('Enter the code to make your app.');
    expect(sent).toHaveBeenCalledTimes(1);
    expect(made).not.toHaveBeenCalled();
    await type(CODE, '123456');
    const first = await shown();
    await words('Copy your client secret');
    await press('Copy secret');
    await tap('Done');
    await words('Copy your test signing secret');
    const second = await shown();
    expect(second).not.toBe(first);
    // The second is held on its own: copying the first doesn't count for it.
    await tap('Done');
    expect(alert).toHaveBeenCalledTimes(1);
    await press('Copy secret');
    await tap('Done');
    await words('Client id and secret');
    expect(pages()).not.toContain('form');
    expect(wordsOn(screen)).toContain('Salon till');
    expect(wordsOn(screen)).not.toContain(first);
    expect(made.mock.lastCall![0].body).toMatchObject({
      name: 'Salon till',
      kind: 'server',
      redirectUris: ['https://salon.example.com/done'],
      emailCode: '123456',
    });
    await act(async () => router.back());
    await at(AT);
  });
  test('a phone’s has no secret and needs no code', async () => {
    const sent = watch('POST', '/keys/code');
    const made = watch('POST', '/apps');
    await open(AT);
    await tap('New app');
    await fill();
    await pick(/^A phone or browser app/);
    await flip(await screen.findByRole('switch', { name: /^Tips/ }));
    await tap('Make');
    await words('Client id and secret');
    expect(sent).not.toHaveBeenCalled();
    expect(made.mock.lastCall![0].body).toMatchObject({
      kind: 'public',
      scopes: ['pages:read', 'tips:read'],
    });
  });
  test('what is wrong is said beside it, and nothing typed is lost', async () => {
    await open('/dashboard/dev/app');
    await type('Name', 'Salon till');
    await pick(/^A phone or browser app/);
    await tap('Make');
    await words(/Website: Use an address that starts with https/);
    await words(/Privacy: Add your privacy policy’s address/);
    await words(/Go back to: Use https/);
    expect(await screen.findByLabelText('Name')).toHaveProp(
      'value',
      'Salon till',
    );
  });
});

describe('one app', () => {
  test('who is connected, the fee, what it earned, and what can be changed', async () => {
    await open(ONE);
    await words('Reviewed. Anyone can connect it');
    await words(/Connected\s+42/);
    await words(/Your fee\s+2\.5%/);
    await words(/Earned\s+₦[\d,.]+/);
    await link(/^Name and addresses/);
    await link(/^What it can ask for\s*2/);
    await link(/^Client id and secret/);
    await button('Change your logo');
  });
  test('its fee stays in sight while amounts are hidden, and what it earned doesn’t', async () => {
    writeAmountsHidden(true);
    await appIs({ fee: { kind: 'fixed', amount: '10000' } });
    await open(ONE);
    await words(/Your fee\s+₦100/);
    await words(/Earned\s+₦••••/);
  });
  test('its name and addresses are changed in a sheet, and show at once', async () => {
    const changed = watch('PATCH', `/apps/${APP}`);
    await open(ONE);
    await follow(/^Name and addresses/);
    await at('/dashboard/dev/app');
    await type('Name', 'Bridal Bookings NG');
    // The kind was chosen once, when it was made.
    expect(screen.queryByText('It runs on a server')).toBeNull();
    await tap('Save');
    await at(ONE);
    await words('Bridal Bookings NG');
    expect(changed.mock.lastCall![0].body).toMatchObject({
      name: 'Bridal Bookings NG',
      fee: { kind: 'percent', bps: 250 },
    });
    expect(changed.mock.lastCall![0].body).not.toHaveProperty('kind');
  });
  test('a new live webhook takes the emailed code, and shows its secret', async () => {
    const changed = watch('PATCH', `/apps/${APP}`);
    await open(ONE);
    await follow(/^Name and addresses/);
    await type('Live webhook', 'https://bookings.example.com/live');
    await tap('Save');
    await words('Enter the code to change a live address.');
    expect(changed).not.toHaveBeenCalled();
    await type(CODE, '123456');
    await shown();
    await words('Copy your live signing secret');
    await press('Copy secret');
    await tap('Done');
    await at(ONE);
  });
  test('a fee: its example, kept with the tick', async () => {
    const changed = watch('PATCH', `/apps/${APP}`);
    await open(ONE);
    await follow(/^Your fee/);
    await words(
      /On a\s+₦5,000\s+tip, people pay\s+₦5,125\s*\.\s+₦125\s+is yours, less the cost of the payment\./,
    );
    expect(barButton('Save')?.off).toBe(true);
    await type('Percentage', '2');
    await tap('Save');
    await words(/Your fee\s+2%/);
    expect(changed.mock.lastCall![0].body.fee).toEqual({
      kind: 'percent',
      bps: 200,
    });
    expect(alert).not.toHaveBeenCalled();
  });
  test('a higher fee: who goes on paying the old one is said in full', async () => {
    await open(`${ONE}?tab=fee`);
    await type('Percentage', '3');
    await tap('Save');
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(alert.mock.lastCall)).toMatch(
      /goes up from 2\.5% to 3% only for people who allow it again/,
    );
  });
  test('a fee above the most TipMe allows stays, and says so', async () => {
    answer('PATCH', `/apps/${APP}`, () => ({
      status: 400,
      error: { code: 'APP_FEE_TOO_HIGH' },
    }));
    await open(`${ONE}?tab=fee`);
    await type('Percentage', '40');
    await tap('Save');
    await words(/above the cap TipMe sets/);
    expect(screen.getByLabelText('Percentage')).toHaveProp('value', '40');
  });
  test('fees that aren’t open, or need TipMe to collect first', async () => {
    await appIs({ ownerOnCollect: false, fee: { kind: 'none' } });
    await open(`${ONE}?tab=fee`);
    await words('TipMe has to collect your own tips before you can add a fee.');
    expect(screen.getByRole('radio', { name: 'A percentage' })).toBeDisabled();
    await link('Ask us to move you');
  });
  test('what it can ask for: one at least, and that it is reviewed again', async () => {
    const changed = watch('PATCH', `/apps/${APP}`);
    await open(ONE);
    await follow(/^What it can ask for/);
    await words('Changing this sends your app for review again.');
    await flip(await screen.findByRole('switch', { name: /^Make payments/ }));
    await flip(await screen.findByRole('switch', { name: /^Your page/ }));
    await tap('Save');
    await words('Pick at least one.');
    await flip(await screen.findByRole('switch', { name: /^Tips/ }));
    await tap('Save');
    await words(/What it can ask for\s+1/);
    expect(changed.mock.lastCall![0].body.scopes).toEqual(['tips:read']);
  });
  test('its id and addresses are copied, and a new secret takes the code', async () => {
    const rolled = watch('POST', `/apps/${APP}/roll-secret`);
    await open(ONE);
    await follow(/^Client id and secret/);
    await words(/••••0001/);
    await words(/Made on/);
    await words('Every app must use PKCE.');
    await press('Copy client id');
    expect(copy).toHaveBeenLastCalledWith(APP);
    await press(/^Get a token/);
    expect(copy).toHaveBeenLastCalledWith(
      'https://open.usetipme.xyz/oauth/token',
    );
    await follow('Make a new secret');
    await at('/dashboard/dev/secret');
    await pick(/^Now/);
    await tap('Make');
    await words('Enter the code to make a new secret.');
    expect(rolled).not.toHaveBeenCalled();
    await type(CODE, '123456');
    await shown();
    expect(rolled.mock.lastCall![0].body).toEqual({
      keepOld: false,
      emailCode: '123456',
    });
  });
  test('a phone’s app has no secret', async () => {
    await appIs({ kind: 'public', secretLast4: null, secretMadeAt: null });
    await open(`${ONE}?tab=credentials`);
    await words(/A phone or browser app can’t keep one/);
    expect(wordsOn(screen)).not.toContain('Make a new secret');
  });
  test('it is deleted only after it is asked about, and leaves the list', async () => {
    const gone = watch('DELETE', `/apps/${APP}`);
    await open(AT);
    await follow(/Bridal Bookings/);
    await press('Delete app');
    expect(alert).toHaveBeenCalledWith(
      'Delete Bridal Bookings?',
      '42 people are disconnected at once. You can’t undo this.',
      expect.anything(),
    );
    expect(gone).not.toHaveBeenCalled();
    await choose(alert, 'Delete');
    await at(AT);
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Bridal Bookings'),
    );
    expect(gone.mock.lastCall![0].body).toEqual({ name: 'Bridal Bookings' });
  });
  test('one that isn’t there', async () => {
    await open(`${AT}/app_demo0000000000000Missing`);
    await words('We can’t find this app');
  });
  test('an address that is no app is never asked for', async () => {
    const asked = answer('GET', '/apps/.+', () => ({ data: null }));
    await open(`${AT}/nothing`);
    await words('We can’t find this app');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('its review', () => {
  test('what TipMe looks for, and sent with what it does', async () => {
    await appIs({ reviewState: 'draft', reviewNote: null });
    const sent = watch('POST', `/apps/${APP}/review`);
    await open(ONE);
    await words('Not reviewed yet');
    await follow('Send for review');
    await words('What we look for');
    await press('Send for review');
    await words('Tell us what it does.');
    expect(sent).not.toHaveBeenCalled();
    await type('What it does', 'Stylists take bookings.');
    await press('Send for review');
    await words('We’re reviewing Bridal Bookings');
    expect(sent.mock.lastCall![0].body).toEqual({
      note: 'Stylists take bookings.',
    });
  });
  test('not approved: why, in TipMe’s own words, and sent again', async () => {
    await appIs({
      reviewState: 'rejected',
      reviewReason: 'The privacy policy doesn’t open.',
      reviewNote: 'Bookings',
    });
    await open(`${ONE}?tab=review`);
    await words('Not approved yet');
    await words('The privacy policy doesn’t open.');
    await button('Send it again');
  });
  test('suspended, and changes that weren’t approved', async () => {
    await appIs({ reviewState: 'suspended', reviewReason: 'Copied a brand.' });
    await open(`${ONE}?tab=review`);
    await words('TipMe suspended this app');
    await words('Copied a brand.');
    await link('Get help');
  });
  test('changes that weren’t approved are told on the app', async () => {
    await appIs({
      rejectedRevision: {
        reason: 'The name is another brand’s.',
        decidedAt: '2026-12-20T09:00:00.000Z',
      },
    });
    await open(ONE);
    await follow(/^Your last changes weren’t approved/);
    await words('The name is another brand’s.');
  });
});

describe('what it earned', () => {
  test('what is ready, what isn’t and why, and the latest', async () => {
    await open(ONE);
    await follow(/^Earned/);
    await words('Ready to withdraw');
    await words(/Not ready yet\s+Ready when its tip is\s+₦/);
    await words(/Held\s+A bank is checking a tip to @yemi/);
    await words(/@tobi\s+Waiting\s+₦500/);
    await words(/@tobi\s+On a\s+₦10,000\s+tip\s+₦250/);
    await words(/@halima\s+Refunded, fee kept/);
    await words(/@ngozi\s+Taken back by the bank\s+−\s*₦250/);
  });
  test('every fee, older ones after, and as a file', async () => {
    await open(`${ONE}?tab=earnings`);
    await follow('See every fee');
    await words('The cost of the payment comes out of each fee.');
    const before = screen.getAllByText(/^@tobi/).length;
    await press('Show older');
    await waitFor(() =>
      expect(screen.getAllByText(/^@tobi/).length).toBeGreaterThan(before),
    );
    expect(barButton('Download')?.off).toBe(false);
  });
  test('nothing earned yet', async () => {
    await open(`${AT}/app_demo0000000000000Stories?tab=earnings`);
    await words('Nothing earned yet');
  });
  test('fees that are closed', async () => {
    await earned({
      open: false,
      readyMinor: '0',
      waitingMinor: '0',
      heldMinor: '0',
      balanceMinor: '0',
      held: null,
      latest: [],
    });
    await open(`${ONE}?tab=earnings`);
    await words('App earnings aren’t open yet');
  });
  test('too little to withdraw', async () => {
    await earned({ readyMinor: '15000' });
    await open(`${ONE}?tab=earnings`);
    await words(/The smallest withdrawal is\s+₦2,000/);
    expect(screen.queryByRole('link', { name: 'Withdraw' })).toBeNull();
  });
  test('it owes: what for, and when it can withdraw again', async () => {
    await earned({
      belowZero: true,
      readyMinor: '0',
      balanceMinor: '-25000',
      belowZeroCause: {
        tipAmountMinor: '1000000',
        handle: 'ngozi',
        feeMinor: '25000',
        at: '2026-12-20T09:00:00.000Z',
      },
    });
    await open(`${ONE}?tab=earnings`);
    await words(/You can withdraw again once new fees cover what’s owed back/);
    await words(
      /Owed back\s+A bank took back a\s+₦10,000\s+tip to @ngozi\s+₦250/,
    );
  });
  test('who they are is checked first, and money a bank sent back is said', async () => {
    await earned({
      payout: { ready: false, setupNeeded: true, bank: null },
      returned: { amountMinor: '500000', at: '2026-12-20T09:00:00.000Z' },
    });
    await open(`${ONE}?tab=earnings`);
    await words(/Your bank sent\s+₦5,000\s+back/);
    await link('Check who I am');
  });
  test('what the app earned is hidden with every other amount', async () => {
    writeAmountsHidden(true);
    await open(`${ONE}?tab=earnings`);
    await words('Ready to withdraw');
    expect(wordsOn(screen)).toContain('₦••••');
    expect(wordsOn(screen)).not.toMatch(/₦\d/);
  });
});

describe('withdrawing it', () => {
  const WITH = `/apps/${APP}/earnings/withdrawals`;
  const went = {
    data: {
      payoutId: 'p',
      reference: 'R',
      amountMinor: '200000',
      feeMinor: '5000',
      arrivesMinor: '195000',
      bank: { name: 'Pretend bank', last4: '0000' },
    },
  };
  async function toPin(amount = '2000') {
    await open(`${ONE}?tab=earnings`);
    await apiFetch('/v1/me/withdrawal-pin', {
      method: 'PUT',
      body: { emailCode: '123456', pin: '4829' },
    });
    await follow('Withdraw');
    await at('/dashboard/dev/withdraw');
    await type(AMOUNT, `₦${amount}`);
    await press('Continue');
    await screen.findByLabelText('Withdrawal PIN');
  }
  test('whole naira of what is ready, less the transfer fee', async () => {
    await open(`${ONE}?tab=earnings`);
    await apiFetch('/v1/me/withdrawal-pin', {
      method: 'PUT',
      body: { emailCode: '123456', pin: '4829' },
    });
    await follow('Withdraw');
    const field = await screen.findByLabelText(AMOUNT, undefined, {
      timeout: 4000,
    });
    // The kobo stay for the next one: the server takes whole naira.
    expect(field.props.value).toMatch(/^₦\d,\d{3}$/);
    await words(/To\s+Pretend bank ••0000/);
    await words(/After the ₦50 transfer fee/);
    await type(AMOUNT, '₦99999');
    await words(/more than/);
    expect(await button('Continue')).toBeDisabled();
  });
  test('the PIN’s last digit sends it once, and the sheet stays until the answer is back', async () => {
    let back = (_: unknown) => undefined as void;
    const asked = answer(
      'POST',
      WITH,
      () => new Promise((done) => (back = done)) as never,
    );
    await toPin();
    await type('Withdrawal PIN', '4829');
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(asked.mock.calls[0]![0].body).toEqual({
      amountMinor: '200000',
      pin: '4829',
    });
    expect(barButton('Close')).toBeNull();
    expect(wordsOn(screen)).not.toContain('is on its way');
    await act(async () => back(went));
    await words(/₦1,950\s+is on its way/);
    await words(/To\s+Pretend bank ••0000/);
    await words(/Transfer fee\s+₦50/);
    await tap('Done');
    await at(ONE);
    expect(asked).toHaveBeenCalledTimes(1);
  });
  test('no answer is never called sent, and trying again goes with the same key', async () => {
    const keys: (string | null)[] = [];
    const demo = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      if (!input.endsWith('/earnings/withdrawals')) return demo(input, init);
      keys.push(new Headers(init?.headers).get('idempotency-key'));
      throw new Error('no signal');
    }) as typeof fetch;
    try {
      await toPin();
      await type('Withdrawal PIN', '4829');
      await words(/We couldn’t confirm your withdrawal/);
      await type('Withdrawal PIN', '4829');
      await waitFor(() => expect(keys).toHaveLength(2));
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
      expect(wordsOn(screen)).not.toContain('is on its way');
    } finally {
      globalThis.fetch = demo;
    }
  });
  test('a wrong PIN is said where it is typed', async () => {
    answer('POST', WITH, () => ({
      status: 400,
      error: { code: 'WITHDRAWAL_PIN_WRONG', triesLeft: 4 },
    }));
    await toPin();
    await type('Withdrawal PIN', '1111');
    await words(/4 tries left/);
  });
  test('a link to it when nothing can go says why', async () => {
    await earned({ readyMinor: '0' });
    await open(`/dashboard/dev/withdraw?app=${APP}`);
    await words(/The smallest withdrawal is\s+₦2,000/);
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
});
