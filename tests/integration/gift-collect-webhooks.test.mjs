import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import {
  createMockProvider,
  signWebhook,
  SIGNATURE_HEADER,
} from '../../packages/payments/dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  REDIS_URL,
  Redis,
  setSwitch,
  startStack,
  WEB,
  WEBHOOK_SECRET,
} from './helpers.mjs';

/*
 * TipMe Giving phase 2, slice 1 (plan Task 8, C11): a You collect gift is paid on TipMe's own account,
 * so its partner events are platform-scoped, like a collect tip's and a Pro purchase's. A tip refund's
 * own reference is matched first, then a collect tip, then a collect gift; only an event that matches
 * none goes to Pro billing. A gift's payment only triggers a read-back, which decides; its refunds and
 * disputes are kept for staff (`gift_event`), never booked. No partner is called: a fake answers.
 */
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const AMOUNT = 600_000n; // ₦6,000, on Free: the organisation pays 3% (₦180).
const FEE_SNAPSHOT = 18_000n;
const PARTNER_FEE = 9_000n;
const GROSS = 1_000_000n; // A collect tip's, as collect-payment.test.mjs.
const sealing = ops.mailSealing(Buffer.alloc(32, 9));

let database;
let org;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const service = () =>
  new WebhookService({ db: database.db }, sealing, { warn() {} });
const short = () => randomUUID().slice(0, 8);

before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await setSwitch(database.pool, 'you_collect', false);
  await database.close();
});
beforeEach(async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'you_collect', true);
  org = await seedOrganisation(database.pool, { route: 'collect' });
  await seedOrganisationBank(database.pool, org.organisationId);
  // A You collect organisation on the partner has its receive-only account there: a gift's share
  // takes that account's environment (and refuses to guess without one).
  await seedOrganisationAccount(database.pool, org.organisationId, {
    provider: 'bachs',
    receiveOnly: true,
  });
});

/** A You collect gift on the partner, as startGift leaves it (`reference: null`: its start's answer was lost). */
async function collectGift({
  reference = `platform:cs_${short()}`,
  status = 'pending',
  failure = null,
  chargeReference = null,
} = {}) {
  const giftId = randomUUID();
  await q(
    `INSERT INTO giving_gifts (id, organisation_id, category_id, reference, amount_minor, currency,
       status, failure, source, provider, provider_reference, idempotency_key, route, fee_bps,
       fee_minor, organisation_minor, charge_reference, verified_at)
     VALUES ($1, $2, $3, $4, $5, 'NGN', $6, $7, 'link', 'bachs', $8, $9, 'collect', 300, $10, $11,
       $12, CASE WHEN $6 = 'successful' THEN now() END)`,
    [
      giftId,
      org.organisationId,
      org.categories.offering,
      `TMG-${short().toUpperCase()}`,
      String(AMOUNT),
      status,
      failure,
      reference,
      randomUUID(),
      String(FEE_SNAPSHOT),
      String(AMOUNT - FEE_SNAPSHOT),
      chargeReference,
    ],
  );
  return { giftId, reference, charge: chargeReference ?? `ch_${short()}` };
}

/** A collection event on TipMe's own account, as the adapter normalises it. */
const payment = (gift, over = {}) => ({
  kind: 'payment',
  eventId: `evt_${randomUUID()}`,
  eventType: 'collection.succeeded',
  scope: 'platform',
  chargeReference: gift.charge,
  providerReference: gift.reference,
  operationReference: gift.giftId,
  accountReference: null,
  status: 'pending',
  amountMinor: AMOUNT,
  currency: 'NGN',
  feeMinor: PARTNER_FEE,
  feePaidBy: 'unknown',
  ...over,
});

