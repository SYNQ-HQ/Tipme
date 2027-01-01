import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Keyboard, Platform } from 'react-native';
import type { CollectMoveView, CollectStatusView } from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { MOVE_FINISHED } from '@/lib/collect-move';
import { offerNoMore } from '~/alerts/alerts';
import { forgetHere } from '~/shell/forget';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { offPad, onPad } from './pad';
import { at, button, follow, press, type } from './seen';

// Moving an older account to You collect (the board, batch 51): Home's card, and the sheet from what they gain to how
// it ended. The choices and most words are the website's (lib/collect-move.ts).
const server = stubServer();
const MOVE = 'GET /v1/me/collect/move';
const COLLECT = 'GET /v1/me/collect';
const LOOKUP = '/v1/me/collect/bank/lookup';
const ADD = '/v1/me/collect/bank';
const CODE = '/v1/me/payout-destination/code';
const ID = '01b2d1a0-0000-7000-8000-000000000001';
const T = 'How your tips are collected';

type Offered = Extract<CollectMoveView, { state: 'offered' }>;
const offered = (more: Partial<Offered> = {}): Offered => ({
  state: 'offered',
  id: ID,
  lastDay: '2027-01-15',
  takingTips: true,
  blocked: null,
  limits: {
    waitHours: 24,
    allowanceMinor: '5000000',
    firstWithdrawalMinor: '5000000',
    dailyMinor: '20000000',
  },
  ...more,
});
const moves = (view: CollectMoveView) => {
  server.answers[MOVE] = () => json({ data: view });
};
const COLLECTING: CollectStatusView = {
  mode: 'collect',
  verified: false,
  heldMinor: '0',
  keptMinor: '0',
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
const BANK = {
  last4: '6789',
  bankName: 'Kuda',
  accountName: 'ADAEZE OKON',
  nameCheckPassed: true,
};
const collects = (state: 'verified' | 'checking' | null) => {
  server.answers[COLLECT] = () =>
    json({
      data: {
        ...COLLECTING,
        verified: state === 'verified',
        bank: state && { ...BANK, state },
      },
    });
};
/** The bank is taken, and from then on TipMe collects for them. */
const takes = (state: 'verified' | 'checking' = 'verified') => {
  server.answers[`POST ${LOOKUP}`] = () =>
    json({ data: { bankName: 'ADAEZE N OKON' } });
  server.answers[`POST ${ADD}`] = () => {
    collects(state);
    moves({ state: 'done', at: '2027-01-01T12:00:00.000Z' });
    return json({ data: { state } });
  };
};
const sent = (url: string) => server.sent.filter((one) => one.url === url);
const page = () => wordsOn(screen).replace(/\s+/g, ' ');
const says = async (...all: string[]) => {
  for (const one of all)
    await waitFor(() => expect(page()).toContain(one), { timeout: 5000 });
};
const home = async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
};
const sheet = () => open('/dashboard/collecting');
async function fillIn() {
  await press('Set it up');
  await type('First name', ' Adaeze ');
  await type('Last name', 'Okon');
  await press(/^Bank/);
  await screen.findAllByRole('button', { name: /^Kuda/ });
  const [bank] = screen.getAllByRole('button', { name: /^Kuda/ });
  await fireEvent.press(bank as NonNullable<typeof bank>);
  await type('Account number', '01 2345 6789');
}
async function toCode() {
  await fillIn();
  await press('Continue');
  await says('Is this you? ADAEZE N OKON');
  await press('Confirm');
  await type('6-digit code', '482913');
}
const DETAILS = {
  legalName: { first: 'Adaeze', last: 'Okon' },
  bankCode: '50211',
  accountNumber: '0123456789',
  moveId: ID,
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.removeItem(MOVE_FINISHED);
  // Asked and answered: that question comes before this one.
  offerNoMore('adaeze');
});

/* ---------- Home ---------- */

