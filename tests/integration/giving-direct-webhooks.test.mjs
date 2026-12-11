import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { bachsDirect } from '../../apps/api/dist/giving/gift-collection.provider.js';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import {
  directGiftCollection,
  mailSealing,
  startGift,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { createBachsProvider } from '../../packages/payments/dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
} from '../../packages/database/test/integration/giving-fixtures.mjs';

// Giving phase 2, slice 2 (Task 6): the partner's events on an organisation's own merchant account.
// The Bachs adapter reads the checkout back through a stubbed `fetch`: nothing here reaches the
// partner. People and organisations are made up.

const sealing = mailSealing(Buffer.alloc(32, 7));
const MERCHANT = 'acct_grace77';
const quiet = { info() {}, warn() {}, error() {} };

/** The partner's answers for checkouts and payments, by id; a read of any other id fails. */
function stubbedPartner(paidCheckouts, calls = []) {
  return async (url, init) => {
    const { pathname } = new URL(url);
    calls.push({
      pathname,
      account:
        init?.headers?.['Bachs-Account'] ?? init?.headers?.['bachs-account'],
    });
    const json = (body) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    const checkout = pathname.match(/^\/v1\/checkout-sessions\/(.+)$/);
    if (checkout) {
      const paid = paidCheckouts.has(checkout[1]);
      return json({
        checkout_id: checkout[1],
        status: paid ? 'completed' : 'open',
        amount: '10000.00',
        currency: 'NGN',
        payment_status: paid ? 'paid' : 'unpaid',
        charge: paid ? { payment_id: `pay_${checkout[1]}` } : null,
      });
    }
    const payment = pathname.match(/^\/v1\/payments\/pay_(.+)$/);
    if (payment)
      return json({
        payment_id: `pay_${payment[1]}`,
        status: 'succeeded',
        amount: '10000.00',
        amount_paid: '10000.00',
        currency: 'NGN',
        platform_fee: '300.00',
        fee_paid_by: 'platform',
        fees: { amount: '150.00', currency: 'NGN' },
        payment_method: 'NGN_CARD',
      });
    throw new Error(`no stub for ${pathname}`);
  };
}

async function setUp(t, { startFails = false } = {}) {
  const database = await openTestDatabase();
  t.after(() => database.close());
  await database.reset();
  const { db, pool } = database;
  const org = await seedOrganisation(pool, { merchantAccount: false });
  const [{ slug }] = (
    await pool.query(`SELECT slug FROM giving_organisations WHERE id = $1`, [
      org.organisationId,
    ])
  ).rows;
  await seedOrganisationAccount(pool, org.organisationId, {
    provider: 'bachs',
    reference: MERCHANT,
  });
  const paid = new Set();
  const calls = [];
  const adapter = createBachsProvider({
    apiKey: 'sk_sandbox_test',
    environment: 'sandbox',
    webhookSecrets: ['s'.repeat(32)],
    fetchImpl: stubbedPartner(paid, calls),
  });
  const direct = directGiftCollection(db, {
    ...bachsDirect(adapter),
    async startAccountCheckout(input) {
      if (startFails) throw new Error('the answer was lost');
      return {
        providerReference: `${MERCHANT}:chk_${input.giftId.slice(0, 8)}`,
        checkoutUrl: 'https://pay.example.test/checkout',
        expiresAt: new Date(Date.now() + 30 * 60_000),
      };
    },
  });
  assert.equal(direct.name, 'bachs');
  const webhooks = new WebhookService(
    { db },
    sealing,
    quiet,
    undefined,
    null,
    null,
    { direct, collect: direct },
  );
  const start = () =>
    startGift(db, { direct, collect: direct }, sealing, {
      organisation: slug,
      category: 'offering',
      amountMinor: '1000000',
      totalMinor: '1000000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
      email: 'ada.okafor@example.com',
      collectOn: true,
      urls: { webOrigin: 'http://localhost:3000' },
      receiptTokenOf: (id) => `token-for-${id}-padded-to-twenty`,
    });
  const q = (text, values) =>
    pool.query(text, values).then((result) => result.rows);
  return {
    database,
    org,
    adapter,
    webhooks,
    start,
    paid,
    calls,
    q,
    gift: async () =>
      (await q(`SELECT id, status, provider_reference FROM giving_gifts`))[0],
  };
}

const paymentEvent = (fields) => ({
  kind: 'payment',
  eventId: `evt_${randomUUID()}`,
  eventType: 'collection.succeeded',
  providerReference: null,
  operationReference: null,
  accountReference: MERCHANT,
  status: 'succeeded',
  amountMinor: 1_000_000n,
  currency: 'NGN',
  feeMinor: 15_000n,
  feePaidBy: 'platform',
  ...fields,
});

