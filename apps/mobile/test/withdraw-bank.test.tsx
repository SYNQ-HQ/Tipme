import '~/native/boot';
import type { CollectBankView, CollectStatusView } from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { startOver } from './made-up';
import { BankForm, DirectBankForm } from '~/withdraw/bank-form';

const answerMadeUp = globalThis.fetch;
beforeEach(startOver);
afterEach(() => {
  globalThis.fetch = answerMadeUp;
});
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));

async function chooseBank(name: RegExp) {
  await fireEvent.press(await screen.findByRole('button', { name: /^Bank/ }));
  // Among the banks people choose most, and in the whole list.
  const [bank] = screen.getAllByRole('button', { name });
  await fireEvent.press(bank as NonNullable<typeof bank>);
}

test('a bank is saved under the name the bank has, with a code, and a wrong code keeps the step', async () => {
  const saved = jest.fn();
  await renderRouter({
    index: () => <DirectBankForm onSaved={saved} onCancel={jest.fn()} />,
  });
  await chooseBank(/^Kuda/);
  await fireEvent.changeText(
    screen.getByLabelText('Account number'),
    '01 2345 6789',
  );
  expect(await screen.findByLabelText('Name on the account')).toHaveProp(
    'value',
    'Adaeze Okon',
  );
  await press('Email me a code');
  const code = await screen.findByLabelText('6-digit code');

  await fireEvent.changeText(code, '111111');
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    init?.method === 'PUT'
      ? new Response('{"error":{"code":"CODE_INVALID"}}', { status: 400 })
      : answerMadeUp(input, init)) as typeof fetch;
  await press('Save bank account');
  await screen.findByText('Not saved');
  expect(screen.getByLabelText('6-digit code')).toHaveProp('value', '');
  expect(saved).not.toHaveBeenCalled();

  const sent: unknown[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'PUT') sent.push(JSON.parse(init.body as string));
    return answerMadeUp(input, init);
  }) as typeof fetch;
  await fireEvent.changeText(screen.getByLabelText('6-digit code'), '222222');
  await press('Save bank account');
  expect(saved).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([
    {
      bankCode: '50211',
      accountNumber: '0123456789',
      accountName: 'Adaeze Okon',
      emailCode: '222222',
    },
  ]);
});

/* ---------- a person TipMe collects for ---------- */

const COLLECT: CollectStatusView = {
  mode: 'collect',
  verified: false,
  heldMinor: '0',
  keptMinor: '485000',
  onItsWayMinor: '0',
  refundHeldMinor: '0',
  firstWaitingAt: null,
  paused: false,
  pausedReason: null,
  pauseOn: null,
  firstWithdrawalCapMinor: null,
  dailyLimitMinor: null,
  newAccountDelay: null,
  allowanceMinor: '5000000',
  allowanceLeftMinor: '5000000',
  bank: null,
  readdBank: false,
  disputeHeldMinor: '0',
};
const SAVED: CollectBankView = {
  state: 'verified',
  last4: '6789',
  bankName: 'Kuda',
  accountName: 'ADAEZE OKON',
  nameCheckPassed: true,
};
type Answer = { status?: number; data?: unknown; error?: object };
type Asked = { path: string; body: unknown };

/** The server of someone TipMe collects for. `status` is what it says next; `answers` change its words. */
function collectServer(
  answers: Record<string, () => Answer | Promise<Answer>> = {},
) {
  const server = { status: COLLECT, asked: [] as Asked[] };
  const usual: typeof answers = {
    'GET /v1/me/collect': () => ({ data: server.status }),
    'POST /v1/me/collect/bank/lookup': () => ({
      data: { bankName: 'ADAEZE N OKON' },
    }),
    'POST /v1/me/collect/bank': () => {
      server.status = { ...COLLECT, verified: true, bank: SAVED };
      return { data: { state: 'verified' } };
    },
    ...answers,
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = input.slice(input.indexOf('/v1/'));
    const name = `${init?.method ?? 'GET'} ${path}`;
    if (init?.method === 'POST')
      server.asked.push({
        path,
        body: init.body ? JSON.parse(init.body as string) : null,
      });
    const answer = usual[name];
    if (!answer) return answerMadeUp(input, init);
    const { status = 200, ...body } = await answer();
    if (init?.method === 'POST') await new Promise((go) => setTimeout(go, 50));
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  const to = (path: string) => server.asked.filter((one) => one.path === path);
  return Object.assign(server, {
    lookups: () => to('/v1/me/collect/bank/lookup'),
    codes: () => to('/v1/me/payout-destination/code'),
    adds: () => to('/v1/me/collect/bank'),
  });
}
async function openForm() {
  const saved = jest.fn();
  const cancelled = jest.fn();
  await renderRouter({
    index: () => <BankForm onSaved={saved} onCancel={cancelled} />,
  });
  return { saved, cancelled };
}
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
async function fillIn() {
  await type('First name', ' Adaeze ');
  await type('Last name', 'Okon');
  await chooseBank(/^Kuda/);
  await type('Account number', '0123456789');
}
/** As far as the code from the email. */
async function toCode() {
  await fillIn();
  await press('Continue');
  await screen.findByText('Is this you? ADAEZE N OKON');
  await press('Confirm');
  await type('6-digit code', '482913');
}
/** The second press comes while the first one's answer is still on its way. */
const twice = async (name: string) => {
  const button = screen.getByRole('button', { name });
  await fireEvent.press(button);
  await fireEvent.press(button);
};
const DETAILS = {
  legalName: { first: 'Adaeze', last: 'Okon' },
  bankCode: '50211',
  accountNumber: '0123456789',
};

test('You collect: the bank is added once, under the name they confirmed, with the emailed code', async () => {
  const server = collectServer();
  const { saved } = await openForm();
  await fillIn();
  await twice('Continue');
  await screen.findByText('Is this you? ADAEZE N OKON');
  // Nothing is sent to be saved before they say the name is theirs.
  expect(server.lookups()).toEqual([
    { path: '/v1/me/collect/bank/lookup', body: DETAILS },
  ]);
  expect(server.codes()).toHaveLength(0);
  await twice('Confirm');
  await type('6-digit code', '482913');
  expect(server.codes()).toHaveLength(1);
  await twice('Add bank account');
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(server.adds()).toEqual([
    {
      path: '/v1/me/collect/bank',
      body: { ...DETAILS, confirmed: true, emailCode: '482913' },
    },
  ]);
  await screen.findByText(COLLECT_COPY.verified);
  expect(saved).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText('First name')).toBeNull();
});

