import {
  isEasyWithdrawalPin,
  WITHDRAWAL_PIN_RESET_WAIT_MS,
  WITHDRAWAL_PIN_TRIES,
  type WithdrawalRow,
} from '@tipme/contracts';
import { say } from '~/ui/toast';
import type { DemoAnswer, DemoPart } from '../answer';
import { arrivedNetMinor, arrivedRow } from '../arriving';
import recorded from '../data/me.json';
import { onRecord } from './tips';

const FEE_MINOR = 5_000n;
/** How long a pretend transfer takes to land. */
const LANDS_AFTER_MS = 60_000;
const BANKS = [
  ['044', 'Access Bank'],
  ['050', 'Ecobank'],
  ['070', 'Fidelity Bank'],
  ['011', 'First Bank of Nigeria'],
  ['058', 'Guaranty Trust Bank'],
  ['50211', 'Kuda'],
  ['50515', 'Moniepoint'],
  ['999992', 'OPay'],
  ['999991', 'PalmPay'],
  ['232', 'Sterling Bank'],
  ['033', 'United Bank for Africa'],
  ['035', 'Wema Bank'],
  ['057', 'Zenith Bank'],
  ['50823', 'Example Microfinance Bank'],
].map(([code = '', name = '']) => ({ code, name }));

type Bank = { bankName: string; last4: string };
const FRESH = {
  bank: { bankName: 'Pretend bank', last4: '0000' },
  out: [] as { id: string; at: number; sentMinor: bigint; bank: Bank }[],
  takenMinor: 0n,
  pin: null as string | null,
  wrong: 0,
  /** When withdrawals open again after a new PIN, or 0. */
  opens: 0,
};
let now = { ...FRESH };

const availableMinor = () =>
  BigInt(recorded['/v1/me/dashboard'].data.availableMinor) +
  arrivedNetMinor() -
  now.takenMinor;
const locked = () => now.wrong >= WITHDRAWAL_PIN_TRIES;
const waits = () => now.opens > Date.now();
const pinState = () => ({
  required: true,
  set: now.pin !== null,
  locked: locked(),
  triesLeft: WITHDRAWAL_PIN_TRIES - now.wrong,
  withdrawalsFrom: waits() ? onRecord(now.opens) : null,
  resetFrom: null,
});
const list = () =>
  now.out.map((one): WithdrawalRow => {
    const landed = Date.now() - one.at > LANDS_AFTER_MS;
    return {
      payoutId: one.id,
      requestedAt: onRecord(one.at),
      paidAt: landed ? onRecord(one.at + LANDS_AFTER_MS) : null,
      currency: 'NGN',
      amountMinor: String(one.sentMinor),
      state: landed ? 'sent' : 'processing',
      bank: one.bank,
      parts: null,
    };
  });
const refuse = (status: number, code: string, more = {}): DemoAnswer => ({
  status,
  error: { code, ...more },
});

function send(body: Record<string, unknown>): DemoAnswer {
  if (now.pin === null) return refuse(409, 'WITHDRAWAL_PIN_NOT_SET');
  if (locked()) return refuse(409, 'WITHDRAWAL_PIN_LOCKED');
  if (waits())
    return refuse(409, 'WITHDRAWAL_PIN_WAIT', {
      availableFrom: onRecord(now.opens),
    });
  if (typeof body.pin !== 'string')
    return refuse(409, 'WITHDRAWAL_PIN_REQUIRED');
  if (body.pin !== now.pin) {
    now.wrong += 1;
    return locked()
      ? refuse(409, 'WITHDRAWAL_PIN_LOCKED')
      : refuse(400, 'WITHDRAWAL_PIN_WRONG', {
          triesLeft: WITHDRAWAL_PIN_TRIES - now.wrong,
        });
  }
  const amount = BigInt(String(body.amountMinor));
  if (amount > availableMinor()) return refuse(409, 'INSUFFICIENT_FUNDS');
  const id = `01a2afd1-0000-7000-8000-${String(now.out.length + 1).padStart(12, '0')}`;
  now = {
    ...now,
    wrong: 0,
    takenMinor: now.takenMinor + amount,
    out: [
      { id, at: Date.now(), sentMinor: amount - FEE_MINOR, bank: now.bank },
      ...now.out,
    ],
  };
  return {
    data: { payoutId: id, status: 'requested', groupId: null, parts: [] },
  };
}

