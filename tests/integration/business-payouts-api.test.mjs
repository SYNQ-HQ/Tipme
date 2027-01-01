import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  markAttemptInitiated,
  recordProviderEvent,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedAgreement,
  seedBusiness,
  seedManager,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  BankCurrencyError,
  createMockProvider,
} from '../../packages/payments/dist/index.js';
import { PAYOUT_PROVIDERS_TOKEN } from '../../apps/api/dist/checkout/payment-provider.provider.js';
import {
  REDIS_URL,
  AUTH_CODE_SECRET,
  Redis,
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
  uniquePrefix,
} from './helpers.mjs';

// Business release 2, PR R2-B: a business's balance, bank and withdrawals over HTTP. Owners only;
// anyone else reads 404 as for an unknown business. Pretend payouts only.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const GROSS = 4000000n;
const BPS = 5000;
let database;
let stack;
let ada;
let tobi;
let shared;
let share;

const q = (sql, params) => database.pool.query(sql, params).then((r) => r.rows);

/** A paid tip to Tobi at the business, with its share fixed at intent time. */
async function paidSharedTip() {
  const { db } = database;
  const quote = await createQuote(db, {
    handle: 'tobi',
    tipMinor: GROSS,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
    businessMemberId: shared.memberId,
  });
  const [{ net }] = await q(
    `SELECT q.recipient_net_minor::text AS net FROM tips t JOIN payment_intents i ON i.id = t.intent_id
       JOIN tip_quotes q ON q.id = i.quote_id WHERE t.id = $1`,
    [intent.tipId],
  );
  const part = (BigInt(net) * BigInt(BPS)) / 10000n;
  await q(
    `INSERT INTO tip_business_shares (tip_id, agreement_id, business_id, business_bps, share_minor)
     VALUES ($1, $2, $3, $4, $5)`,
    [intent.tipId, shared.agreementId, shared.businessId, BPS, part.toString()],
  );
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: GROSS,
    currency: 'NGN',
    providerFeeMinor: 6000n,
    signatureVerified: true,
    payload: {},
  });
  return part;
}

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      BUSINESS_ENABLED: 'true',
      BUSINESS_SHARES_ENABLED: 'true',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  const { businessId, locations } = await seedBusiness(database);
  const { memberId } = await seedMember(database, {
    locationId: locations[0].id,
    profileId: TOBI.id,
  });
  const { agreementId } = await seedAgreement(database, {
    memberId,
    businessBps: BPS,
  });
  // Tobi also runs the location: a manager, but not an owner.
  await seedManager(database, {
    businessId,
    userId: TOBI.userId,
    locationId: locations[0].id,
  });
  shared = { businessId, memberId, agreementId };
  share = await paidSharedTip();
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const call = async (method, path, { cookie, body, headers } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: headers ?? browserHeaders(cookie),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() };
};
const base = () => `/v1/me/businesses/${shared.businessId}`;

/** Sets the name the pretend bank holds for an account number. */
async function nameAtBank(accountNumber, name) {
  const redis = new Redis(REDIS_URL);
  try {
    await createMockProvider({ redis, prefix: stack.prefix }).markResolvedName(
      accountNumber,
      name,
    );
  } finally {
    await redis.quit();
  }
}

