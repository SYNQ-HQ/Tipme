import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { CollectBankController } from '../../apps/api/dist/profiles/collect-bank.controller.js';
import { PayoutDestinationController } from '../../apps/api/dist/profiles/payout-destination.controller.js';
import {
  beginPaymentAccountCreation,
  DEMO_PROFILES,
  getPayoutDestination,
  mailSealing,
  requestPayoutDestinationCode,
  seedDemoProfiles,
  updatePaymentAccountStatus,
} from '../../packages/database/dist/index.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import { BachsApiError } from '../../packages/payments/dist/index.js';
import { setSwitch } from './helpers.mjs';

// The bank account holder's name (owner, 13 Dec 2026): saved sealed when a person adds or changes a
// bank, from the bank's own answer (never the browser's), and read back only by its owner on their
// own bank routes. It never reaches a log. No partner is called: fakes answer.

const [, TOBI] = DEMO_PROFILES;
const sealing = mailSealing(Buffer.alloc(32, 7));
const SECRET = 'test-auth-code-secret-at-least-32-chars!';
const ACCOUNT = 'acct_tobi_holder';
const HOLDER = 'CHIDI EMEKA OKEKE';
const auth = { userId: TOBI.userId };
const config = {
  PAYMENT_PROVIDER: 'bachs-sandbox',
  WEB_ORIGIN: 'http://127.0.0.1:3000',
  AUTH_CODE_SECRET: SECRET,
};
// Built at run time, so no account-number-like literal sits in the source.
const accountNumber = (n) => `${'6'.repeat(8)}${String(n).padStart(2, '0')}`;
const partnerCache = { async invalidate() {} };