test('You collect: a name that doesn’t match stops at the account number, and nothing is saved', async () => {
  const server = collectServer({
    'POST /v1/me/collect/bank': () => ({
      status: 422,
      error: { code: 'NAME_MISMATCH' },
    }),
  });
  const { saved } = await openForm();
  await toCode();
  await press('Add bank account');
  await screen.findByText(COLLECT_COPY.nameMismatch);
  expect(screen.getByLabelText('First name')).toHaveProp('value', ' Adaeze ');
  expect(screen.queryByText('Not added')).toBeNull();
  expect(saved).not.toHaveBeenCalled();
  // The old code went with the refusal: the way back asks for the name and a new code again.
  await press('Continue');
  await screen.findByText('Is this you? ADAEZE N OKON');
  await press('Confirm');
  expect(await screen.findByLabelText('6-digit code')).toHaveProp('value', '');
  expect(server.adds()).toHaveLength(1);
});

test('You collect: an account the bank doesn’t know is said at its number, before any code', async () => {
  const server = collectServer({
    'POST /v1/me/collect/bank/lookup': () => ({
      status: 422,
      error: { code: 'BANK_NAME_UNKNOWN' },
    }),
  });
  await openForm();
  await fillIn();
  await press('Continue');
  await screen.findByText(COLLECT_COPY.accountNotFound);
  expect(server.codes()).toHaveLength(0);
});

test('You collect: a wrong code can be tried again, and a refusal in the server’s words is shown', async () => {
  const refusals = [
    { status: 400, error: { code: 'CODE_INVALID' } },
    {
      status: 409,
      error: { code: 'NAME_LOCKED', message: 'Your name is already checked.' },
    },
  ];
  collectServer({
    'POST /v1/me/collect/bank': () => refusals.shift() ?? { status: 500 },
  });
  const { saved } = await openForm();
  await toCode();
  await press('Add bank account');
  await screen.findByText(/That code isn’t right or has expired/);
  await type('6-digit code', '482914');
  await press('Add bank account');
  await screen.findByText('Not added');
  expect(screen.getByText('Your name is already checked.')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
});

test('You collect: a change nobody has answered is never called saved', async () => {
  const server = collectServer({
    'POST /v1/me/collect/bank': () => ({
      status: 503,
      error: { code: 'PROVIDER_OUTCOME_UNKNOWN' },
    }),
  });
  server.status = { ...COLLECT, verified: true, bank: SAVED };
  const { saved, cancelled } = await openForm();
  await toCode();
  await press('Add bank account');
  await screen.findByText('Still waiting');
  expect(saved).not.toHaveBeenCalled();
  await press('Keep my current account');
  expect(cancelled).toHaveBeenCalledTimes(1);
});

test('You collect: a bank being checked says so, and is done once the check has passed', async () => {
  const server = collectServer();
  server.status = { ...COLLECT, bank: { ...SAVED, state: 'checking' } };
  const { saved } = await openForm();
  await screen.findByText(COLLECT_COPY.checking);
  expect(screen.queryByLabelText('First name')).toBeNull();
  await press('Check again');
  expect(saved).not.toHaveBeenCalled();
  server.status = { ...COLLECT, verified: true, bank: SAVED };
  await press('Check again');
  await screen.findByText(COLLECT_COPY.verified);
  expect(saved).toHaveBeenCalledTimes(1);
  // Not the empty form for changing it.
  expect(screen.queryByLabelText('First name')).toBeNull();
});