/** The partner's read-back of a platform checkout (a fake: no partner is ever called). */
const reads = (gift, over = {}) => {
  const calls = [];
  return {
    environment: 'sandbox',
    calls,
    async verifyTransaction(reference) {
      calls.push(reference);
      return {
        status: 'succeeded',
        amountMinor: AMOUNT,
        currency: 'NGN',
        feeMinor: PARTNER_FEE,
        feePaidBy: 'platform',
        method: 'NGN_CARD',
        chargeReference: gift.charge,
        ...over,
      };
    },
  };
};

const giftRow = async (giftId) =>
  (
    await q(
      `SELECT status, failure, provider_reference, charge_reference FROM giving_gifts WHERE id = $1`,
      [giftId],
    )
  )[0];
const giftTransactions = (giftId) =>
  q(
    `SELECT operation_type::text AS type, operation_key AS key FROM ledger_transactions WHERE gift_id = $1`,
    [giftId],
  );
const count = async (table) =>
  (await q(`SELECT count(*)::int AS n FROM ${table}`))[0].n;
const unmatched = () =>
  q(
    `SELECT provider, event_type, reason FROM unmatched_provider_events ORDER BY received_at`,
  );

test("a collect gift's platform payment is read back and booked, never sent to Pro billing", async () => {
  const gift = await collectGift();
  const bachs = reads(gift);
  const event = payment(gift);
  assert.equal(await service().applyBachs(event, bachs), 'gift_successful');
  // Read back by the gift's own checkout.
  assert.deepEqual(bachs.calls, [gift.reference]);
  assert.deepEqual(await giftRow(gift.giftId), {
    status: 'successful',
    failure: null,
    provider_reference: gift.reference,
    charge_reference: gift.charge,
  });
  assert.deepEqual(await giftTransactions(gift.giftId), [
    { type: 'gift_payment', key: `gift_payment.${gift.giftId}` },
  ]);
  assert.equal(await count('pro_purchases'), 0);
  assert.equal(await count('provider_events'), 0);
  assert.deepEqual(await unmatched(), []);
  // Stored once, against the gift, as the adapter's normalised event: never a raw partner body.
  const stored = await q(
    `SELECT gift_id, provider, provider_event_id, event_type, payload FROM giving_gift_events`,
  );
  assert.equal(stored.length, 1);
  assert.equal(stored[0].gift_id, gift.giftId);
  assert.equal(stored[0].provider, 'bachs');
  assert.equal(stored[0].provider_event_id, event.eventId);
  assert.equal(stored[0].event_type, 'collection.succeeded');
  const extra = Object.keys(stored[0].payload).filter(
    (key) => !Object.hasOwn(event, key),
  );
  assert.deepEqual(extra, []);
});

test('a gift paid through the webhook is sent in the environment its adapter is in, without an account lookup', async () => {
  // No receive-only account to look up: the environment can only come from the payment's adapter.
  await q(
    `DELETE FROM payment_accounts WHERE organisation_id = $1 AND receive_only`,
    [org.organisationId],
  );
  const gift = await collectGift();
  assert.equal(
    await service().applyBachs(payment(gift), reads(gift)),
    'gift_successful',
  );
  assert.deepEqual(
    await q(
      `SELECT provider, environment FROM collect_transfers WHERE gift_id = $1`,
      [gift.giftId],
    ),
    [{ provider: 'bachs', environment: 'sandbox' }],
  );
});

test('a gift whose start answer was lost is recorded from the payment webhook, once', async () => {
  const gift = await collectGift({ reference: null });
  const bachs = reads(gift);
  const event = payment(gift, { providerReference: 'platform:chk_9' });
  assert.equal(await service().applyBachs(event, bachs), 'gift_successful');
  assert.deepEqual(bachs.calls, ['platform:chk_9']);
  assert.equal(
    (await giftRow(gift.giftId)).provider_reference,
    'platform:chk_9',
  );
  // The partner delivers it again: the same gift, nothing booked twice.
  assert.equal(await service().applyBachs(event, bachs), 'gift_already');
  assert.equal((await giftTransactions(gift.giftId)).length, 1);
  const stored = await q(`SELECT gift_id FROM giving_gift_events`);
  assert.deepEqual(stored, [{ gift_id: gift.giftId }]);
});