/** Asks for a code and answers it: the newest one in Ada's inbox. */
async function bankCode(at, bank) {
  await q('DELETE FROM email_codes');
  const inbox = async () =>
    (await (await fetch(`${stack.api}/v1/dev/inbox`)).json()).data.filter(
      (mail) => mail.subject?.toLowerCase().includes('bank account'),
    );
  const seen = new Set((await inbox()).map((mail) => mail.body));
  const asked = await call('POST', `${at}/payout-destination/code`, {
    cookie: ada.cookie,
    body: bank,
  });
  assert.equal(asked.status, 202);
  for (let i = 0; i < 100; i++) {
    const mail = (await inbox()).find(
      (m) => !seen.has(m.body) && /\b\d{6}\b/.test(m.body),
    );
    if (mail) return /\b(\d{6})\b/.exec(mail.body)[1];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no code arrived');
}

/** Ada saves a bank for a business, claiming a name the server must not believe. */
const saveBank = async (at, accountNumber) =>
  call('PUT', `${at}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: '058',
      accountNumber,
      accountName: 'THE YELLOW CHILLI',
      emailCode: await bankCode(at, { bankCode: '058', accountNumber }),
    },
  });

test('without a session every route is 401', async () => {
  for (const [method, path] of [
    ['GET', '/balance'],
    ['GET', '/withdrawal-quote'],
    ['GET', '/payout-destination'],
    ['GET', '/withdrawals'],
    ['POST', '/withdrawals'],
  ])
    assert.equal((await call(method, `${base()}${path}`)).status, 401, path);
});

test('an owner reads the business balance from its share lines', async () => {
  const { status, body } = await call('GET', `${base()}/balance`, {
    cookie: ada.cookie,
  });
  assert.equal(status, 200);
  assert.deepEqual(body.data, {
    businessId: shared.businessId,
    currency: 'NGN',
    balanceMinor: share.toString(),
    canWithdraw: true,
    // Option B: the paid share waits to move to the business's own account (the pretend partner
    // needs no account of its own), and a business withdraws at least the minimum tip (₦2,000).
    onTheWayMinor: share.toString(),
    heldBackMinor: '0',
    minWithdrawalMinor: '200000',
    payoutAccount: 'not_needed',
  });
  const quote = await call('GET', `${base()}/withdrawal-quote`, {
    cookie: ada.cookie,
  });
  assert.equal(quote.status, 200);
  assert.equal(quote.body.data.state, 'ready');
  assert.equal(quote.body.data.ledgerMinor, share.toString());
  assert.equal(quote.body.data.inReview, false);
  // Owner, 28 Dec 2026: ₦2,000,000 a day, and none of it used yet.
  assert.deepEqual(quote.body.data.dailyLimit, {
    limitMinor: '200000000',
    leftMinor: '200000000',
  });
});

test('once today’s limit is used, the quote says so and a request is refused with the limit', async () => {
  const id = randomUUID();
  await q(
    `INSERT INTO payouts (id, business_id, currency, amount_minor, status, idempotency_key,
       request_fingerprint)
     VALUES ($1, $2, 'NGN', 200000000, 'PAID', $3, 'fp')`,
    [id, shared.businessId, randomUUID()],
  );
  try {
    const quote = await call('GET', `${base()}/withdrawal-quote`, {
      cookie: ada.cookie,
    });
    assert.equal(quote.body.data.withdrawableMinor, '0');
    assert.deepEqual(quote.body.data.dailyLimit, {
      limitMinor: '200000000',
      leftMinor: '0',
    });
    const refused = await call('POST', `${base()}/withdrawals`, {
      cookie: ada.cookie,
      body: { amountMinor: '500000' },
      headers: {
        ...browserHeaders(ada.cookie),
        'idempotency-key': randomUUID(),
      },
    });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal(refused.body.error.code, 'BUSINESS_DAILY_LIMIT');
    assert.match(refused.body.error.message, /up to NGN 2,000,000 a day/);
  } finally {
    await q(`DELETE FROM payouts WHERE id = $1`, [id]);
  }
});

test('a location manager, or someone else, sees nothing of the money: 404', async () => {
  for (const [method, path, body] of [
    ['GET', '/balance'],
    ['GET', '/withdrawal-quote'],
    ['GET', '/payout-destination'],
    [
      'POST',
      '/payout-destination/code',
      { bankCode: '058', accountNumber: '0123456789' },
    ],
    ['GET', '/withdrawals'],
    ['POST', '/withdrawals', { amountMinor: '500000' }],
  ]) {
    const response = await call(method, `${base()}${path}`, {
      cookie: tobi.cookie,
      body,
      headers: {
        ...browserHeaders(tobi.cookie),
        'idempotency-key': randomUUID(),
      },
    });
    assert.equal(response.status, 404, path);
    assert.equal(response.body.error.code, 'BUSINESS_NOT_FOUND', path);
  }
  const unknown = await call(
    'GET',
    `/v1/me/businesses/${randomUUID()}/balance`,
    { cookie: ada.cookie },
  );
  assert.equal(unknown.status, 404);
  assert.equal(
    (
      await q('SELECT id FROM payouts WHERE business_id = $1', [
        shared.businessId,
      ])
    ).length,
    0,
  );
});

test('an owner withdraws: CSRF and a key are required, a retry replays, too much is refused', async () => {
  const path = `${base()}/withdrawals`;
  const body = { amountMinor: '500000' };
  const noCsrf = await call('POST', path, {
    body,
    headers: {
      'content-type': 'application/json',
      cookie: ada.cookie,
      'idempotency-key': randomUUID(),
    },
  });
  assert.equal(noCsrf.status, 403);
  const noKey = await call('POST', path, { cookie: ada.cookie, body });
  assert.equal(noKey.status, 400);
  const key = randomUUID();
  const headers = { ...browserHeaders(ada.cookie), 'idempotency-key': key };
  const first = await call('POST', path, { body, headers });
  assert.equal(first.status, 201);
  assert.equal(first.body.data.status, 'REQUESTED');
  const again = await call('POST', path, { body, headers });
  assert.equal(again.body.data.payoutId, first.body.data.payoutId);
  const [row] = await q(
    `SELECT business_id, profile_id, amount_minor::text AS amount, user_fee_minor::text AS fee
       FROM payouts WHERE id = $1`,
    [first.body.data.payoutId],
  );
  // The business pays the ₦50 transfer fee from the amount (owner, 12 Nov 2026).
  assert.deepEqual(row, {
    business_id: shared.businessId,
    profile_id: null,
    amount: '495000',
    fee: '5000',
  });
  // It is on the list of them, as what reaches the bank.
  const list = await call('GET', `${path}?limit=1`, { cookie: ada.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.nextCursor, null);
  assert.deepEqual(
    list.body.data.items.map((one) => [one.payoutId, one.amountMinor]),
    [[first.body.data.payoutId, '495000']],
  );
  // Owner, 14 Nov 2026: a business withdraws at least the minimum tip (₦2,000), or everything.
  const tooSmall = await call('POST', path, {
    body: { amountMinor: '199999' },
    headers: { ...browserHeaders(ada.cookie), 'idempotency-key': randomUUID() },
  });
  assert.equal(tooSmall.body.error.code, 'WITHDRAWAL_TOO_SMALL');
  // The words come from the fee policy, not a typed number.
  assert.equal(
    tooSmall.body.error.message,
    'The smallest withdrawal is NGN 2,000.',
  );
  const smallest = await call('POST', path, {
    body: { amountMinor: '200000' },
    headers: { ...browserHeaders(ada.cookie), 'idempotency-key': randomUUID() },
  });
  assert.equal(smallest.status, 201);
  const tooMuch = await call('POST', path, {
    body: { amountMinor: share.toString() },
    headers: { ...browserHeaders(ada.cookie), 'idempotency-key': randomUUID() },
  });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.error.code, 'INSUFFICIENT_BALANCE');
  // Tobi's own balance never held the business's share.
  const mine = await call('GET', '/v1/me/dashboard', { cookie: tobi.cookie });
  assert.equal(mine.status, 200);
  const [{ net }] = await q(
    `SELECT sum(q.recipient_net_minor)::text AS net FROM tips t JOIN payment_intents i ON i.id = t.intent_id
       JOIN tip_quotes q ON q.id = i.quote_id WHERE t.profile_id = $1 AND t.status = 'SUCCEEDED'`,
    [TOBI.id],
  );
  assert.equal(mine.body.data.availableMinor, (BigInt(net) - share).toString());
});

test("an owner sets the business's bank with a code sent to their own address", async () => {
  const email = `a@${uniquePrefix()}.example`;
  await q(
    'UPDATE users SET email = $1, email_verified_at = now() WHERE id = $2',
    [email, ADA.userId],
  );
  const [local, domain] = email.split('@');
  const hint = `${local[0]}•••@${domain}`;
  const nextCode = async () => {
    for (let i = 0; i < 100; i++) {
      const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
      const mail = data.find(
        (m) =>
          m.to === hint && m.subject?.toLowerCase().includes('bank account'),
      );
      if (mail) return /\b(\d{6})\b/.exec(mail.body)[1];
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('no code arrived');
  };
  await nameAtBank('0123456789', 'THE YELLOW CHILLI LTD');
  const banks = await call('GET', '/v1/payout-banks', { cookie: ada.cookie });
  const [bank] = banks.body.data;
  const resolved = await call('POST', `${base()}/payout-destination/resolve`, {
    cookie: ada.cookie,
    body: { bankCode: bank.code, accountNumber: '0123456789' },
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.data.resolved, true);
  assert.equal(
    (
      await call('POST', `${base()}/payout-destination/code`, {
        cookie: ada.cookie,
        body: { bankCode: bank.code, accountNumber: '0123456789' },
      })
    ).status,
    202,
  );
  const wrong = await call('PUT', `${base()}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: bank.code,
      accountNumber: '0123456789',
      accountName: 'PRETEND ACCOUNT HOLDER',
      emailCode: '000000',
    },
  });
  assert.equal(wrong.status, 400);
  // The wrong code spent nothing but itself; the real one still works.
  const put = await call('PUT', `${base()}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: bank.code,
      accountNumber: '0123456789',
      accountName: 'PRETEND ACCOUNT HOLDER',
      emailCode: await nextCode(),
    },
  });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.deepEqual(put.body.data, {
    status: 'usable',
    bankName: bank.name,
    last4: '6789',
  });
  const read = await call('GET', `${base()}/payout-destination`, {
    cookie: ada.cookie,
  });
  assert.deepEqual(read.body.data.destination, put.body.data);
  // Spec 2026-12-05 §4.5: a business's bank is never hashed (only pages take part in the same-bank
  // check).
  assert.deepEqual(
    await q(
      'SELECT account_hash FROM payout_destinations WHERE business_id IS NOT NULL',
    ),
    [{ account_hash: null }],
  );
  // Ada's own page has no bank from this.
  assert.equal(
    (
      await q('SELECT id FROM payout_destinations WHERE profile_id = $1', [
        ADA.id,
      ])
    ).length,
    0,
  );
  const quote = await call('GET', `${base()}/withdrawal-quote`, {
    cookie: ada.cookie,
  });
  assert.deepEqual(quote.body.data.destination, {
    bankName: bank.name,
    last4: '6789',
  });
});

// Option B, R2-C2 over HTTP: the quote at the business tells the split before paying, the intent
// fixes exactly that share, and the staff member sees what they shared. The business never does.
test('a quote at the business shows the split; the intent fixes that share; staff see their own', async () => {
  const quote = await fetch(`${stack.api}/v1/tip-quotes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      handle: 'tobi',
      amountMinor: GROSS.toString(),
      currency: 'NGN',
      businessMemberId: shared.memberId,
    }),
  }).then((r) => r.json());
  assert.deepEqual(quote.data.share, {
    personKeepsPercent: 50,
    businessPercent: 50,
    businessName: 'The Yellow Chilli',
  });
  // Without the membership (Tobi's own page) there is nothing to tell.
  const own = await fetch(`${stack.api}/v1/tip-quotes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      handle: 'tobi',
      amountMinor: GROSS.toString(),
      currency: 'NGN',
    }),
  }).then((r) => r.json());
  assert.equal(own.data.share, undefined);

  const intent = await fetch(`${stack.api}/v1/tip-intents`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({
      quoteId: quote.data.quoteId,
      businessMemberId: shared.memberId,
    }),
  });
  assert.equal(intent.status, 201);
  const { data } = await intent.json();
  const [row] = await q(
    'SELECT share_minor::text AS share FROM tip_business_shares WHERE tip_id = $1',
    [data.tipId],
  );
  assert.equal(
    row.share,
    ((BigInt(quote.data.recipientNetMinor) * 5000n) / 10000n).toString(),
  );

  // The paid tip from the start is Tobi's; this one isn't paid, so it isn't counted.
  const mine = await call('GET', '/v1/me/work/shared', { cookie: tobi.cookie });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body.data, [
    {
      memberId: shared.memberId,
      businessName: 'The Yellow Chilli',
      monthMinor: share.toString(),
      monthTips: 1,
      totalMinor: share.toString(),
    },
  ]);
  // Ada (the owner) works nowhere: her own list is empty.
  const theirs = await call('GET', '/v1/me/work/shared', {
    cookie: ada.cookie,
  });
  assert.deepEqual(theirs.body.data, []);
});

test('with the pretend partner a business needs no payout account of its own', async () => {
  const answer = await call('POST', `${base()}/payout-account`, {
    cookie: ada.cookie,
    body: {},
  });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.data, { payoutAccount: 'not_needed' });
  // A location manager reads it as an unknown business, as every money route.
  const manager = await call('POST', `${base()}/payout-account`, {
    cookie: tobi.cookie,
    body: {},
  });
  assert.equal(manager.status, 404);
});

// Per-provider balances, Task 8 (spec §6): a business's bank change is registered at every provider
// in its set, as a person's is. A local connected-account stand-in joins the configured set; the
// business holds a receive-only account there. Nothing reaches a real partner.
test("changing bank registers it at every connected provider in the owner's set (business)", async (t) => {
  const adds = [];
  stack.app.get(PAYOUT_PROVIDERS_TOKEN).withdrawOnly.push({
    name: 'bachs-sandbox',
    capabilities: { connectedAccounts: true },
    async payoutCapability() {
      return { status: 'active', requirementsDue: [] };
    },
    // Task 9: it holds all of the business's money once its bank is registered.
    async payoutBalance() {
      return { availableMinor: 100_000_000_000n };
    },
    async quotePayoutFee() {
      return { feeMinor: 5000n, exact: true };
    },
    async addPayoutDestination(reference, input) {
      adds.push({ reference, bankCode: input.bankCode });
      return {
        destinationRef: `dest_${reference}_${input.accountNumber.slice(-4)}`,
        usable: true,
        status: 'usable',
      };
    },
    async payoutDestinationStatus() {
      return 'usable';
    },
  });
  await q(
    `INSERT INTO payment_accounts (id, business_id, provider, environment, provider_account_reference,
       status, payouts_enabled, manual_payouts_at, receive_only)
     VALUES ($1, $2, 'bachs', 'sandbox', 'acct_biz_stand_in', 'ACTIVE', true, now(), true)`,
    [randomUUID(), shared.businessId],
  );
  // Task 9 (spec §6): the active pretend provider holds none of it, and the stand-in has no bank
  // yet, so the quote asks for the bank details again.
  await paidSharedTip();
  const redis = new Redis(REDIS_URL);
  // Closed even when an assertion fails first: left open, it keeps this file running for ever.
  t.after(() => redis.quit());
  const active = createMockProvider({ redis, prefix: stack.prefix });
  await active.markPayoutBalance(shared.businessId, 0n);
  const quoteNow = async () =>
    (await call('GET', `${base()}/withdrawal-quote`, { cookie: ada.cookie }))
      .body.data;
  const asking = await quoteNow();
  assert.equal(asking.state, 'ready');
  assert.notEqual(asking.ledgerMinor, '0');
  assert.equal(asking.bankDetailsNeeded, true);
  await nameAtBank('0123456790', 'THE YELLOW CHILLI LTD');
  const code = await bankCode(base(), {
    bankCode: '101',
    accountNumber: '0123456790',
  });
  // The email names the account and the business, and the code saves no other account.
  const mail = (
    await (await fetch(`${stack.api}/v1/dev/inbox`)).json()
  ).data.find((m) => m.body.includes(code));
  assert.match(mail.body, /account ending 6790/);
  const other = await call('PUT', `${base()}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: '058',
      accountNumber: '0123456790',
      accountName: 'PRETEND ACCOUNT HOLDER',
      emailCode: code,
    },
  });
  assert.equal(other.status, 400, JSON.stringify(other.body));
  assert.equal(other.body.error.code, 'CODE_INVALID');
  const put = await call('PUT', `${base()}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: '101',
      accountNumber: '0123456790',
      accountName: 'PRETEND ACCOUNT HOLDER',
      emailCode: code,
    },
  });
  assert.equal(put.status, 200, JSON.stringify(put.body));
  assert.equal(put.body.data.last4, '6790');
  assert.deepEqual(
    await q(
      `SELECT provider, bank_code, account_last4 FROM payout_destinations
        WHERE business_id = $1 AND replaced_at IS NULL ORDER BY provider`,
      [shared.businessId],
    ),
    [
      { provider: 'bachs', bank_code: '101', account_last4: '6790' },
      { provider: 'mock', bank_code: '101', account_last4: '6790' },
    ],
  );
  assert.deepEqual(adds, [{ reference: 'acct_biz_stand_in', bankCode: '101' }]);
  // Owner, 27 Dec 2026: this bank replaced another, so withdrawals to it wait 24 hours.
  const waiting = await quoteNow();
  assert.equal(waiting.state, 'destination_pending');
  assert.equal(waiting.reason, 'new_bank');
  const wait = new Date(waiting.until).getTime() - Date.now();
  assert.ok(wait > 23.9 * 3_600_000 && wait <= 24 * 3_600_000, waiting.until);
  await q(
    `UPDATE payout_destinations SET created_at = now() - interval '25 hours'
      WHERE business_id = $1 AND replaced_at IS NULL`,
    [shared.businessId],
  );
  // Saving the bank again fixed it: nothing needs the bank details now, and all of it can go.
  const fixed = await quoteNow();
  assert.equal(fixed.bankDetailsNeeded, false);
  assert.equal(fixed.withdrawableMinor, fixed.ledgerMinor);
  await active.markPayoutBalance(shared.businessId, null);
});

test('with the withdrawal PIN on, an owner with no page sets one and withdraws with it', async (t) => {
  t.after(() => setSwitch(database.pool, 'withdrawal_pin', false));
  const bisi = await signIn(stack.api, '+2348030007788');
  const [{ id: userId }] = await q(
    `UPDATE users SET email = 'bisi-pin@example.com', email_verified_at = now()
      WHERE phone_e164 = '+2348030007788' RETURNING id`,
  );
  assert.deepEqual(
    await q('SELECT id FROM profiles WHERE user_id = $1', [userId]),
    [],
  );
  await seedManager(database, { businessId: shared.businessId, userId });
  await setSwitch(database.pool, 'withdrawal_pin', true);
  const withdraw = (pin) =>
    call('POST', `${base()}/withdrawals`, {
      headers: {
        ...browserHeaders(bisi.cookie),
        'idempotency-key': randomUUID(),
      },
      body: { amountMinor: '200000', ...(pin ? { pin } : {}) },
    });
  const pin = '/v1/me/withdrawal-pin';
  const state = await call('GET', pin, { cookie: bisi.cookie });
  assert.equal(state.status, 200);
  assert.equal(state.body.data.required, true);
  assert.equal(state.body.data.set, false);
  const unset = await withdraw('4826');
  assert.equal(unset.status, 409);
  assert.equal(unset.body.error.code, 'WITHDRAWAL_PIN_NOT_SET');
  assert.equal(
    (await call('POST', `${pin}/code`, { cookie: bisi.cookie })).status,
    202,
  );
  await q(
    `UPDATE email_codes SET code_hmac = $1 WHERE purpose = 'withdrawal_pin'`,
    [
      createHmac('sha256', AUTH_CODE_SECRET)
        .update('email:bisi-pin@example.com:withdrawal_pin:123456')
        .digest('hex'),
    ],
  );
  const set = await call('PUT', pin, {
    cookie: bisi.cookie,
    body: { emailCode: '123456', pin: '4826' },
  });
  assert.equal(set.status, 200);
  assert.equal(set.body.data.set, true);
  assert.equal((await withdraw()).body.error.code, 'WITHDRAWAL_PIN_REQUIRED');
  const wrong = await withdraw('9043');
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.triesLeft, 4);
  assert.equal((await withdraw('4826')).status, 201);
});

// Owner, 27 Dec 2026: the bank's own name for the account is compared with the business's name, as an
// organisation's is, and a name that doesn't clearly match waits for staff.
test("a bank not clearly in the business's name can't be withdrawn to, whatever name the browser sends", async () => {
  const { businessId } = await seedBusiness(database);
  const at = `/v1/me/businesses/${businessId}`;
  await nameAtBank('0123456001', 'FUNKE ADEYEMI');
  const put = await saveBank(at, '0123456001');
  assert.equal(put.status, 200, JSON.stringify(put.body));
  const [bank] = await q(
    `SELECT name_check FROM payout_destinations WHERE business_id = $1 AND replaced_at IS NULL`,
    [businessId],
  );
  assert.equal(bank.name_check, 'review');
  const quote = await call('GET', `${at}/withdrawal-quote`, {
    cookie: ada.cookie,
  });
  assert.equal(quote.body.data.state, 'destination_pending');
  assert.equal(quote.body.data.reason, 'name_check');
  const asked = await call('POST', `${at}/withdrawals`, {
    headers: { ...browserHeaders(ada.cookie), 'idempotency-key': randomUUID() },
    body: { amountMinor: '200000' },
  });
  assert.equal(asked.status, 409);
  assert.equal(asked.body.error.code, 'PAYOUT_DESTINATION_NEEDED');
});

test('a business’s bank held in another currency is refused, the old one stays, and staff are told', async (t) => {
  const provider = stack.app.get(PAYOUT_PROVIDERS_TOKEN).active;
  const add = provider.addPayoutDestination;
  t.after(() => {
    provider.addPayoutDestination = add;
  });
  const current = () =>
    q(
      `SELECT id, status FROM payout_destinations
        WHERE business_id = $1 AND replaced_at IS NULL ORDER BY id`,
      [shared.businessId],
    );
  const before = await current();
  await nameAtBank('0123456795', 'THE YELLOW CHILLI LTD');
  const emailCode = await bankCode(base(), {
    bankCode: '101',
    accountNumber: '0123456795',
  });
  provider.addPayoutDestination = async () => {
    throw new BankCurrencyError();
  };
  const put = await call('PUT', `${base()}/payout-destination`, {
    cookie: ada.cookie,
    body: {
      bankCode: '101',
      accountNumber: '0123456795',
      accountName: 'THE YELLOW CHILLI LTD',
      emailCode,
    },
  });
  assert.equal(put.status, 422, JSON.stringify(put.body));
  assert.equal(put.body.error.code, 'PAYOUT_DESTINATION_REFUSED');
  assert.deepEqual(await current(), before);
  const [issue] = await q(
    `SELECT summary FROM issues WHERE kind = 'bank_not_in_naira' AND subject->>'businessId' = $1`,
    [shared.businessId],
  );
  assert.match(issue.summary, /a business/);
});

test('an account the bank gives no name for is not saved', async () => {
  const { businessId } = await seedBusiness(database);
  // The pretend bank gives no name for a number ending 0000.
  const put = await saveBank(`/v1/me/businesses/${businessId}`, '0123450000');
  assert.equal(put.status, 422);
  assert.equal(put.body.error.code, 'BANK_NAME_UNKNOWN');
  assert.deepEqual(
    await q('SELECT id FROM payout_destinations WHERE business_id = $1', [
      businessId,
    ]),
    [],
  );
});

test('while TipMe has suspended the business its owner can’t withdraw or change its bank, and is told why', async () => {
  await q(
    `UPDATE businesses SET status = 'suspended', suspended_at = now(),
            suspended_reason = 'Its documents don’t match its name.' WHERE id = $1`,
    [shared.businessId],
  );
  try {
    const base = `${stack.api}/v1/me/businesses/${shared.businessId}`;
    const read = async (path) =>
      (await fetch(`${base}${path}`, { headers: { cookie: ada.cookie } }))
        .json()
        .then((body) => body.data);
    const quote = await read('/withdrawal-quote');
    assert.equal(quote.state, 'paused');
    assert.equal(quote.reason, 'business_suspended');
    assert.equal(
      (await read('')).suspendedReason,
      'Its documents don’t match its name.',
    );
    const refused = async (path, method, body, headers = {}) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { ...browserHeaders(ada.cookie), ...headers },
        body: JSON.stringify(body),
      });
      const { error } = await response.json();
      return [response.status, error?.code];
    };
    assert.deepEqual(
      await refused(
        '/withdrawals',
        'POST',
        { amountMinor: '100000' },
        { 'idempotency-key': randomUUID() },
      ),
      [409, 'WITHDRAWALS_PAUSED'],
    );
    // Refused before a code is sent, and before one is spent.
    const codes = async () =>
      (
        await q(
          `SELECT count(*)::int AS n FROM email_codes WHERE purpose = 'payout_destination'`,
        )
      )[0].n;
    const before = await codes();
    assert.deepEqual(
      await refused('/payout-destination/code', 'POST', {
        bankCode: '058',
        accountNumber: '0123456789',
      }),
      [409, 'BUSINESS_SUSPENDED'],
    );
    assert.equal(await codes(), before);
    assert.deepEqual(
      await refused('/payout-destination', 'PUT', {
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'THE YELLOW CHILLI',
        emailCode: '123456',
      }),
      [409, 'BUSINESS_SUSPENDED'],
    );
  } finally {
    await q(
      `UPDATE businesses SET status = 'verified', suspended_at = NULL,
              suspended_reason = NULL WHERE id = $1`,
      [shared.businessId],
    );
  }
});
