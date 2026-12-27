import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { E2E_REDIS_URL, LANE } from './stack';

/** `PayoutBank` from `@tipme/contracts`, which the root test project doesn't depend on. */
export type PayoutBank = { code: string; name: string };

/**
 * A stand-in for the partner's bank list: real-style names, with the popular banks' codes. PalmPay
 * is left out on purpose, so its key must not show.
 */
export const BANKS: PayoutBank[] = [
  { code: '044', name: 'Access Bank' },
  { code: '023', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '999992', name: 'Paycom (OPay)' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '090001', name: 'LAPO Microfinance Bank' },
  { code: '070001', name: 'Abbey Mortgage Bank' },
  { code: '057', name: 'Zenith Bank' },
  { code: '50515', name: 'Moniepoint MFB' },
  { code: '50211', name: 'Kuda Microfinance Bank' },
];

/** Answers the card's bank list with `banks`, as get-paid.spec.ts stubs the destination. */
export async function standInBanks(page: Page, banks: PayoutBank[] = BANKS) {
  await page.route('**/v1/payout-banks', (route) =>
    route.fulfill({ json: { data: banks } }),
  );
}

/** Types `query` into the Bank combobox, moves to the option named `name` and presses Enter on it. */
export async function chooseBank(card: Locator, query: string, name: string) {
  const bank = card.getByRole('combobox', { name: 'Bank' });
  await bank.fill(query);
  const option = card.getByRole('option', { name, exact: true });
  const id = await option.getAttribute('id');
  await expect(async () => {
    if ((await bank.getAttribute('aria-activedescendant')) !== id)
      await bank.press('ArrowDown');
    await expect(bank).toHaveAttribute('aria-activedescendant', id ?? '', {
      timeout: 200,
    });
  }).toPass({ timeout: 5_000 });
  await bank.press('Enter');
  await expect(bank).toHaveValue(name);
}

/**
 * The name the pretend partner's bank holds for this account number (the mock's markResolvedName),
 * read by "Is this you?" and by TipMe's own name check on add. Set before each add: the name is per
 * number, for the whole lane, so a test never relies on a name another test left.
 */
export async function bankNameIs(accountNumber: string, name: string) {
  await withPartnerRedis((redis) =>
    redis.set(
      `mockprovider:${LANE.queuePrefix}:resolved-name:${accountNumber}`,
      name,
      'PX',
      3_600_000,
    ),
  );
}

/** The lane's Redis, where the pretend partner reads what a test scripts. */
export async function withPartnerRedis(
  task: (redis: {
    set(
      key: string,
      value: string,
      ...expiry: [string, number] | []
    ): Promise<unknown>;
  }) => Promise<unknown>,
) {
  // ioredis is the payments package's own dependency, as scripts/mock-pay.mjs loads it.
  const { Redis } = createRequire(
    join(__dirname, '../../packages/payments/package.json'),
  )('ioredis') as {
    Redis: new (url: string) => {
      set(
        key: string,
        value: string,
        ...expiry: [string, number] | []
      ): Promise<unknown>;
      disconnect(): void;
    };
  };
  const redis = new Redis(E2E_REDIS_URL);
  try {
    await task(redis);
  } finally {
    redis.disconnect();
  }
}

/**
 * An account number of this add's own, ending in `last4` (the ••6789 the screens show). The pretend
 * partner's names are per number and shared by every spec in the lane, and other specs read
 * 0123456789's default name (PRETEND ACCOUNT HOLDER) at the same time, so a scripted name never goes
 * on that one. Never ends 0000, which the pretend partner can't resolve.
 */
export const freshNumber = (last4 = '6789') =>
  `${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}${last4}`;