async function setUp(t) {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2`,
    [`tobi.${randomUUID().slice(0, 6)}@example.test`, TOBI.userId],
  );
  return database;
}

/** Tobi's partner account, set up for payouts, as a direct page has it. */
async function directAccount(database) {
  await beginPaymentAccountCreation(database.db, {
    profileId: TOBI.id,
    provider: 'bachs',
    environment: 'sandbox',
  });
  await updatePaymentAccountStatus(database.db, {
    sealing,
    profileId: TOBI.id,
    provider: 'bachs',
    environment: 'sandbox',
    providerAccountReference: ACCOUNT,
    status: 'ACTIVE',
    chargesEnabled: true,
    payoutsEnabled: false,
    feeCollector: 'platform',
    requirementsDue: [],
  });
  await database.pool.query(
    `UPDATE payment_accounts SET manual_payouts_at = now(),
       payout_capabilities_requested_at = now()`,
  );
}

/** A stand-in partner, recording what it was asked. Nothing here can reach a real origin. */
function fakePartner(overrides = {}) {
  const calls = [];
  const accounts = new Map();
  let n = 0;
  const account = (reference) => ({
    accountReference: reference,
    active: true,
    ngnCardCollectionStatus: 'active',
    bankTransferStatus: 'active',
    feeCollector: 'platform',
    requirementsDue: [],
    holdsLocalCurrency: true,
  });
  return {
    calls,
    name: 'bachs-sandbox',
    environment: 'sandbox',
    capabilities: { connectedAccounts: true },
    async listBanks() {
      return [{ code: '058', name: 'Guaranty Trust Bank' }];
    },
    async resolveBankAccount({ accountNumber: number }) {
      calls.push(['resolve', number.slice(-4)]);
      return { accountName: HOLDER };
    },
    async addPayoutDestination(reference, input) {
      calls.push(['add', reference]);
      return {
        destinationRef: `dest_${reference}_${input.accountNumber.slice(-4)}`,
        usable: true,
        status: 'usable',
      };
    },
    async payoutDestinationStatus() {
      return 'usable';
    },
    async createReceiveOnlyPersonAccount(input) {
      n += 1;
      const reference = `acct_collect_${n}`;
      accounts.set(reference, input.legalName);
      await input.onCreated?.(reference);
      return account(reference);
    },
    async nameReceiveOnlyPerson(input) {
      return account(input.accountReference);
    },
    async holdLocalCurrency(reference) {
      return account(reference);
    },
    async getRecipientAccount(reference) {
      return account(reference);
    },
    async payoutCapability() {
      return { status: 'active', requirementsDue: [] };
    },
    async requestPayoutCapabilities() {},
    async setManualPayouts() {},
    async listAccountTransfers() {
      return [];
    },
    ...overrides,
  };
}

const loggerInto = (logs) => ({
  info: (entry) => logs.push(entry),
  warn: (entry) => logs.push(entry),
  error: (entry) => logs.push(entry),
});

const direct = (database, provider, logs) =>
  new PayoutDestinationController(
    config,
    { db: database.db },
    provider,
    loggerInto(logs),
    sealing,
    partnerCache,
  );

const collecting = (database, provider, logs) =>
  new CollectBankController(
    config,
    { db: database.db },
    provider,
    loggerInto(logs),
    sealing,
    partnerCache,
  );

async function freshCode(database, number = accountNumber(1)) {
  await database.pool.query(`DELETE FROM email_codes`);
  const { status } = await requestPayoutDestinationCode(database.db, sealing, {
    userId: TOBI.userId,
    secret: SECRET,
    bank: {
      owner: 'me',
      bankCode: '058',
      accountNumber: number,
      bankName: 'Guaranty Trust Bank',
    },
  });
  assert.equal(status, 'sent');
  const mails = await queuedMail(database.db, sealing, { limit: 50 });
  return mails.find((mail) => mail.type === 'payout_destination_code').data
    .code;
}

const sealedNames = async (database) =>
  (
    await database.pool.query(
      `SELECT account_name_sealed FROM payout_destinations WHERE profile_id = $1`,
      [TOBI.id],
    )
  ).rows.map((row) => row.account_name_sealed);

test("a direct page's bank keeps the bank's holder name, not the browser's, for its owner", async (t) => {
  const database = await setUp(t);
  await directAccount(database);
  const provider = fakePartner();
  const logs = [];
  const controller = direct(database, provider, logs);
  const { data: saved } = await controller.update(auth, {
    bankCode: '058',
    accountNumber: accountNumber(1),
    // Whatever the browser sends, the name kept is the bank's own.
    accountName: 'SOMEBODY TYPED THIS',
    emailCode: await freshCode(database),
  });
  assert.deepEqual(saved, {
    status: 'usable',
    bankName: 'Guaranty Trust Bank',
    last4: accountNumber(1).slice(-4),
    accountName: HOLDER,
  });
  assert.deepEqual(
    provider.calls.filter(([what]) => what === 'resolve'),
    [['resolve', accountNumber(1).slice(-4)]],
  );
  const { data } = await controller.current(auth);
  assert.equal(data.destination.accountName, HOLDER);
  const [sealed] = await sealedNames(database);
  assert.ok(sealed && !sealed.includes('OKEKE'));

  // The shared read every other route uses (business, webhooks, staff) carries no holder name.
  const shared = await getPayoutDestination(database.db, {
    profileId: TOBI.id,
    provider: 'bachs',
  });
  assert.ok(!JSON.stringify(shared).includes('OKEKE'));
  // Nor does any log line.
  const logged = JSON.stringify(logs);
  assert.ok(!logged.includes('OKEKE'));
  assert.ok(!logged.includes('SOMEBODY'));
});

test('a direct bank still saves when the bank gives no name, or the lookup fails', async (t) => {
  const database = await setUp(t);
  await directAccount(database);
  const logs = [];
  const nameless = direct(
    database,
    fakePartner({ resolveBankAccount: async () => null }),
    logs,
  );
  const first = await nameless.update(auth, {
    bankCode: '058',
    accountNumber: accountNumber(1),
    accountName: 'TOBI ADEYEMI',
    emailCode: await freshCode(database),
  });
  assert.equal(first.data.status, 'usable');
  assert.equal(first.data.accountName, null);

  const down = direct(
    database,
    fakePartner({
      resolveBankAccount: async () => {
        throw new BachsApiError(500);
      },
    }),
    logs,
  );
  const second = await down.update(auth, {
    bankCode: '058',
    accountNumber: accountNumber(2),
    accountName: 'TOBI ADEYEMI',
    emailCode: await freshCode(database, accountNumber(2)),
  });
  assert.equal(second.data.status, 'usable');
  assert.equal(second.data.accountName, null);
  assert.deepEqual(await sealedNames(database), [null, null]);
  assert.ok(
    logs.some(
      (entry) =>
        entry.event === 'payout_destination.provider_failed' &&
        entry.step === 'account_name',
    ),
  );
});

test('a You collect bank keeps the name the bank resolved, read back only on their own status', async (t) => {
  const database = await setUp(t);
  await setSwitch(database.pool, 'you_collect', true);
  await database.pool.query(
    `UPDATE profiles SET collection_mode = 'collect', created_at = now() - interval '60 days'
      WHERE id = $1`,
    [TOBI.id],
  );
  const provider = fakePartner();
  const logs = [];
  const controller = collecting(database, provider, logs);
  await controller.add(auth, {
    legalName: { first: 'Chidi', last: 'Okeke' },
    bankCode: '058',
    accountNumber: accountNumber(1),
    confirmed: true,
    emailCode: await freshCode(database),
  });
  const { data } = await controller.status(auth);
  assert.equal(data.bank.accountName, HOLDER);
  assert.equal(data.bank.bankName, 'Guaranty Trust Bank');
  const [sealed] = await sealedNames(database);
  assert.ok(sealed && !sealed.includes('OKEKE'));
  assert.ok(!JSON.stringify(logs).includes('OKEKE'));
});

// Review M1: the lookup sits after the email code is spent, so it is short and never fails the add.
test('a slow or rate-limited lookup skips the name and never fails the bank change', async (t) => {
  const database = await setUp(t);
  await directAccount(database);
  const logs = [];
  const slow = direct(
    database,
    fakePartner({ resolveBankAccount: () => new Promise(() => {}) }),
    logs,
  );
  slow.holderNameTimeoutMs = 50;
  const started = Date.now();
  const first = await slow.update(auth, {
    bankCode: '058',
    accountNumber: accountNumber(1),
    accountName: 'TOBI ADEYEMI',
    emailCode: await freshCode(database),
  });
  assert.ok(Date.now() - started < 2_000);
  assert.equal(first.data.status, 'usable');
  assert.equal(first.data.accountName, null);

  const limited = direct(
    database,
    fakePartner({
      resolveBankAccount: async () => {
        throw new BachsApiError(429);
      },
    }),
    logs,
  );
  const second = await limited.update(auth, {
    bankCode: '058',
    accountNumber: accountNumber(2),
    accountName: 'TOBI ADEYEMI',
    emailCode: await freshCode(database, accountNumber(2)),
  });
  assert.equal(second.data.status, 'usable');
  assert.equal(second.data.accountName, null);
  assert.deepEqual(await sealedNames(database), [null, null]);
  const skipped = logs.filter(
    (entry) =>
      entry.event === 'payout_destination.provider_failed' &&
      entry.step === 'account_name',
  );
  assert.deepEqual(
    skipped.map((entry) => entry.error),
    ['TimeoutError', 'BachsApiError'],
  );
});

test("the 3-second lookup limit is the controller's default", async (t) => {
  const database = await setUp(t);
  assert.equal(direct(database, fakePartner(), []).holderNameTimeoutMs, 3_000);
});