test('with no offer, Home says nothing of it', async () => {
  await home();
  await screen.findByText('Recent tips');
  expect(screen.queryByTestId('move-offer')).toBeNull();
});
test('someone with an offer finds it under the balance, and “See how” opens it', async () => {
  moves(offered());
  await home();
  await says(
    'Let supporters pay right on your page',
    'It’s the easier way to get tipped.',
  );
  expect(page().indexOf('Let supporters pay')).toBeLessThan(
    page().indexOf('Merry Christmas'),
  );
  await follow('See how');
  await at('/dashboard/collecting');
});
test('it takes the place of a suggestion', async () => {
  moves(offered());
  server.answers['GET /v1/me/suggestions?pro=phone'] = () =>
    json({
      data: {
        home: { kind: 'first_code', daysTipped: 21, days: 30 },
        priceMinor: '300000',
        team: false,
      },
    });
  await home();
  await says('Let supporters pay right on your page');
  expect(page()).not.toContain('You were tipped on 21');
});
test('“Not now” puts this offer away for good, and a newer one still shows', async () => {
  moves(offered());
  await home();
  await screen.findByTestId('move-offer');
  await press('Not now');
  await waitFor(() => expect(screen.queryByTestId('move-offer')).toBeNull());
  await screen.unmount();
  await home();
  await screen.findByText('Recent tips');
  expect(screen.queryByTestId('move-offer')).toBeNull();
  await screen.unmount();
  moves(offered({ id: '01b2d1a0-0000-7000-8000-000000000002' }));
  await home();
  await screen.findByTestId('move-offer');
});
test('one that something stops isn’t offered on Home', async () => {
  moves(offered({ blocked: 'PAYOUT_IN_PROGRESS' }));
  await home();
  await screen.findByText('Recent tips');
  expect(screen.queryByTestId('move-offer')).toBeNull();
});
test('it waits while the phone asks about notifications, and while a withdrawal has failed', async () => {
  moves(offered());
  localStorage.clear();
  await home();
  await says('Know when a tip arrives');
  expect(screen.queryByTestId('move-offer')).toBeNull();
  await screen.unmount();
  offerNoMore('adaeze');
  server.answers['GET /v1/me/activity'] = () =>
    json({
      data: [
        {
          kind: 'withdrawal',
          id: 'out-1',
          at: new Date().toISOString(),
          amountMinor: '1995000',
          state: 'failed',
          supporterLabel: null,
          bank: null,
        },
      ],
    });
  await open('/dashboard');
  await screen.findByText('Recent tips');
  await screen.findByTestId('home-now');
  expect(screen.queryByTestId('move-offer')).toBeNull();
});
test('someone nobody can tip is asked for one bank only, and never to finish the older account', async () => {
  moves(offered({ takingTips: false }));
  server.answers['GET /v1/me/payment-account'] = () =>
    json({
      data: {
        enabled: true,
        environment: 'sandbox',
        status: 'RESTRICTED',
        chargesEnabled: false,
        payoutsEnabled: false,
        feeCollector: null,
        requirementsDue: [],
        lastSyncedAt: null,
        collecting: false,
        paused: false,
        bank: null,
        tipsStartSoon: false,
      },
    });
  await home();
  await says(
    'Start taking tips on your page',
    'Add your bank account and supporters can pay there.',
  );
  expect(page().split('Start taking tips on your page')).toHaveLength(2);
  expect(page()).not.toMatch(/Add bank|Finish/);
  // Put away, the step itself leads there.
  await press('Not now');
  await waitFor(() => expect(screen.queryByTestId('move-offer')).toBeNull());
  await says('Start taking tips on your page');
  await follow(/^Start taking tips on your page/);
  await at('/dashboard/collecting');
});

/* ---------- The sheet ---------- */

test('what they gain comes first, then what waits and how much can go', async () => {
  moves(offered());
  await sheet();
  await says(
    T,
    'Recommended',
    'Let supporters pay right on your page',
    'Easier to tip you',
    'Your page keeps taking tips',
    'Nothing to redo',
    'New tips arrive after 24 hours, and the first ₦50,000 straight away. Withdraw up to ₦50,000 the first time, then ₦200,000 a day.',
  );
  // Said where it is decided, not here.
  expect(page()).not.toContain('one-way');
  expect(barButton('Close')).not.toBeNull();
});
test('hiding amounts hides none of the rules', async () => {
  moves(offered());
  await home();
  await press('Hide amounts');
  await follow('See how');
  await says('Withdraw up to ₦50,000 the first time');
});
test('someone nobody can tip is told that instead', async () => {
  moves(offered({ takingTips: false }));
  await sheet();
  await says('Start taking tips', 'No more waiting');
  expect(page()).not.toContain('Easier to tip you');
});