test("a direct gift's payment event books it once", async (t) => {
  const s = await setUp(t);
  const { giftId } = await s.start();
  const { provider_reference: reference } = await s.gift();
  s.paid.add(reference.split(':')[1]);
  const event = paymentEvent({
    providerReference: reference,
    operationReference: giftId,
  });
  assert.equal(
    await s.webhooks.applyBachs(event, s.adapter),
    'gift_successful',
  );
  assert.equal(await s.webhooks.applyBachs(event, s.adapter), 'gift_already');
  assert.equal((await s.gift()).status, 'successful');
  const booked = await s.q(
    `SELECT operation_key FROM ledger_transactions WHERE operation_type = 'gift_payment'`,
  );
  assert.deepEqual(booked, [{ operation_key: `gift_payment.${giftId}` }]);
  assert.equal(
    (await s.q(`SELECT 1 FROM giving_gift_events`)).length,
    1,
    'one event stored for two deliveries',
  );
  assert.deepEqual(
    await s.q(
      `SELECT dedupe_key FROM mail_messages WHERE type = 'gift_receipt'`,
    ),
    [{ dedupe_key: `gift_receipt:${giftId}` }],
    'one receipt for two deliveries',
  );
  assert.deepEqual(await s.q(`SELECT 1 FROM unmatched_provider_events`), []);
});

test("a direct gift whose start answer was lost is recorded from the payment event, once, and never from another account's checkout", async (t) => {
  const s = await setUp(t, { startFails: true });
  await assert.rejects(s.start());
  const lost = await s.gift();
  assert.equal(lost.provider_reference, null);
  // Another account's checkout names this gift (its reference): never adopted.
  const stranger = paymentEvent({
    providerReference: 'acct_stranger:chk_other',
    operationReference: lost.id,
  });
  assert.equal(
    await s.webhooks.applyBachs(stranger, s.adapter),
    'gift_event_stored',
  );
  assert.equal((await s.gift()).provider_reference, null);
  assert.equal((await s.gift()).status, 'pending');
  // The organisation's own checkout is adopted, read back, and booked.
  s.paid.add('chk_lost');
  const own = paymentEvent({
    providerReference: `${MERCHANT}:chk_lost`,
    operationReference: lost.id,
  });
  assert.equal(await s.webhooks.applyBachs(own, s.adapter), 'gift_successful');
  assert.equal(await s.webhooks.applyBachs(own, s.adapter), 'gift_already');
  const after = await s.gift();
  assert.equal(after.status, 'successful');
  assert.equal(after.provider_reference, `${MERCHANT}:chk_lost`);
  assert.equal(
    (
      await s.q(
        `SELECT 1 FROM ledger_transactions WHERE operation_type = 'gift_payment'`,
      )
    ).length,
    1,
  );
});

test("a refund on an organisation's account is kept for staff and books nothing", async (t) => {
  const s = await setUp(t);
  const { giftId } = await s.start();
  const { provider_reference: reference } = await s.gift();
  const refund = (fields) => ({
    kind: 'reversal',
    eventId: `evt_${randomUUID()}`,
    eventType: 'refund.paid',
    accountReference: MERCHANT,
    providerReference: reference,
    operationReference: null,
    partnerReversalId: 'refund.rf_1',
    disputeWon: false,
    refundState: 'paid',
    refundedMinor: 1_000_000n,
    refundFeeMinor: null,
    ...fields,
  });
  assert.equal(
    await s.webhooks.applyBachs(refund(), s.adapter),
    'gift_event_stored',
  );
  assert.deepEqual(await s.q(`SELECT reason FROM unmatched_provider_events`), [
    { reason: 'gift_event' },
  ]);
  assert.equal((await s.gift()).status, 'pending');
  assert.deepEqual(await s.q(`SELECT 1 FROM ledger_transactions`), []);
  // A refund that names no gift of the organisation is just unmatched.
  assert.equal(
    await s.webhooks.applyBachs(
      refund({ providerReference: `${MERCHANT}:chk_nobody` }),
      s.adapter,
    ),
    'unmatched',
  );
  assert.equal(giftId.length > 0, true);
});

test("an event naming an organisation's account on a live adapter goes on as before (parked)", async (t) => {
  const s = await setUp(t);
  const { giftId } = await s.start();
  const { provider_reference: reference } = await s.gift();
  let reads = 0;
  const live = {
    environment: 'live',
    async verifyTransaction() {
      reads += 1;
      throw new Error('must not be called');
    },
  };
  const outcome = await s.webhooks.applyBachs(
    paymentEvent({ providerReference: reference, operationReference: giftId }),
    live,
  );
  assert.equal(outcome, 'unmatched');
  assert.equal(reads, 0);
  assert.equal((await s.gift()).status, 'pending');
  assert.deepEqual(await s.q(`SELECT 1 FROM ledger_transactions`), []);
});
