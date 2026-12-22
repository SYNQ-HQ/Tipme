import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { WebhookService } from '../../apps/api/dist/webhooks/webhook.service.js';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  seedBusiness,
  seedManager,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import { newTotpSecret, totpAt } from '../../packages/domain/dist/index.js';
import { MAIL_SEAL_KEY, OPS_TOTP_KEY } from './helpers.mjs';

/*
 * Business Pro, plan Task B5 (R22): staff refund a card-paid Business Pro month as they refund a
 * page's, and none of the business's open owners can decide it. A refund or a lost dispute ends that
 * month for the business, never anyone's own page. A pretend partner stands in: nothing here
 * reaches the network.
 */
const key = Buffer.from(OPS_TOTP_KEY, 'base64');
const sealing = ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const REASON = 'The owner asked by email on the day they paid';
const PRICE = 500000n;
const [ADA] = ops.DEMO_PROFILES;

let database;
const people = new Map();
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
});
after(() => database.close());
beforeEach(async () => {
  for (const table of [
    'ops_sessions',
    'staff_totp',
    'staff',
    'approval_requests',
    'outbox_events',
  ])
    await q(`DELETE FROM ${table}`);
});

/** A member of staff who may decide serious actions. */
async function staff() {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`refund.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
    [id],
  );
  const secret = newTotpSecret();
  await q(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
    [id, ops.sealSecret(key, secret)],
  );
  const [{ id: sessionId }] = await q(
    `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
    [id, randomBytes(32).toString('hex')],
  );
  const [{ id: grantId }] = await q(
    `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
     VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now()) RETURNING id`,
    [id, sessionId, randomBytes(32).toString('hex')],
  );
  people.set(id, { secret, grantId });
  return id;
}
const services = () => ({
  sealing,
  authCodeSecret: 'test-auth-code-secret-of-enough-length',
});
const ask = (actorId, purchaseId) =>
  ops.requestSeriousAction(database.db, {
    name: 'pro.refund',
    payload: { purchaseId },
    actorId,
    grantId: people.get(actorId).grantId,
    reason: REASON,
    services: services(),
  });
const approve = (requestId, actorId) =>
  ops.approveRequest(database.db, {
    requestId,
    actorId,
    code: totpAt(
      people.get(actorId).secret,
      BigInt(Math.floor(Date.now() / 30_000)),
    ),
    key,
    services: services(),
  });
const codeOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return [error.code, error.detail].filter(Boolean).join(':');
  }
};

/** A business whose owner paid a month now, on TipMe's own account. */
async function paidBusiness(method = 'NGN_CARD') {
  const { businessId, slug } = await seedBusiness(database, {
    owner: ADA.userId,
  });
  const { purchase } = await ops.requestProPurchase(database.db, {
    subject: { businessId },
    boughtBy: ADA.userId,
    method: 'card',
    expectedAmountMinor: PRICE,
    idempotencyKey: randomUUID(),
    now: new Date(),
  });
  const reference = `platform:cs_${purchase.id}`;
  await q(
    `UPDATE pro_purchases SET provider = 'bachs', provider_reference = $2 WHERE id = $1`,
    [purchase.id, reference],
  );
  const done = await ops.confirmProCheckout(database.db, {
    purchaseId: purchase.id,
    verified: {
      status: 'succeeded',
      amountMinor: PRICE,
      currency: 'NGN',
      feeMinor: 10_500n,
      method,
      chargeReference: `ch_${purchase.id.slice(0, 8)}`,
    },
    now: new Date(),
    sealing,
  });
  assert.equal(done.outcome, 'paid');
  assert.equal(await planOf(businessId), 'pro');
  return { businessId, slug, purchaseId: purchase.id, reference };
}
const planOf = async (businessId) =>
  (await q(`SELECT plan FROM businesses WHERE id = $1`, [businessId]))[0].plan;
const refundOf = async (purchaseId) =>
  (
    await q(`SELECT * FROM pro_refunds WHERE purchase_id = $1`, [purchaseId])
  )[0];
const postings = async (purchaseId) =>
  (
    await q(
      `SELECT operation_type::text AS type FROM ledger_transactions
        WHERE operation_key IN ($1, $2) ORDER BY 1`,
      [`pro.${purchaseId}`, `pro_refund.${purchaseId}`],
    )
  ).map((row) => row.type);

function partner(answer = 'processing') {
  const calls = [];
  return {
    calls,
    async refundPlatformCharge(input) {
      calls.push(input);
      if (answer === 'refused') {
        const error = new Error('refused');
        error.name = 'ProRefundRefusedError';
        throw error;
      }
      return { refundReference: 'rf_1', status: 'processing' };
    },
  };
}
const send = (provider) =>
  ops.sendProRefunds(database.db, {
    provider,
    providerName: 'bachs',
    now: new Date(),
  });