test('from “Set it up” to all set: one bank, under the offer, and Home says so', async () => {
  moves(offered());
  takes();
  await home();
  await follow('See how');
  await toCode();
  expect(sent(LOOKUP)).toEqual([{ url: LOOKUP, body: DETAILS }]);
  expect(sent(CODE)).toHaveLength(1);
  // The last digit sends nothing: it can’t be undone, so they press.
  await says('From then on, TipMe collects your new tips.', 'one-way change');
  expect(sent(ADD)).toHaveLength(0);
  await press('Add bank and finish');
  await says('You’re all set', 'New tips are collected by TipMe.');
  expect(sent(ADD)).toEqual([
    { url: ADD, body: { ...DETAILS, confirmed: true, emailCode: '482913' } },
  ]);
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  await press('Go to Home');
  await at('/dashboard');
  await says('You’re all set', 'New tips are collected by TipMe');
  expect(screen.queryByTestId('move-offer')).toBeNull();
});
test('a bank that is still being checked says so, there and on Home', async () => {
  moves(offered());
  takes('checking');
  await home();
  await follow('See how');
  await toCode();
  await press('Add bank and finish');
  await says(
    'We’re checking your details',
    'New tips are collected by TipMe already. We’ll email you once your bank is ready.',
  );
  await press('Go to Home');
  await says(
    'We’re checking your details',
    'We’ll email you once your bank is ready',
  );
});
test('whoever signs in next is told nothing of it', async () => {
  sessionStorage.setItem(MOVE_FINISHED, String(Date.now()));
  collects('verified');
  forgetHere();
  await home();
  await screen.findByText('Recent tips');
  expect(page()).not.toContain('You’re all set');
});
test('Home says it for an hour, not for as long as the app is open', async () => {
  sessionStorage.setItem(MOVE_FINISHED, String(Date.now() - 3_700_000));
  collects('verified');
  await home();
  await screen.findByText('Recent tips');
  expect(page()).not.toContain('You’re all set');
});

test('nothing is sent while something is missing, and each is said at its place', async () => {
  moves(offered());
  await sheet();
  await press('Set it up');
  await says('Use the name on your bank account.');
  await says('Use a bank account in your own name.');
  await press('Continue');
  await says(COLLECT_COPY.firstNameMissing, 'Choose your bank.');
  expect(sent(LOOKUP)).toHaveLength(0);
});
test('an account the bank doesn’t know is said at its number', async () => {
  moves(offered());
  server.answers[`POST ${LOOKUP}`] = () => refused('BANK_NAME_UNKNOWN', 422);
  await sheet();
  await fillIn();
  await press('Continue');
  await says('BANK_NAME_UNKNOWN');
  expect(screen.getByLabelText('First name')).toHaveProp('value', ' Adaeze ');
  expect(sent(CODE)).toHaveLength(0);
});
test('“Change” goes back to what was typed', async () => {
  moves(offered());
  takes();
  await sheet();
  await fillIn();
  await press('Continue');
  await says('Is this you? ADAEZE N OKON', 'Kuda ••6789');
  await press('Change');
  await button('Continue');
  expect(screen.getByLabelText('Account number')).toHaveProp(
    'value',
    '0123456789',
  );
});
test('somebody else’s account: whose it is, and the number starts again', async () => {
  moves(offered());
  takes();
  server.answers[`POST ${ADD}`] = () => refused('NAME_MISMATCH', 422);
  await sheet();
  await toCode();
  await press('Add bank and finish');
  await says(
    'This account is in another name',
    'It says ADAEZE N OKON. Use a bank account in your own name.',
  );
  await press('Try another account');
  await button('Continue');
  expect(screen.getByLabelText('Account number')).toHaveProp('value', '');
  expect(screen.getByLabelText('Last name')).toHaveProp('value', 'Okon');
});
test('a wrong code keeps the step, and another can be sent', async () => {
  moves(offered());
  takes();
  server.answers[`POST ${ADD}`] = () => refused('CODE_INVALID', 400);
  await sheet();
  await toCode();
  await press('Add bank and finish');
  await says('That code isn’t right');
  expect(screen.getByLabelText('6-digit code')).toHaveProp('value', '');
  await press('Send a new code');
  await waitFor(() => expect(sent(CODE)).toHaveLength(2));
  await press('Add bank and finish');
  await says('Enter the 6-digit code from your email.');
  expect(sent(ADD)).toHaveLength(1);
});
// An iPad's number pad is a bubble, and the first press anywhere only closes it: the button would need two.
const onIPhone = Platform.OS === 'ios' ? test : test.skip;
onIPhone(
  'the sixth digit puts an iPad’s number pad away, and a phone’s stays',
  async () => {
    const away = jest.spyOn(Keyboard, 'dismiss');
    moves(offered());
    takes();
    await sheet();
    await toCode();
    expect(away).not.toHaveBeenCalled();
    await screen.unmount();
    onPad();
    try {
      await sheet();
      await toCode();
      expect(away).toHaveBeenCalledTimes(1);
    } finally {
      offPad();
      away.mockRestore();
    }
  },
);
test('no answer to the last step: a bank that was saved all the same ends it', async () => {
  moves(offered());
  takes();
  server.answers[`POST ${ADD}`] = () => {
    collects('verified');
    return refused('PROVIDER_OUTCOME_UNKNOWN', 503);
  };
  await sheet();
  await toCode();
  await press('Add bank and finish');
  await says('You’re all set');
});
test('no answer, and nothing saved yet: it says to look again, not that it failed', async () => {
  moves(offered());
  takes();
  server.answers[`POST ${ADD}`] = () =>
    refused('PROVIDER_OUTCOME_UNKNOWN', 503);
  await sheet();
  await toCode();
  await press('Add bank and finish');
  await says('We’re still waiting to hear back.');
  await button('Continue');
});
test('something that stops it while they are typing takes the form’s place', async () => {
  moves(offered());
  server.answers[`POST ${LOOKUP}`] = () => {
    moves(offered({ blocked: 'PAYMENT_IN_PROGRESS' }));
    return refused('PAYMENT_IN_PROGRESS', 409);
  };
  await sheet();
  await fillIn();
  await press('Continue');
  await says(
    'Not just yet',
    'A tip to you is still being paid. Come back in a little while.',
  );
  expect(screen.queryByLabelText('First name')).toBeNull();
});

