import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { answer, churchAs, forgetAnswers, MONEY } from './giving-help';
import { open, wordsOn } from './open';
import { pages } from './steps';
import { at, button, link, press, type, words } from './seen';

// What an organisation withdraws, with the code from an email, and its bank, on the iPhone (the board, batch
// 25).
const AT = '/dashboard/giving';
const SHEET = `${AT}/withdraw`;
const BANK = `${AT}/page/bank`;
const AMOUNT = 'Amount to withdraw, in naira';
const CODE = '6-digit code';
const refusal = (code: string, status = 400) => ({ status, error: { code } });
afterEach(() => {
  forgetAnswers();
  writeAmountsHidden(false);
  // It would outlive its test.
  say('');
});
const field = () =>
  screen.findByLabelText(AMOUNT, undefined, { timeout: 4000 });
/** What the server says can go now, with something else in it. */
async function quoted(more: Record<string, unknown>) {
  const now = (await (
    await fetch(`https://api.test${MONEY}/quote`)
  ).json()) as { data: object };
  answer('GET', `${MONEY}/quote`, () => ({ data: { ...now.data, ...more } }));
}
const takes = (data: Record<string, unknown> = {}) =>
  answer('POST', `${MONEY}/withdrawals`, () => ({
    data: { reference: 'TMW-1', parts: [], ...data },
  }));
async function toCode(amount = '20000') {
  await field();
  await type(AMOUNT, `₦${amount}`);
  await press('Continue');
  await words(/Enter the code to send/);
}