test("a lost-start gift never adopts a checkout another gift holds, and the event doesn't fail", async () => {
  const lost = await collectGift({ reference: null });
  const other = await collectGift();
  const bachs = reads(other);
  // Names the lost gift by TipMe's reference, but the other gift's checkout.
  const event = payment(lost, { providerReference: other.reference });
  assert.equal(await service().applyBachs(event, bachs), 'gift_event_stored');
  assert.deepEqual(bachs.calls, []);
  assert.equal((await giftRow(lost.giftId)).provider_reference, null);
  assert.equal((await giftRow(lost.giftId)).status, 'pending');
  assert.equal((await giftRow(other.giftId)).status, 'pending');
  assert.deepEqual(await unmatched(), [
    {
      provider: 'bachs',
      event_type: 'collection.succeeded',
      reason: 'gift_event',
    },
  ]);
});

test('an event naming another checkout reads back only the gift’s own', async () => {
  const gift = await collectGift();
  const bachs = reads(gift);
  const event = payment(gift, { providerReference: 'platform:chk_other' });
  assert.equal(await service().applyBachs(event, bachs), 'gift_successful');
  assert.deepEqual(bachs.calls, [gift.reference]);
  assert.equal((await giftRow(gift.giftId)).provider_reference, gift.reference);
});

test('a refund or dispute on a gift is kept for staff and never reaches Pro billing or the ledger', async () => {
  const charge = `ch_${short()}`;
  const gift = await collectGift({
    status: 'successful',
    chargeReference: charge,
  });
  const before = await count('ledger_transactions');
  const refund = {
    kind: 'reversal',
    eventId: `evt_${randomUUID()}`,
    eventType: 'refund.created',
    scope: 'platform',
    accountReference: null,
    providerReference: null,
    operationReference: null,
    chargeReference: charge,
    partnerReversalId: `refund.${short()}`,
    disputeWon: false,
    refundState: 'pending',
    refundedMinor: null,
    refundFeeMinor: null,
  };
  const dispute = {
    kind: 'dispute',
    eventId: `evt_${randomUUID()}`,
    eventType: 'dispute.created',
    scope: 'platform',
    partnerDisputeId: `dp_${short()}`,
    chargeReference: charge,
    providerReference: null,
    operationReference: null,
    status: 'lost',
    amountMinor: AMOUNT,
    currency: 'NGN',
    reason: null,
    respondBy: null,
    feeMinor: null,
    feeCurrency: null,
    occurredAt: new Date(),
  };
  const bachs = reads(gift);
  assert.equal(await service().applyBachs(refund, bachs), 'gift_event_stored');
  assert.equal(await service().applyBachs(dispute, bachs), 'gift_event_stored');
  assert.deepEqual(await unmatched(), [
    { provider: 'bachs', event_type: 'refund.created', reason: 'gift_event' },
    { provider: 'bachs', event_type: 'dispute.created', reason: 'gift_event' },
  ]);
  assert.deepEqual(bachs.calls, []);
  assert.equal(await count('ledger_transactions'), before);
  assert.equal(await count('disputes'), 0);
  assert.equal(await count('pro_purchases'), 0);
  assert.equal(await count('provider_events'), 0);
  assert.equal((await giftRow(gift.giftId)).status, 'successful');
});

test('a live adapter never matches a gift', async () => {
  const gift = await collectGift();
  const bachs = { ...reads(gift), environment: 'live' };
  const result = await service().applyBachs(payment(gift), bachs);
  assert.notEqual(result, 'gift_successful');
  assert.equal(result, 'unmatched');
  assert.deepEqual(bachs.calls, []);
  assert.equal((await giftRow(gift.giftId)).status, 'pending');
  assert.equal(await count('giving_gift_events'), 0);
});

