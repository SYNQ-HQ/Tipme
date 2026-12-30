import '~/native/boot';
import type { CollectStatusView } from '@tipme/contracts';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';
import { press, type } from './signed-out';
import { goBack, pages } from './steps';

// The bank account withdrawals go to, from Account (the board, batch 22). Its steps are Withdraw's own.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(() => say(''));

const bank = (part = 'paid') => open(`/dashboard/settings/${part}`);
const own =
  (destination: object | null, bankChangesFrom: string | null) => () =>
    json({ data: { destination, bankChangesFrom } });
const collect = (more: Partial<CollectStatusView>) => () =>
  json({
    data: {
      mode: 'collect',
      verified: true,
      readdBank: false,
      heldMinor: '0',
      keptMinor: '0',
      onItsWayMinor: '0',
      refundHeldMinor: '0',
      disputeHeldMinor: '0',
      paused: false,
      pauseOn: null,
      bank: {
        bankName: 'Zenith Bank',
        last4: '4821',
        accountName: 'ADAEZE OKON',
        state: 'verified',
        nameCheckPassed: true,
      },
      ...more,
    },
  });
const PLACE = 'GET /v1/me/payout-destination';
const COLLECT = 'GET /v1/me/collect';

test('the bank, the number’s last four and whose it is; changing it goes through Withdraw’s own steps', async () => {
  await bank();
  await screen.findByText('Bank');
  const words = wordsOn(screen);
  expect(words).toContain('Bank account');
  expect(words).toContain('••');
  // Only a business waits a day after a change: it isn’t said here.
  expect(words).not.toContain('24 hours');
  await press('Change bank account');
  await press(/^Kuda/);
  await type('Account number', '0123456789');
  await screen.findByText('Name on the account');
  expect(pages()).toEqual(['paid', 'banks', 'number']);
  await press('Continue');
  await type('6-digit code', '222222');
  await waitFor(() => expect(pages()).toEqual(['paid']));
  await waitFor(() => expect(wordsOn(screen)).toContain('••6789'));
  expect(
    server.sent.filter(({ url }) => url === '/v1/me/payout-destination'),
  ).toHaveLength(1);
});
test('back goes one step at a time', async () => {
  await bank();
  await press('Change bank account');
  await press(/^Kuda/);
  await goBack();
  await waitFor(() => expect(pages()).toEqual(['paid', 'banks']));
  await goBack();
  await waitFor(() => expect(pages()).toEqual(['paid']));
});
test('none yet: one thing to do', async () => {
  server.answers[PLACE] = own(null, null);
  await bank();
  await press('Add bank account');
  await waitFor(() => expect(pages()).toEqual(['paid', 'banks']));
});
test('one that is being checked, or was refused, says so', async () => {
  const one = { bankName: 'GTBank', last4: '7702', accountName: 'A' };
  server.answers[PLACE] = own({ ...one, status: 'pending_review' }, null);
  await bank();
  await screen.findByText('You can withdraw once it’s confirmed.');
  server.answers[PLACE] = own({ ...one, status: 'rejected' }, null);
  await bank();
  await screen.findByText(/can’t pay to this account/);
});
test('for 72 hours after the sign-in email changed it can’t be, and it says until when', async () => {
  server.answers[PLACE] = own(
    { bankName: 'GTBank', last4: '7702', accountName: 'A', status: 'usable' },
    '2026-12-31T13:05:00.000Z',
  );
  await bank();
  await screen.findByText(/You can change it from .*31.Dec/);
  expect(
    screen.queryByRole('button', { name: 'Change bank account' }),
  ).toBeNull();
});
test('a read that failed can be tried again', async () => {
  server.answers[COLLECT] = () => refused('INTERNAL_ERROR');
  await bank();
  await screen.findByText('That didn’t load');
  server.answers = {};
  await press('Try again');
  await screen.findByRole('button', { name: 'Change bank account' });
});

describe('someone TipMe collects for', () => {
  test('their verified bank, and changing it', async () => {
    server.answers[COLLECT] = collect({});
    await bank();
    await screen.findByText('Zenith Bank');
    await screen.findByText('••4821');
    await press('Change bank account');
    await waitFor(() => expect(pages()).toEqual(['paid', 'banks']));
  });
  test('one still being checked can’t be changed, and says what is happening', async () => {
    server.answers[COLLECT] = collect({
      verified: false,
      bank: {
        ...{ bankName: 'Zenith Bank', last4: '4821', accountName: 'A' },
        state: 'checking',
        nameCheckPassed: false,
      } as CollectStatusView['bank'],
    });
    await bank();
    await screen.findByText('Checking your bank');
    expect(screen.queryByRole('button', { name: /bank account/ })).toBeNull();
  });
  test('after support changed their name, it is added again', async () => {
    server.answers[COLLECT] = collect({ readdBank: true });
    await bank();
    await screen.findByRole('button', { name: 'Add bank account' });
  });
});

describe('a page whose tips go to its own payment account', () => {
  const account = (more: object) => () =>
    json({
      data: {
        enabled: true,
        environment: 'live',
        status: null,
        chargesEnabled: false,
        payoutsEnabled: false,
        feeCollector: null,
        requirementsDue: [],
        lastSyncedAt: null,
        collecting: false,
        paused: false,
        bank: null,
        tipsStartSoon: false,
        ...more,
      },
    });
  const ACCOUNT = 'GET /v1/me/payment-account';
  const START = 'POST /v1/me/payment-account/onboarding';
  test('three steps, each with where it stands', async () => {
    server.answers[ACCOUNT] = account({});
    server.answers[PLACE] = own(null, null);
    server.answers[START] = () => refused('PROVIDER_OUTCOME_UNKNOWN', 409);
    await bank('payments');
    await screen.findByLabelText(
      /^Step 1: Set up your payment account\. To do/,
    );
    screen.getByLabelText(/^Step 2: Add your bank account\. After step 1/);
    screen.getByLabelText(/^Step 3: Confirm who you are\. After step 1/);
    // Not before the account it is for.
    expect(
      screen.queryByRole('button', { name: 'Add bank account' }),
    ).toBeNull();
    await pullChoice('Company')!.press();
    await press('Set up payments');
    await screen.findByText(
      /TipMe support will check it\. Please don’t try again\./,
    );
    expect(server.sent.at(-1)!.body).toEqual({
      country: 'NG',
      entityType: 'company',
    });
  });
  test('what is still needed, and going on with it', async () => {
    server.answers[ACCOUNT] = account({
      status: 'ONBOARDING',
      requirementsDue: ['identity'],
    });
    await bank();
    await screen.findByLabelText(/^Step 1: .*Done/);
    await screen.findByLabelText(/^Step 3: .*To do/);
    await screen.findByRole('button', { name: 'Continue setup' });
    expect(wordsOn(screen)).toContain('Still needed');
  });
  test('a link to the bank itself opens it, whatever comes before', async () => {
    server.answers[ACCOUNT] = account({});
    server.answers[PLACE] = own(null, null);
    await bank('get-paid');
    await screen.findByRole('button', { name: 'Add bank account' });
  });
});