test('a withdrawal on its way: not yet, and where to see it', async () => {
  moves(offered({ blocked: 'PAYOUT_IN_PROGRESS' }));
  await sheet();
  await says(
    'Not just yet',
    'You have a withdrawal on its way. Come back once it has landed.',
  );
  await press('See my withdrawals');
  await at('/dashboard/withdrawals');
});
test('an offer that is over, and none at all, say the page is as it was', async () => {
  moves({ state: 'ended' });
  await sheet();
  await says(
    'This offer has ended',
    'Your page works as it did. Nothing changed.',
  );
  await press('Go to Home');
  await at('/dashboard');
  await screen.unmount();
  moves({ state: 'none' });
  await sheet();
  await says('Nothing to set up', 'Your page works as it is.');
});
test('the email’s link, opened again after it is done, says where the bank stands', async () => {
  moves({ state: 'done', at: '2027-01-01T12:00:00.000Z' });
  collects('checking');
  await sheet();
  await says(
    'We’re checking your details',
    'New tips are collected by TipMe already.',
  );
});
test('moved, and the bank was refused since: another can be added, with no offer to take up', async () => {
  moves({ state: 'done', at: '2027-01-01T12:00:00.000Z' });
  collects(null);
  takes();
  await sheet();
  await type('First name', 'Adaeze');
  await type('Last name', 'Okon');
  await press(/^Bank/);
  await screen.findAllByRole('button', { name: /^Kuda/ });
  const [bank] = screen.getAllByRole('button', { name: /^Kuda/ });
  await fireEvent.press(bank as NonNullable<typeof bank>);
  await type('Account number', '0123456789');
  await press('Continue');
  await press('Confirm');
  await type('6-digit code', '482913');
  expect(page()).not.toContain('one-way');
  await press('Add bank account');
  await says('You’re all set');
  expect(sent(LOOKUP)[0]?.body).not.toHaveProperty('moveId');
  expect(sent(ADD)[0]?.body).not.toHaveProperty('moveId');
});
test('an offer that didn’t load can be read again', async () => {
  server.answers[MOVE] = () => refused('INTERNAL_ERROR');
  await sheet();
  await button('Try again');
  moves(offered());
  await press('Try again');
  await says('Let supporters pay right on your page');
});
test('“Close” goes back to Home, when a link opened it too', async () => {
  moves(offered());
  await sheet();
  await waitFor(() => expect(barButton('Close')).not.toBeNull());
  await barButton('Close')!.press();
  await at('/dashboard');
});