test('a collect tip is still matched first', async () => {
  const { db } = database;
  await q(
    `UPDATE profiles SET collection_mode = 'collect' WHERE handle = 'tobi'`,
  );
  const quote = await ops.createQuote(db, {
    handle: 'tobi',
    tipMinor: GROSS,
    currency: 'NGN',
  });
  const intent = await ops.createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const reference = `platform:cs_${short()}`;
  await ops.markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference: reference,
  });
  const tip = {
    reference,
    attemptId: intent.attemptId,
    charge: `ch_${short()}`,
  };
  // A gift exists too; the tip's event never reaches it.
  const gift = await collectGift();
  const bachs = reads(tip, { amountMinor: GROSS, feeMinor: 20_000n });
  const event = payment(
    { ...tip, giftId: tip.attemptId },
    { amountMinor: GROSS, feeMinor: 20_000n },
  );
  assert.equal(await service().applyBachs(event, bachs), 'confirmed');
  assert.deepEqual(bachs.calls, [reference]);
  assert.equal((await giftRow(gift.giftId)).status, 'pending');
  assert.equal(await count('giving_gift_events'), 0);
});

test('mock: a signed payment for a pretend You collect gift reaches the gift, read back on its own route', async (t) => {
  await setSwitch(database.pool, 'giving_collect', true);
  t.after(() => setSwitch(database.pool, 'giving_collect', false));
  const stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, GIVING: 'on' },
    workerEnv: {
      RECONCILE_INTERVAL_MS: '600000',
      RECONCILE_MIN_AGE_MS: '600000',
    },
  });
  t.after(() => stack.stop());
  const redis = new Redis(REDIS_URL);
  t.after(() => redis.quit());
  const mock = createMockProvider({
    redis,
    secret: WEBHOOK_SECRET,
    prefix: stack.prefix,
  });
  const slug = `grace-${short()}`;
  const other = await seedOrganisation(database.pool, {
    slug,
    route: 'collect',
  });
  await seedOrganisationBank(database.pool, other.organisationId);
  const started = await fetch(`${stack.api}/v1/gifts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: WEB,
      'x-tipme-device': `device-${randomUUID()}`,
    },
    body: JSON.stringify({
      organisation: slug,
      category: 'offering',
      amountMinor: String(AMOUNT),
      totalMinor: String(AMOUNT),
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
    }),
  });
  const answer = await started.json();
  assert.equal(started.status, 201, JSON.stringify(answer));
  const { giftId } = answer.data;
  const [{ provider_reference: reference }] = await q(
    `SELECT provider_reference FROM giving_gifts WHERE id = $1`,
    [giftId],
  );
  assert.match(reference, /^platform:mock_collect_/);
  await mock.chooseScenario(reference, 'succeed');
  await mock.markMethod(reference, 'NGN_BANK_TRANSFER');
  await mock.settle(reference);
  const raw = JSON.stringify({
    id: `evt_${randomUUID()}`,
    type: 'payment.succeeded',
    data: {
      reference,
      amountMinor: String(AMOUNT),
      currency: 'NGN',
      feeMinor: '7500',
    },
  });
  const delivered = await fetch(`${stack.api}/v1/webhooks/mock`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [SIGNATURE_HEADER]: signWebhook(raw, WEBHOOK_SECRET, new Date()),
    },
    body: raw,
  });
  assert.equal(delivered.status, 200);
  assert.equal((await giftRow(giftId)).status, 'successful');
  assert.deepEqual(await giftTransactions(giftId), [
    { type: 'gift_payment', key: `gift_payment.${giftId}` },
  ]);
  // Read back through the You collect collection: the pretend charge is kept on the gift.
  assert.equal(
    (await giftRow(giftId)).charge_reference,
    `mock_ch_${reference}`,
  );
  assert.deepEqual(await unmatched(), []);
});