/** The API's webhook handler, with what it tells the web app and open pages. */
function hooks() {
  const live = [];
  const refreshed = [];
  const service = new WebhookService(
    { db: database.db },
    sealing,
    { warn() {} },
    async (event) => void live.push(event),
    {
      revalidate: (handle) => refreshed.push(`page:${handle}`),
      revalidateBusiness: (slug) => refreshed.push(`business:${slug}`),
    },
  );
  return { service, live, refreshed };
}
const reversal = (bought, over) => ({
  kind: 'reversal',
  eventId: `evt_${randomUUID()}`,
  eventType: 'refund.paid',
  scope: 'platform',
  accountReference: null,
  providerReference: bought.reference,
  operationReference: bought.purchaseId,
  partnerReversalId: 'refund.rf_1',
  disputeWon: false,
  refundState: 'paid',
  refundedMinor: PRICE,
  refundFeeMinor: null,
  ...over,
});
const reader = {
  environment: 'sandbox',
  async verifyTransaction() {
    throw new Error('a reversal reads nothing back');
  },
};
const settledSoon = async (list) => {
  for (let i = 0; i < 40 && list.length === 0; i += 1)
    await new Promise((resolve) => setTimeout(resolve, 25));
};

test('a business month is refunded with a second person: sent once, booked once, and the business goes free', async () => {
  const bought = await paidBusiness();
  const adaPlan = (
    await q(`SELECT plan FROM profiles WHERE id = $1`, [ADA.id])
  )[0].plan;
  const requester = await staff();
  const approver = await staff();
  const outcome = await ask(requester, bought.purchaseId);
  assert.equal(outcome.state, 'pending');
  assert.equal(await refundOf(bought.purchaseId), undefined);
  assert.equal((await approve(outcome.requestId, approver)).status, 'approved');
  // Approving moves no money and changes no plan.
  assert.equal((await refundOf(bought.purchaseId)).status, 'REQUESTED');
  assert.equal(await planOf(bought.businessId), 'pro');

  const fake = partner();
  await send(fake);
  await send(fake);
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].amountMinor, PRICE);
  assert.equal(await planOf(bought.businessId), 'pro');

  const { service, live, refreshed } = hooks();
  const event = reversal(bought);
  assert.equal(await service.applyBachs(event, reader), 'pro_refund_refunded');
  await settledSoon(live);
  assert.equal(await service.applyBachs(event, reader), 'pro_refund_already');
  assert.equal((await refundOf(bought.purchaseId)).status, 'PAID');
  assert.equal(await planOf(bought.businessId), 'free');
  assert.deepEqual(await postings(bought.purchaseId), [
    'pro_refund',
    'pro_sale',
  ]);
  const sides = await q(
    `SELECT e.side, sum(e.amount_minor)::text AS total FROM ledger_transactions t
       JOIN ledger_entries e ON e.transaction_id = t.id
      WHERE t.operation_key = $1 GROUP BY e.side ORDER BY e.side`,
    [`pro_refund.${bought.purchaseId}`],
  );
  assert.equal(sides.length, 2);
  assert.equal(sides[0].total, sides[1].total);
  // The business's page and its people's open tabs re-read, once; nobody's own page does.
  assert.deepEqual(refreshed, [`business:${bought.slug}`]);
  assert.ok(live.length > 0);
  assert.ok(live.every((signal) => signal.type === 'business.changed'));
  assert.equal(
    (await q(`SELECT plan FROM profiles WHERE id = $1`, [ADA.id]))[0].plan,
    adaPlan,
  );
});

test('an owner who is staff can neither ask for nor decide their business’s refund', async () => {
  const bought = await paidBusiness();
  const requester = await staff();
  const coOwner = await staff();
  const other = await staff();
  await seedManager(database, {
    businessId: bought.businessId,
    userId: coOwner,
  });
  assert.equal(
    await codeOf(ask(coOwner, bought.purchaseId)),
    'APPROVAL_SUBJECT',
  );
  const outcome = await ask(requester, bought.purchaseId);
  assert.equal(outcome.state, 'pending');
  assert.equal(
    await codeOf(approve(outcome.requestId, coOwner)),
    'APPROVAL_SUBJECT',
  );
  assert.equal(await refundOf(bought.purchaseId), undefined);
  assert.equal((await approve(outcome.requestId, other)).status, 'approved');
  assert.equal((await refundOf(bought.purchaseId)).status, 'REQUESTED');
});

test('a refund the partner refuses, or fails later, keeps Business Pro and opens an issue about the business', async () => {
  for (const how of ['refused', 'failed']) {
    const bought = await paidBusiness();
    const requester = await staff();
    const approver = await staff();
    const outcome = await ask(requester, bought.purchaseId);
    await approve(outcome.requestId, approver);
    await send(partner(how === 'refused' ? 'refused' : 'processing'));
    if (how === 'failed')
      assert.equal(
        await hooks().service.applyBachs(
          reversal(bought, {
            eventType: 'refund.failed',
            refundState: 'failed',
            refundedMinor: null,
          }),
          reader,
        ),
        'pro_refund_failed',
      );
    assert.equal((await refundOf(bought.purchaseId)).status, 'FAILED', how);
    assert.equal(await planOf(bought.businessId), 'pro');
    assert.deepEqual(await postings(bought.purchaseId), ['pro_sale']);
    const [alert] = await q(
      `SELECT payload FROM outbox_events WHERE event_type = 'pro.refund_failed'
          AND payload->>'purchaseId' = $1`,
      [bought.purchaseId],
    );
    assert.equal(alert.payload.businessId, bought.businessId);
  }
});