/** The demo sends no email, so it says what to type instead. */
const code = (): DemoAnswer => {
  say('In the demo, any 6 digits work as the code.');
  return { data: { sent: true } };
};

/** Withdraw: the balance, the PIN, sending, what was sent, and the bank account it goes to. */
export const withdraw: DemoPart = {
  routes: [
    [
      'GET',
      /^\/v1\/me\/dashboard$/,
      () => {
        const { data } = recorded['/v1/me/dashboard'];
        const more = (minor: string) =>
          String(BigInt(minor) + arrivedNetMinor());
        return {
          data: {
            ...data,
            availableMinor: String(availableMinor()),
            today: more(data.today),
            thisWeek: more(data.thisWeek),
            last7Days: data.last7Days.map((day, i, all) =>
              i === all.length - 1
                ? { ...day, netMinor: more(day.netMinor) }
                : day,
            ),
          },
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/withdrawal-quote$/,
      () => {
        const ready = String(availableMinor());
        return {
          data: {
            ...recorded['/v1/me/withdrawal-quote'].data,
            withdrawableMinor: ready,
            ledgerMinor: ready,
            capsMinor: [ready],
            destination: now.bank,
          },
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/activity$/,
      () => {
        const came = arrivedRow();
        return {
          data: [
            ...list().map((row) => ({
              kind: 'withdrawal',
              id: row.payoutId,
              at: row.requestedAt,
              amountMinor: row.amountMinor,
              state: row.state,
              supporterLabel: null,
              bank: row.bank,
            })),
            ...(came
              ? [
                  {
                    kind: 'tip',
                    id: came.tipId,
                    at: onRecord(came.at),
                    amountMinor: came.netMinor,
                    state: came.state,
                    supporterLabel: came.supporterLabel,
                    bank: null,
                  },
                ]
              : []),
            ...recorded['/v1/me/activity'].data,
          ],
        };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/withdrawals$/,
      () => ({ data: { items: list(), nextCursor: null } }),
    ],
    ['POST', /^\/v1\/me\/withdrawals$/, ({ body }) => send(body)],
    ['GET', /^\/v1\/me\/withdrawal-pin$/, () => ({ data: pinState() })],
    [
      'POST',
      /^\/v1\/me\/(withdrawal-pin|payout-destination)\/code$/,
      () => code(),
    ],
    [
      'PUT',
      /^\/v1\/me\/withdrawal-pin$/,
      ({ body }) => {
        const pin = String(body.pin);
        if (isEasyWithdrawalPin(pin))
          return refuse(400, 'WITHDRAWAL_PIN_TOO_EASY');
        now = {
          ...now,
          // A first PIN opens withdrawals at once; a new one waits a day.
          opens:
            now.pin === null ? 0 : Date.now() + WITHDRAWAL_PIN_RESET_WAIT_MS,
          pin,
          wrong: 0,
        };
        return { data: pinState() };
      },
    ],
    ['GET', /^\/v1\/payout-banks$/, () => ({ data: BANKS })],
    [
      'GET',
      /^\/v1\/me\/payout-destination$/,
      () => ({
        data: {
          destination: {
            ...now.bank,
            status: 'usable',
            accountName: recorded['/v1/me/profile'].data.displayName,
          },
          bankChangesFrom: null,
        },
      }),
    ],
    [
      'POST',
      /^\/v1\/me\/payout-destination\/resolve$/,
      () => ({
        data: {
          resolved: true,
          accountName: recorded['/v1/me/profile'].data.displayName,
        },
      }),
    ],
    [
      'PUT',
      /^\/v1\/me\/payout-destination$/,
      ({ body }) => {
        const bank = {
          bankName:
            BANKS.find((one) => one.code === body.bankCode)?.name ??
            'Your bank',
          last4: String(body.accountNumber).slice(-4),
        };
        now = { ...now, bank };
        return { data: { ...bank, status: 'usable' } };
      },
    ],
  ],
  reset: () => {
    now = { ...FRESH };
  },
};