describe('Withdraw', () => {
  test('the amount, then the emailed code, whose last digit sends it', async () => {
    const sent = takes();
    await open(AT);
    await press('Withdraw');
    await at(SHEET);
    await field();
    await words(/₦[\d,.]+\s+ready/);
    await button(/^To\s*Zenith Bank ••4821/);
    await toCode();
    await words(
      /Enter the code to send\s+₦19,950\s*\.\s+You can’t cancel it once it’s sent\./,
    );
    await type(CODE, '123456');
    await words(/₦19,950\s+is on its way/);
    await words(/To\s+Zenith Bank ••4821/);
    await words(/From the balance\s+₦20,000/);
    await words(/Transfer fee\s+₦50/);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0]![0].body).toMatchObject({
      amountMinor: '2000000',
      emailCode: '123456',
    });
    expect(barButton('Close')).toBeNull();
    await barButton('Done')!.press();
    await at(AT);
  });
  test('it opens on all that can go', async () => {
    await quoted({ withdrawableMinor: '5000000', ledgerMinor: '5000000' });
    await open(SHEET);
    expect(await field()).toHaveProp('value', '₦50,000');
    await words(/You’ll receive\s+After the ₦50 transfer fee\s+₦49,950/);
  });
  test('a fee TipMe pays is not taken from it', async () => {
    await quoted({
      withdrawableMinor: '5000000',
      ledgerMinor: '5000000',
      feePaidBy: 'tipme',
    });
    await open(SHEET);
    await words(/You’ll receive\s+No transfer fee\s+₦50,000/);
  });
  test('more than there is, or than can go now, can’t go on', async () => {
    await quoted({ withdrawableMinor: '3000000', ledgerMinor: '9000000' });
    await open(SHEET);
    await words(/Your first withdrawal, and each day’s, has a limit\./);
    await type(AMOUNT, '₦35000');
    await words('You can withdraw up to ₦30,000 now.');
    expect(await button('Continue')).toBeDisabled();
  });
  test('no more than the fee: said once typing pauses', async () => {
    await open(SHEET);
    await type(AMOUNT, '₦40');
    await words('That isn’t more than the ₦50 bank transfer fee.');
    expect(await button('Continue')).toBeDisabled();
  });
  test('a wrong code is said under it, and nothing left', async () => {
    answer('POST', `${MONEY}/withdrawals`, () => refusal('CODE_INVALID'));
    await open(SHEET);
    await toCode();
    await type(CODE, '111111');
    await words(/code isn’t right/);
    expect(wordsOn(screen)).not.toMatch(/on its way/);
    const sent = takes();
    await type(CODE, '222222');
    await words(/is on its way/);
    expect(sent.mock.calls[0]![0].body).toMatchObject({ emailCode: '222222' });
  });
  test('another code is sent when asked', async () => {
    const again = answer('POST', `${MONEY}/withdrawals/code`, () => ({
      data: { sent: true },
    }));
    await open(SHEET);
    await toCode();
    await press('Send a new code');
    await waitFor(() => expect(again).toHaveBeenCalledTimes(2));
  });
  test('the code couldn’t be sent: it stays on the amount and says why', async () => {
    answer('POST', `${MONEY}/withdrawals/code`, () =>
      refusal('WITHDRAWAL_FIRST_CAP'),
    );
    await open(SHEET);
    await field();
    await type(AMOUNT, '₦20000');
    await press('Continue');
    await words(/first withdrawal/);
    expect(pages()).toEqual(['main']);
  });
  test('no answer is never called done, and asking again is the same request', async () => {
    const keys: string[] = [];
    const plain = globalThis.fetch;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).endsWith('/withdrawals')) {
        keys.push(new Headers(init.headers).get('idempotency-key') ?? '');
        throw new TypeError('lost');
      }
      return plain(url, init);
    }) as typeof fetch;
    try {
      await open(AT);
      await press('Withdraw');
      await toCode();
      await type(CODE, '123456');
      await words('We’re not sure it went through');
      expect(wordsOn(screen)).not.toMatch(/on its way/);
      await press('See withdrawals');
      await at(`${AT}/money`);
      expect(keys).toHaveLength(1);
      expect(keys[0]).not.toBe('');
    } finally {
      globalThis.fetch = plain;
    }
  });
  test('the same amount after no answer keeps its key', async () => {
    const keys: string[] = [];
    const plain = globalThis.fetch;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && String(url).endsWith('/withdrawals')) {
        keys.push(new Headers(init.headers).get('idempotency-key') ?? '');
        throw new TypeError('lost');
      }
      return plain(url, init);
    }) as typeof fetch;
    try {
      await open(AT);
      for (const tries of [1, 2]) {
        await press('Withdraw');
        await toCode();
        await type(CODE, '123456');
        await words('We’re not sure it went through');
        expect(keys).toHaveLength(tries);
        await barButton('Done')!.press();
        await at(AT);
      }
      expect(keys[1]).toBe(keys[0]);
    } finally {
      globalThis.fetch = plain;
    }
  });
  test('they may not withdraw any more: said, with nothing to send', async () => {
    answer('POST', `${MONEY}/withdrawals/code`, () =>
      refusal('GIVING_WITHDRAW_NOT_ALLOWED', 403),
    );
    await open(SHEET);
    await field();
    await press('Continue');
    await words(
      'Only the owner, and HQ admins the owner allows, can withdraw.',
    );
    await barButton('Done')!.press();
    await at(AT);
  });
  test('hidden amounts stay hidden', async () => {
    writeAmountsHidden(true);
    await open(SHEET);
    await field();
    expect(wordsOn(screen)).not.toMatch(/₦[\d,]{4,}/);
    await fireEvent.press(await screen.findByRole('radio', { name: 'All' }));
    expect((await field()).props.value).toBe('₦••••');
  });
  test('Finance can’t, even by the address', async () => {
    await churchAs({ role: 'finance' });
    await open(SHEET);
    await words(/Only the owner, and HQ admins they choose, can withdraw/);
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
  test.each([
    [
      { state: 'paused', reason: 'switched_off' },
      'Withdrawals are paused for now',
    ],
    [{ state: 'setup_needed' }, 'Your account is still being set up'],
    [{ withdrawableMinor: '0', ledgerMinor: '0' }, 'Nothing to withdraw yet'],
  ])('%j: why not, and no amount', async (more, title) => {
    await quoted(more);
    await open(SHEET);
    await words(title);
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
  });
  test('a new bank waits: from when', async () => {
    const until = new Date(Date.now() + 20 * 3600_000).toISOString();
    answer('GET', `${MONEY}/quote`, () => ({
      data: { state: 'destination_pending', reason: 'new_bank', until },
    }));
    answer('GET', `${MONEY}/bank`, () => ({
      data: {
        bankName: 'Kuda Bank',
        last4: '6789',
        nameCheck: 'matched',
        heldUntil: until,
        settingUp: false,
      },
    }));
    await open(SHEET);
    await words(/Withdrawals start (today|tomorrow), \d\d:\d\d/);
  });
  test('it couldn’t be read: trying again', async () => {
    answer('GET', `${MONEY}/quote`, () => refusal('INTERNAL_ERROR', 500));
    await open(SHEET);
    await words('We can’t check your balance right now');
    forgetAnswers();
    await press('Try again');
    await field();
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
  const names = (accountName: string | null) =>
    answer('POST', `${MONEY}/bank/resolve`, () => ({
      data: accountName ? { resolved: true, accountName } : { resolved: false },
    }));
  const SAVED = {
    bankName: 'Kuda Bank',
    last4: '6789',
    nameCheck: 'matched',
    heldUntil: new Date(Date.now() + 24 * 3600_000).toISOString(),
    settingUp: false,
  };
  const toBankCode = async () => {
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await words(/GRACE CHAPEL LEKKI\s+Name on the account/);
    await press('Continue');
    await words('Enter the code to change your bank.');
  };
  test('changed with a code; then withdrawals wait', async () => {
    names('GRACE CHAPEL LEKKI');
    answer('POST', `${MONEY}/bank/code`, () => ({ data: { sent: true } }));
    const saves = answer('PUT', `${MONEY}/bank`, () => ({ data: SAVED }));
    await open(BANK);
    await words(/Bank\s+Zenith Bank\s+Account\s+••4821/);
    await words('Withdrawals wait 24 hours after a change.');
    await toBankCode();
    await type(CODE, '222222');
    await words(/Account\s+••6789/);
    await words(/Withdrawals start (today|tomorrow), /);
    expect(saves.mock.calls[0]![0].body).toMatchObject({
      bankCode: '50211',
      accountNumber: '0123456789',
      accountName: 'GRACE CHAPEL LEKKI',
      emailCode: '222222',
    });
  });
  test('a name that isn’t the organisation’s: said by the number, which starts again', async () => {
    names('SOMEONE ELSE');
    answer('POST', `${MONEY}/bank/code`, () => ({ data: { sent: true } }));
    answer('PUT', `${MONEY}/bank`, () => refusal('GIVING_BANK_NAME_MISMATCH'));
    await open(BANK);
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await words(/SOMEONE ELSE/);
    await press('Continue');
    await type(CODE, '222222');
    await words(/didn’t match your registered name/);
    expect(await screen.findByLabelText('Account number')).toHaveProp(
      'value',
      '',
    );
  });
  test('a wrong code is said, and the account stays', async () => {
    names('GRACE CHAPEL LEKKI');
    answer('POST', `${MONEY}/bank/code`, () => ({ data: { sent: true } }));
    answer('PUT', `${MONEY}/bank`, () => refusal('CODE_INVALID'));
    await open(BANK);
    await toBankCode();
    await type(CODE, '111111');
    await words(/code isn’t right|code/i);
    expect(pages().at(-1)).toBe('bank-code');
  });
  test('no name from the bank: it stops there', async () => {
    names(null);
    await open(BANK);
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await words(/couldn’t find a name for this account/);
    expect(await button('Continue')).toBeDisabled();
  });
  test('the name couldn’t be checked: said as that, and checked again', async () => {
    answer('POST', `${MONEY}/bank/resolve`, () =>
      refusal('INTERNAL_ERROR', 500),
    );
    await open(BANK);
    await press('Change bank account');
    await choose('Kuda');
    await type('Account number', '0123456789');
    await words('We couldn’t check the name just now. Please try again.');
    names('GRACE CHAPEL LEKKI');
    await press('Check again');
    await words(/GRACE CHAPEL LEKKI\s+Name on the account/);
  });
  test('none yet: adding one is the one thing to do', async () => {
    answer('GET', `${MONEY}/bank`, () => ({ data: null }));
    await open(BANK);
    await words('Where should gifts go?');
    await press('Choose bank');
    await choose('Kuda');
    await words('It must be in your registered name.');
  });
  test('only the owner changes it', async () => {
    await churchAs({ role: 'hq_admin' });
    await open(BANK);
    await words(/Zenith Bank/);
    await words('Only the owner can add or change the bank account.');
    expect(
      screen.queryByRole('button', { name: 'Change bank account' }),
    ).toBeNull();
  });
  test('not before TipMe has checked the organisation', async () => {
    await churchAs({ status: 'pending', verification: 'submitted' });
    await open(BANK);
    await words('Your bank comes after our check');
    expect(screen.queryByRole('button', { name: 'Choose bank' })).toBeNull();
  });
  test('it didn’t load', async () => {
    answer('GET', `${MONEY}/bank`, () => refusal('INTERNAL_ERROR', 500));
    await open(BANK);
    await button('Try again');
  });
  test('Withdraw leads to it, and starts again on the new one', async () => {
    names('GRACE CHAPEL LEKKI');
    answer('POST', `${MONEY}/bank/code`, () => ({ data: { sent: true } }));
    answer('PUT', `${MONEY}/bank`, () => ({ data: SAVED }));
    await open(SHEET);
    await field();
    await press(/^To/);
    await toBankCode();
    answer('GET', `${MONEY}/quote`, () => ({
      data: {
        state: 'destination_pending',
        reason: 'new_bank',
        until: SAVED.heldUntil,
      },
    }));
    await type(CODE, '222222');
    await words(/Withdrawals start (today|tomorrow), /);
    expect(screen.queryByLabelText(AMOUNT)).toBeNull();
    expect(pages()).toEqual(['main']);
  });
});

test('its Home leads to the bank while there is none', async () => {
  answer('GET', `${MONEY}/bank`, () => ({ data: null }));
  await open(AT);
  await link('Add your bank');
});