test('a lost dispute ends the business’s month and flags it; an open or won one keeps it', async () => {
  const bought = await paidBusiness();
  const { service, live, refreshed } = hooks();
  const dispute = (over) =>
    reversal(bought, {
      eventType: 'dispute.created',
      partnerReversalId: 'dispute.dsp_1',
      refundState: null,
      refundedMinor: null,
      ...over,
    });
  assert.equal(await service.applyBachs(dispute(), reader), 'pro_reversed');
  assert.equal(
    await service.applyBachs(
      dispute({ eventType: 'dispute.won', disputeWon: true }),
      reader,
    ),
    'pro_reversed',
  );
  assert.equal(await planOf(bought.businessId), 'pro');
  assert.deepEqual(refreshed, []);
  assert.equal(
    await service.applyBachs(dispute({ eventType: 'dispute.lost' }), reader),
    'pro_reversed',
  );
  await settledSoon(live);
  assert.equal(await planOf(bought.businessId), 'free');
  assert.deepEqual(refreshed, [`business:${bought.slug}`]);
  assert.ok(live.length > 0);
  const flags = await q(
    `SELECT payload FROM outbox_events WHERE event_type = 'pro.reversed'
        AND payload->>'purchaseId' = $1`,
    [bought.purchaseId],
  );
  assert.equal(flags.length, 3);
  assert.ok(
    flags.every((flag) => flag.payload.businessId === bought.businessId),
  );
});

test('another paid month still covering now keeps Business Pro after a refund', async () => {
  const bought = await paidBusiness();
  await q(
    `INSERT INTO pro_periods (id, business_id, status, starts_at, ends_at, grace_ends_at, paid_by, amount_minor, currency, purchase_id)
     SELECT gen_random_uuid(), business_id, 'ENDED', starts_at - interval '1 day', ends_at - interval '1 day',
            grace_ends_at - interval '1 day', paid_by, amount_minor, currency, NULL
       FROM pro_periods WHERE purchase_id = $1`,
    [bought.purchaseId],
  );
  const { service, refreshed } = hooks();
  assert.equal(
    await service.applyBachs(reversal(bought), reader),
    'pro_refund_refunded',
  );
  assert.equal(await planOf(bought.businessId), 'pro');
  assert.deepEqual(refreshed, []);
});

test('a business month past 14 days, or paid by bank transfer, is refused', async () => {
  const requester = await staff();
  await staff();
  const late = await paidBusiness();
  await q(
    `UPDATE pro_purchases SET paid_at = now() - interval '15 days' WHERE id = $1`,
    [late.purchaseId],
  );
  assert.equal(
    await codeOf(ask(requester, late.purchaseId)),
    'PRO_REFUND_REFUSED:too_late',
  );
  const transfer = await paidBusiness('NGN_BANK_TRANSFER');
  assert.equal(
    await codeOf(ask(requester, transfer.purchaseId)),
    'PRO_REFUND_REFUSED:bank_transfer',
  );
});

test('staff list a business’s payments with its name, and only its own', async () => {
  const bought = await paidBusiness();
  await paidBusiness();
  const [{ name }] = await q(`SELECT name FROM businesses WHERE id = $1`, [
    bought.businessId,
  ]);
  const listed = await ops.opsBusinessProPayments(
    database.db,
    bought.businessId,
    new Date(),
  );
  assert.equal(listed.businessName, name);
  assert.deepEqual(
    listed.payments.map((row) => row.purchaseId),
    [bought.purchaseId],
  );
  assert.equal(listed.payments[0].refundable, true);
  assert.equal(listed.payments[0].amountMinor, PRICE);
  assert.equal(
    await codeOf(
      ops.opsBusinessProPayments(database.db, randomUUID(), new Date()),
    ),
    'BUSINESS_NOT_FOUND',
  );
});

test('whoever paid can neither ask for nor approve the refund, even once they are no longer an owner', async () => {
  const bought = await paidBusiness();
  const payer = await staff();
  const requester = await staff();
  // Someone who may decide it, so it waits rather than running alone.
  await staff();
  await q(`UPDATE pro_purchases SET bought_by = $2 WHERE id = $1`, [
    bought.purchaseId,
    payer,
  ]);
  await seedManager(database, { businessId: bought.businessId, userId: payer });
  await q(
    `UPDATE business_managers SET removed_at = now() WHERE business_id = $1 AND user_id = $2`,
    [bought.businessId, payer],
  );
  assert.equal(await codeOf(ask(payer, bought.purchaseId)), 'APPROVAL_SUBJECT');
  const outcome = await ask(requester, bought.purchaseId);
  assert.equal(outcome.state, 'pending');
  assert.equal(
    await codeOf(approve(outcome.requestId, payer)),
    'APPROVAL_SUBJECT',
  );
  assert.equal(await refundOf(bought.purchaseId), undefined);
});
