import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import {
  openTestDatabase,
  queuedMail,
} from '../../packages/database/dist/test-support.js';
import { UncertainProviderOutcomeError } from '../../packages/payments/dist/index.js';
import { setSwitch } from './helpers.mjs';
import { eq } from '../../packages/database/node_modules/drizzle-orm/index.js';

/*
 * Public API step 9, the owner's decision of 21 Dec 2026 ("move app fees like tip shares"): an app's
 * fee is held on TipMe's own partner account (`held_for_recipients`, owner the app) and, once the
 * tip's collect wait is over, moved to the app owner's receive-only account by one `share` transfer
 * per tip (`tipme-appfee-<tipId>`, also its group), through the tip transfer machine: exactly once,
 * read back after a crash. A lost dispute takes the app's part back with a `back` transfer from that
 * account; a refund keeps the fee. The owner withdraws App earnings with a normal payout from that
 * account, which touches only `app_payable`. A test-only cap (1234 bps); no partner is called.
 */

const [ADA, TOBI] = ops.DEMO_PROFILES;
const TIP = 5_000_000n; // ₦50,000 on Free.
const FEE = 250_000n; // the app's 5%
const PROCESSING = 5_000n; // 2% card rate on the fee (the coded default)
const APP_NET = FEE - PROCESSING; // ₦2,450: above the ₦2,000 minimum
const TOTAL = TIP + FEE;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = new Date(Math.floor(Date.now() / MIN) * MIN - 3 * DAY);
const at = (ms) => new Date(T0.getTime() + ms);
const ID = () => randomBytes(12).toString('hex').slice(0, 24);
const TOBI_ACCOUNT = 'acct_tobi_person';

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
});
after(async () => {
  await setSwitch(database.pool, 'you_collect', false);
  await setSwitch(database.pool, 'tip_refunds', false);
  await database.close();
});
beforeEach(async () => {
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  await setSwitch(database.pool, 'you_collect', true);
  await q(`UPDATE profiles SET created_at = $1`, [at(-30 * DAY)]);
});

const userOf = async (profile) =>
  (await q('SELECT user_id FROM profiles WHERE id = $1', [profile.id]))[0]
    .user_id;

/** Tobi's app, which Ada connected allowing 5%, and a test-only cap. */
async function connectedApp() {
  // I-3 (owner, 21 Dec 2026, option 1): Tobi owns the app; only an owner on You collect charges a fee.
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    TOBI.id,
  ]);
  const appId = randomUUID();
  const clientId = `app_${ID()}`;
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash, review_state, fee_kind, fee_bps)
     VALUES ($1, $2, $3, 'Example Books', 'server', 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['checkouts:write'], $4, 'reviewed', 'percent', 500)`,
    [appId, clientId, await userOf(TOBI), randomBytes(32)],
  );
  const grantId = randomUUID();
  await q(
    `INSERT INTO oauth_grants (id, public_id, app_id, user_id, mode, scopes, allowed_at,
       allowed_fee_kind, allowed_fee_bps)
     VALUES ($1, $2, $3, $4, 'live', ARRAY['checkouts:write'], now(), 'percent', 500)`,
    [grantId, `grant_${ID()}`, appId, await userOf(ADA)],
  );
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES ($1, 1234, 'app', $2, 'Test-only cap.')`,
    [randomUUID(), at(-DAY)],
  );
  return { appId, grantId, clientId };
}

/** Tobi, the app's owner, has added bank details: verified, receive-only account, checked bank. */
async function ownerVerified({ nameCheck = 'matched' } = {}) {
  await q(
    `UPDATE profiles SET collection_mode = 'collect', collect_verified_at = $2 WHERE id = $1`,
    [TOBI.id, at(-DAY)],
  );
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference,
       status, manual_payouts_at)
     VALUES ($1, $2, 'bachs', 'sandbox', $3, 'ONBOARDING', $4)`,
    [randomUUID(), TOBI.id, TOBI_ACCOUNT, at(-DAY)],
  );
  await q(
    `INSERT INTO payout_destinations (id, profile_id, provider, destination_reference, bank_code,
       bank_name, account_last4, status, name_check)
     VALUES ($1, $2, 'bachs', 'dest_tobi', '058', 'Pretend Guaranty Bank', '1234', 'usable', $3)`,
    [randomUUID(), TOBI.id, nameCheck],
  );
}

/**
 * A paid collect tip to Ada made by the app's checkout. She is verified (so no holding cap) but has
 * no bank yet, so her own share stays put and only the app's moves.
 */
async function paidTip(app, settledAt = T0) {
  const { db } = database;
  await q(
    `UPDATE profiles SET collection_mode = 'collect', collect_verified_at = $2 WHERE id = $1`,
    [ADA.id, at(-DAY)],
  );
  const quote = await ops.createQuote(db, {
    handle: ADA.handle,
    tipMinor: TIP,
    currency: 'NGN',
    app: { appId: app.appId, grantId: app.grantId, asked: null, feesOn: true },
  });
  assert.equal(quote.appFee?.feeMinor, FEE);
  const intent = await ops.createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  await ops.markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference: `platform:cs_${randomUUID().slice(0, 8)}`,
  });
  await q(`UPDATE payment_attempts SET created_at = $2 WHERE id = $1`, [
    intent.attemptId,
    new Date(settledAt.getTime() - MIN),
  ]);
  const chargeReference = `ch_${randomUUID().slice(0, 8)}`;
  const reconcile = () =>
    ops.reconcileAttempts({
      db,
      provider: {
        environment: 'sandbox',
        async verifyTransaction() {
          return {
            status: 'succeeded',
            amountMinor: TOTAL,
            currency: 'NGN',
            feeMinor: 100_000n,
            feePaidBy: 'platform',
            method: 'NGN_CARD',
            chargeReference,
          };
        },
      },
      now: settledAt,
      minAgeMs: 0,
      attemptId: intent.attemptId,
    });
  assert.equal((await reconcile()).applied, 1);
  return {
    tipId: intent.tipId,
    attemptId: intent.attemptId,
    chargeReference,
    reconcile,
    disputeRef: `dp_${randomUUID().slice(0, 10)}`,
    key: `tipme-appfee-${intent.tipId}`,
  };
}

/** A stand-in for the partner: a send moves money under its key once; the list shows it by group. */
function partner() {
  const state = { sends: [], backs: [], lists: [], listed: [], answers: [] };
  const moved = new Map();
  const move = (input) => {
    let transfer = moved.get(input.idempotencyKey);
    if (!transfer) {
      transfer = {
        transferRef: `tr_${state.listed.length + 1}`,
        status: 'paid',
        amountMinor: input.amountMinor,
        currency: input.currency,
        group: input.idempotencyKey,
        accountRef: input.accountRef,
      };
      moved.set(input.idempotencyKey, transfer);
      state.listed.push(transfer);
    }
    return transfer;
  };
  const provider = {
    name: 'bachs-sandbox',
    async sendCollectTransfer(input) {
      state.sends.push({ ...input });
      if (state.delayMs)
        await new Promise((done) => setTimeout(done, state.delayMs));
      const transfer = move(input);
      if (state.answers.shift() === 'lost')
        throw new UncertainProviderOutcomeError(
          input.idempotencyKey,
          'no answer',
          { cause: 'no_response' },
        );
      return { transferRef: transfer.transferRef, status: 'paid' };
    },
    async collectBack(input) {
      state.backs.push({ ...input });
      const transfer = move(input);
      return { transferRef: transfer.transferRef, status: 'paid' };
    },
    async listAccountTransfers(accountRef) {
      state.lists.push(accountRef);
      return state.listed
        .filter((t) => t.accountRef === accountRef)
        .map(({ transferRef, status, amountMinor, currency, group }) => ({
          transferRef,
          status,
          amountMinor,
          currency,
          group,
        }));
    },
    async payoutCapability() {
      return { status: 'active', requirementsDue: [] };
    },
  };
  return { provider, state };
}

const run = (provider, now) =>
  ops.runCollectTransfers(database.db, { provider, now });
const release = (now, more = {}) =>
  ops.releaseWaitingTransfers(database.db, { now, ...more });
const appRows = (appId) =>
  q(
    `SELECT id, kind, tip_id, profile_id, oauth_app_id, idempotency_key, status, account_reference,
            amount_minor::text AS amount, release_after, dispute_id
       FROM collect_transfers WHERE oauth_app_id = $1 ORDER BY created_at, kind DESC`,
    [appId],
  );
const linesOf = (operationKey) =>
  q(
    `SELECT a.code, e.oauth_app_id AS app, e.profile_id AS profile, e.side::text AS side,
            e.amount_minor::text AS amount
       FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.transaction_id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE t.operation_key = $1 ORDER BY a.code, e.side`,
    [operationKey],
  );
const balanceOf = (appId) =>
  database.db.transaction((tx) => ops.appBalanceIn(tx, appId));
/** Lets the tip's wait pass: the tip's share and the app's share are both due. */
const waitOver = (tip) =>
  q(`UPDATE collect_transfers SET release_after = $2 WHERE tip_id = $1`, [
    tip.tipId,
    at(-MIN),
  ]);
async function moveFee(app, tip, now = at(HOUR)) {
  await waitOver(tip);
  const { provider, state } = partner();
  assert.ok((await release(now)) >= 1);
  await run(provider, now);
  const [row] = (await appRows(app.appId)).filter((r) => r.kind === 'share');
  assert.equal(row.status, 'paid');
  return { provider, state, row };
}

const disputeEvent = (tip, over = {}) => ({
  kind: 'dispute',
  eventId: `evt_${randomUUID()}`,
  eventType: 'dispute.created',
  scope: 'platform',
  partnerDisputeId: tip.disputeRef,
  chargeReference: tip.chargeReference,
  providerReference: null,
  operationReference: null,
  status: 'open',
  amountMinor: TOTAL,
  currency: 'NGN',
  reason: 'fraudulent',
  respondBy: at(7 * DAY),
  feeMinor: null,
  feeCurrency: null,
  occurredAt: at(2 * HOUR),
  ...over,
});
const apply = (event, now) =>
  ops.applyDisputeEvent(database.db, { event, provider: 'bachs', now });
async function lose(tip, now = at(3 * HOUR)) {
  assert.equal((await apply(disputeEvent(tip), now)).outcome, 'opened');
  assert.equal(
    (
      await apply(
        disputeEvent(tip, {
          eventType: 'dispute.updated',
          status: 'lost',
          occurredAt: now,
        }),
        now,
      )
    ).outcome,
    'lost',
  );
  return (
    await q(
      `SELECT id, settled_at FROM disputes WHERE partner_dispute_id = $1`,
      [tip.disputeRef],
    )
  )[0];
}

const withdraw = async (app, amountMinor, more = {}) =>
  ops.requestAppEarningsWithdrawal(database.db, {
    clientId: app.clientId,
    ownerUserId: await userOf(TOBI),
    amountMinor,
    idempotencyKey: randomUUID(),
    provider: { name: 'bachs-sandbox' },
    now: at(5 * HOUR),
    ...more,
  });
const refusal = (promise) =>
  promise.then(
    () => 'accepted',
    (error) => error.code ?? error.message,
  );
const payoutOutcome = (payoutId, outcome, now = at(6 * HOUR)) =>
  ops.recordPayoutOutcome(database.db, {
    payoutId,
    provider: 'bachs',
    providerEventId: `evt_${randomUUID()}`,
    providerReference: `po_${randomUUID()}`,
    outcome,
    signatureVerified: true,
    payload: {},
    now,
  });

test('a paid tip holds the app’s fee for the app and schedules one app share, waiting as the tip’s does', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const payment = await linesOf(`payment.${tip.attemptId}`);
  assert.deepEqual(
    payment.filter((l) => l.app !== null),
    [
      {
        code: 'app_payable',
        app: app.appId,
        profile: null,
        side: 'credit',
        amount: String(APP_NET),
      },
      {
        code: 'held_for_recipients',
        app: app.appId,
        profile: null,
        side: 'debit',
        amount: String(APP_NET),
      },
    ],
  );
  const [tipShare] = await q(
    `SELECT release_after FROM collect_transfers
      WHERE tip_id = $1 AND kind = 'share' AND oauth_app_id IS NULL`,
    [tip.tipId],
  );
  const rows = await appRows(app.appId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'share');
  assert.equal(rows[0].tip_id, tip.tipId);
  assert.equal(rows[0].profile_id, null, 'the owner is the app, not a page');
  assert.equal(rows[0].idempotency_key, tip.key);
  assert.equal(rows[0].status, 'waiting');
  assert.equal(rows[0].amount, String(APP_NET));
  assert.deepEqual(rows[0].release_after, tipShare.release_after);
  // A repeat delivery schedules nothing more.
  assert.equal((await tip.reconcile()).applied ?? 0, 0);
  assert.equal((await appRows(app.appId)).length, 1);
  // Not moved yet: none of it is ready to withdraw.
  const balance = await balanceOf(app.appId);
  assert.equal(balance.balanceMinor, APP_NET);
  assert.equal(balance.availableMinor, 0n);
});

test('once the wait is over the fee moves to the owner’s account exactly once, under concurrent workers', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await waitOver(tip);
  assert.equal(
    await release(at(HOUR)),
    1,
    'only the app’s share: Ada has no bank',
  );
  const { provider, state } = partner();
  state.delayMs = 50;
  await Promise.all([
    run(provider, at(HOUR)),
    run(provider, at(HOUR)),
    run(provider, at(HOUR)),
  ]);
  assert.equal(state.sends.length, 1);
  assert.deepEqual(state.sends[0], {
    accountRef: TOBI_ACCOUNT,
    amountMinor: APP_NET,
    currency: 'NGN',
    idempotencyKey: tip.key,
  });
  const [row] = await appRows(app.appId);
  assert.equal(row.status, 'paid');
  assert.deepEqual(await linesOf(`collect_transfer.${row.id}`), [
    {
      code: 'held_for_recipients',
      app: app.appId,
      profile: null,
      side: 'credit',
      amount: String(APP_NET),
    },
    {
      code: 'provider_clearing',
      app: null,
      profile: null,
      side: 'debit',
      amount: String(APP_NET),
    },
  ]);
  const balance = await balanceOf(app.appId);
  assert.equal(balance.availableMinor, APP_NET, 'Ready to withdraw');
  // A later run sends nothing again.
  await run(provider, at(2 * HOUR));
  assert.equal(state.sends.length, 1);
});

test('a lost answer is read back by its group after the key window: paid once, never sent twice', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await waitOver(tip);
  await release(at(HOUR));
  const { provider, state } = partner();
  state.answers.push('lost');
  await run(provider, at(HOUR));
  assert.equal((await appRows(app.appId))[0].status, 'unknown');
  // A day and more later (the worker crashed; the partner forgot the key): read back, not resent.
  await run(provider, at(HOUR + 2 * DAY));
  const [row] = await appRows(app.appId);
  assert.equal(row.status, 'paid');
  assert.equal(state.sends.length, 1);
  assert.ok(state.lists.includes(TOBI_ACCOUNT));
  assert.equal(
    state.listed.filter((t) => t.group === tip.key).length,
    1,
    'one transfer in the group',
  );
});

test('an owner with no account keeps earning; fees wait, then move oldest first once verified', async () => {
  const app = await connectedApp();
  const first = await paidTip(app, at(0));
  const second = await paidTip(app, at(10 * MIN));
  await waitOver(first);
  await waitOver(second);
  const { provider, state } = partner();
  assert.equal(await release(at(HOUR)), 0);
  await run(provider, at(HOUR));
  assert.equal(state.sends.length, 0);
  const view = await ops.appEarnings(database.db, {
    clientId: app.clientId,
    ownerUserId: await userOf(TOBI),
    now: at(HOUR),
  });
  assert.equal(view.payout.setupNeeded, true, 'PAYOUT_SETUP_NEEDED');
  assert.equal(await refusal(withdraw(app, APP_NET)), 'PAYOUT_SETUP_NEEDED');
  // Tobi verifies: his waiting fees are released for him (as verification releases his own tips').
  await ownerVerified();
  assert.equal(await release(at(2 * HOUR), { profileId: TOBI.id }), 2);
  await run(provider, at(2 * HOUR));
  assert.deepEqual(
    state.sends.map((s) => s.idempotencyKey),
    [first.key, second.key],
  );
});

test('a lost dispute after the fee moved takes the app’s part back with a back transfer from the owner’s account', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  const { provider, state } = await moveFee(app, tip);
  const dispute = await lose(tip);
  assert.equal(dispute.settled_at, null, 'waits for the money to come back');
  const back = (await appRows(app.appId)).find((r) => r.kind === 'back');
  assert.equal(back.idempotency_key, `tipme-appfee-back-${dispute.id}`);
  assert.equal(back.account_reference, TOBI_ACCOUNT);
  assert.equal(back.amount, String(APP_NET));
  assert.equal(back.profile_id, null);
  // Not withdrawable while it is being taken back.
  assert.equal((await balanceOf(app.appId)).availableMinor, 0n);
  await run(provider, at(4 * HOUR));
  assert.equal(state.backs.length, 1);
  assert.equal(state.backs[0].idempotencyKey, back.idempotency_key);
  await ops.runDisputeSteps(database.db, { now: at(5 * HOUR) });
  const [settled] = await q(`SELECT settled_at FROM disputes WHERE id = $1`, [
    dispute.id,
  ]);
  assert.ok(settled.settled_at);
  const loss = await linesOf(`dispute_loss.${dispute.id}`);
  assert.deepEqual(
    loss.filter((l) => l.app !== null),
    [
      {
        code: 'app_payable',
        app: app.appId,
        profile: null,
        side: 'debit',
        amount: String(APP_NET),
      },
      {
        code: 'held_for_recipients',
        app: app.appId,
        profile: null,
        side: 'credit',
        amount: String(APP_NET),
      },
    ],
  );
  const balance = await balanceOf(app.appId);
  assert.equal(balance.balanceMinor, 0n);
  assert.deepEqual(
    await q(`SELECT 1 FROM issues WHERE kind = 'balance_below_zero'`),
    [],
  );
});

test('a lost dispute before the fee moved cancels the app’s share: nothing is sent', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const dispute = await lose(tip);
  assert.ok(dispute.settled_at);
  const [row] = await appRows(app.appId);
  assert.equal(row.status, 'cancelled');
  assert.equal((await balanceOf(app.appId)).balanceMinor, 0n);
});

test('a refund keeps the fee: the app’s share is untouched and still moves', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  const [{ id: staffUserId }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`appfee.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
    [staffUserId],
  );
  await setSwitch(database.pool, 'tip_refunds', true);
  const refund = await database.db.transaction((tx) =>
    ops.askTipRefund(tx, {
      tipId: tip.tipId,
      staffUserId,
      approvedBy: null,
      reason: 'Supporter asked',
      now: at(30 * MIN),
    }),
  );
  // The refund is the tip less TipMe's fee: the app's fee is not part of it.
  assert.ok(BigInt(refund.amountMinor) <= TIP);
  // Ada's own share is held for the refund; the app's is not.
  const [adaShare] = await q(
    `SELECT status FROM collect_transfers WHERE tip_id = $1 AND kind = 'share' AND oauth_app_id IS NULL`,
    [tip.tipId],
  );
  assert.equal(adaShare.status, 'review');
  assert.equal((await appRows(app.appId))[0].status, 'waiting');
  const { state } = await moveFee(app, tip);
  assert.equal(state.sends.length, 1);
  assert.equal(
    (await appRows(app.appId)).filter((r) => r.kind === 'back').length,
    0,
  );
  assert.equal((await balanceOf(app.appId)).availableMinor, APP_NET);
  // F10 (round 4): staff see the refund as its own line, "fee kept", for ₦0.
  const ops10 = await ops.opsAppEarnings(database.db, app.appId, {
    lines: true,
  });
  const kept = ops10.lines.filter((l) => l.kind === 'refund_kept');
  assert.deepEqual(
    kept.map(({ tip: t, amountMinor, payout }) => ({ t, amountMinor, payout })),
    [{ t: tip.tipId, amountMinor: '0', payout: null }],
  );
});

test('withdraw: a normal payout from the owner’s account that touches only app_payable; a failure gives it all back', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  assert.equal(await refusal(withdraw(app, 199_999n)), 'WITHDRAWAL_TOO_SMALL');
  assert.equal(
    await refusal(withdraw(app, APP_NET + 1n)),
    'INSUFFICIENT_BALANCE',
  );
  const result = await withdraw(app, APP_NET);
  const [payout] = await q(
    `SELECT oauth_app_id, profile_id, amount_minor::text AS amount, user_fee_minor::text AS fee,
            fee_payer, account_reference, status, destination_id IS NOT NULL AS has_destination
       FROM payouts WHERE id = $1`,
    [result.payoutId],
  );
  assert.deepEqual(payout, {
    oauth_app_id: app.appId,
    profile_id: null,
    amount: String(APP_NET - 5_000n),
    fee: '5000',
    fee_payer: 'user',
    account_reference: TOBI_ACCOUNT,
    status: 'REQUESTED',
    has_destination: true,
  });
  assert.equal((await balanceOf(app.appId)).availableMinor, 0n);
  // A returned payout: the amount and the fee are back.
  await payoutOutcome(result.payoutId, 'failed');
  assert.equal((await balanceOf(app.appId)).availableMinor, APP_NET);
  // Again, and paid: only app_payable moves.
  const again = await withdraw(app, APP_NET);
  await payoutOutcome(again.payoutId, 'paid');
  const lines = [
    ...(await linesOf(`payout.${again.payoutId}`)),
    ...(await linesOf(`payout-user-fee.${again.payoutId}`)),
  ];
  assert.ok(lines.length >= 4);
  assert.ok(
    lines.every(
      (l) =>
        (l.code === 'app_payable' && l.app === app.appId) ||
        l.code === 'provider_clearing',
    ),
    JSON.stringify(lines),
  );
  assert.equal(
    lines.some((l) => l.code === 'recipient_payable'),
    false,
  );
  const balance = await balanceOf(app.appId);
  assert.equal(balance.balanceMinor, 0n);
});

test('withdraw needs the owner’s verification and bank-name check', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified({ nameCheck: 'review' });
  await moveFee(app, tip);
  assert.equal(
    await refusal(withdraw(app, APP_NET)),
    'PAYOUT_DESTINATION_NEEDED',
  );
  await q(`UPDATE payout_destinations SET name_check = 'approved'`);
  await q(`UPDATE profiles SET collect_verified_at = NULL WHERE id = $1`, [
    TOBI.id,
  ]);
  assert.equal(await refusal(withdraw(app, APP_NET)), 'PAYOUT_SETUP_NEEDED');
  // Someone else's account: the app isn't theirs.
  assert.equal(
    await refusal(withdraw(app, APP_NET, { ownerUserId: await userOf(ADA) })),
    'OAUTH_APP_NOT_FOUND',
  );
});

test('with the withdrawal PIN on, App earnings take the owner’s PIN; a retry is never judged; a PIN replaced meanwhile stops it', async (t) => {
  t.after(() => setSwitch(database.pool, 'withdrawal_pin', false));
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const sealing = ops.mailSealing(Buffer.alloc(32, 7));
  const secret = 'test-auth-code-secret-at-least-32-chars!';
  const userId = await userOf(TOBI);
  await q(
    `UPDATE users SET email = 'tobi-app@example.test', email_verified_at = now() WHERE id = $1`,
    [userId],
  );
  const setPin = async (pin) => {
    await ops.requestWithdrawalPinCode(database.db, sealing, {
      userId,
      secret,
    });
    const [mail] = (
      await queuedMail(database.db, sealing, { limit: 100 })
    ).filter((sent) => sent.type === 'withdrawal_pin_code');
    return ops.setWithdrawalPin(database.db, sealing, {
      userId,
      code: mail.data.code,
      pin,
      secret,
    });
  };
  const withPin = (entered, more = {}) =>
    withdraw(app, APP_NET, { pin: { entered, secret, sealing }, ...more });
  await setSwitch(database.pool, 'withdrawal_pin', true);
  assert.equal(await refusal(withPin('4826')), 'WITHDRAWAL_PIN_NOT_SET');
  assert.equal((await setPin('4826')).status, 'set');
  assert.equal(
    await refusal(withdraw(app, APP_NET)),
    'WITHDRAWAL_PIN_REQUIRED',
  );
  assert.equal(await refusal(withPin('9043')), 'WITHDRAWAL_PIN_WRONG');
  assert.equal((await q('SELECT 1 FROM payouts')).length, 0);

  // Checked right, then the app is held by another transaction while the PIN is replaced.
  const other = await database.pool.connect();
  try {
    await other.query('BEGIN');
    await other.query('SELECT 1 FROM oauth_apps WHERE id = $1 FOR UPDATE', [
      app.appId,
    ]);
    const waiting = refusal(withPin('4826'));
    for (;;) {
      const [{ n }] = await q(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (n > 0) break;
      await new Promise((done) => setTimeout(done, 20));
    }
    assert.equal((await setPin('7391')).status, 'reset');
    await other.query('COMMIT');
    assert.equal(await waiting, 'WITHDRAWAL_PIN_WAIT');
  } finally {
    other.release();
  }
  assert.equal((await q('SELECT 1 FROM payouts')).length, 0);

  await q('UPDATE withdrawal_pins SET wait_until = NULL');
  const key = randomUUID();
  const made = await withPin('7391', { idempotencyKey: key });
  const again = await withPin('9043', { idempotencyKey: key });
  assert.equal(again.payoutId, made.payoutId);
  assert.equal(
    (await q('SELECT failures FROM withdrawal_pins'))[0].failures,
    0,
  );
});

test('two withdrawals at once cannot overdraw the app', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const outcomes = await Promise.all([
    refusal(withdraw(app, APP_NET)),
    refusal(withdraw(app, APP_NET)),
  ]);
  assert.deepEqual(outcomes.sort(), ['INSUFFICIENT_BALANCE', 'accepted']);
  const [{ n }] = await q(
    `SELECT count(*)::int AS n FROM payouts WHERE oauth_app_id = $1`,
    [app.appId],
  );
  assert.equal(n, 1);
});

test('a loss after the owner withdrew: below zero blocks withdrawals; a new fee fills it', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const out = await withdraw(app, APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  const dispute = await lose(tip);
  // Nothing of it is left in the account for the app: no back transfer, booked at once.
  assert.ok(dispute.settled_at);
  assert.equal(
    (await appRows(app.appId)).filter((r) => r.kind === 'back').length,
    0,
  );
  assert.equal((await balanceOf(app.appId)).balanceMinor, -APP_NET);
  assert.equal(
    (await q(`SELECT 1 FROM issues WHERE kind = 'balance_below_zero'`)).length,
    1,
  );
  assert.equal(await refusal(withdraw(app, 200_000n)), 'BALANCE_BELOW_ZERO');
  // The next fee fills the hole: back to zero, no longer below. It repays TipMe, so it stays
  // with TipMe (review I-9) rather than moving to the owner.
  const next = await paidTip(app, at(7 * HOUR));
  assert.equal(
    (await appRows(app.appId)).find((r) => r.tip_id === next.tipId).status,
    'cancelled',
  );
  assert.equal((await balanceOf(app.appId)).balanceMinor, 0n);
  assert.notEqual(await refusal(withdraw(app, 200_000n)), 'BALANCE_BELOW_ZERO');
});

/* ------------------------------------------------------------------ fix round 4 (review) */

/** The supporter's whole payment on the tip: what a lost dispute is shared out against. */
const paidOf = async (tip) =>
  (await linesOf(`payment.${tip.attemptId}`))
    .filter((l) => l.side === 'debit')
    .reduce((sum, l) => sum + BigInt(l.amount), 0n);
const adaShare = async (tip) =>
  (
    await q(
      `SELECT id, status, review_reason, amount_minor::text AS amount FROM collect_transfers
        WHERE tip_id = $1 AND kind = 'share' AND oauth_app_id IS NULL`,
      [tip.tipId],
    )
  )[0];

test('I-7: a staff hold on the tip’s share holds its app fee; releasing it releases both', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  const share = await adaShare(tip);
  assert.equal(
    await ops.holdCollectTransfer(database.db, {
      transferId: share.id,
      now: at(10 * MIN),
    }),
    true,
  );
  await waitOver(tip);
  assert.equal(await release(at(HOUR)), 0, 'the app fee is held with the tip');
  assert.equal((await appRows(app.appId))[0].status, 'waiting');
  assert.equal(
    await ops.retryCollectTransfer(database.db, {
      transferId: share.id,
      now: at(2 * HOUR),
    }),
    'waiting',
  );
  assert.equal(await release(at(2 * HOUR)), 1, 'released: the app fee moves');
  assert.equal((await appRows(app.appId))[0].status, 'ready');
});

test('I-7: a tip whose wait was extended keeps its app fee waiting too', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await waitOver(tip);
  await q(
    `UPDATE collect_transfers SET release_after = $2
      WHERE tip_id = $1 AND oauth_app_id IS NULL AND kind = 'share'`,
    [tip.tipId, at(DAY)],
  );
  assert.equal(await release(at(HOUR)), 0);
  assert.equal(await release(at(DAY + MIN)), 1);
});

test('I-7: a same-bank review or a name recheck on the person tipped holds the app fee', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await waitOver(tip);
  await q(`UPDATE profiles SET collect_name_recheck_at = $2 WHERE id = $1`, [
    ADA.id,
    at(0),
  ]);
  assert.equal(await release(at(HOUR)), 0);
  await q(`UPDATE profiles SET collect_name_recheck_at = NULL WHERE id = $1`, [
    ADA.id,
  ]);
  await q(
    `UPDATE collect_transfers SET status = 'review', review_reason = 'same_bank'
      WHERE tip_id = $1 AND oauth_app_id IS NULL AND kind = 'share'`,
    [tip.tipId],
  );
  assert.equal(await release(at(HOUR)), 0);
});

test('I-8: a partial lost dispute takes the app’s part in proportion, never from the person tipped', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const paid = await paidOf(tip);
  const before = BigInt((await adaShare(tip)).amount);
  const disputed = TOTAL / 2n;
  const appPart = (disputed * APP_NET) / paid;
  assert.ok(appPart > 0n);
  assert.equal(
    (await apply(disputeEvent(tip, { amountMinor: disputed }), at(2 * HOUR)))
      .outcome,
    'opened',
  );
  await apply(
    disputeEvent(tip, {
      amountMinor: disputed,
      eventType: 'dispute.updated',
      status: 'lost',
      occurredAt: at(3 * HOUR),
    }),
    at(3 * HOUR),
  );
  const [row] = await appRows(app.appId);
  assert.equal(BigInt(row.amount), APP_NET - appPart, 'the app gives its part');
  assert.equal(
    BigInt((await adaShare(tip)).amount),
    before - (disputed - appPart),
    'the person gives only the rest',
  );
  assert.equal((await balanceOf(app.appId)).balanceMinor, APP_NET - appPart);
});

test('I-9: after TipMe covered a shortfall, the next fees repay TipMe first, then move to the owner', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const out = await withdraw(app, APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  await lose(tip);
  assert.equal((await balanceOf(app.appId)).balanceMinor, -APP_NET);
  // The next fee stays with TipMe: it repays what TipMe covered, and nothing is sent.
  const next = await paidTip(app, at(7 * HOUR));
  const repaid = await linesOf(`app_fee_repay.${next.tipId}`);
  assert.deepEqual(repaid, [
    {
      code: 'held_for_recipients',
      app: app.appId,
      profile: null,
      side: 'credit',
      amount: String(APP_NET),
    },
    {
      code: 'platform_clearing',
      app: null,
      profile: null,
      side: 'debit',
      amount: String(APP_NET),
    },
  ]);
  const nextRow = (await appRows(app.appId)).find(
    (r) => r.tip_id === next.tipId,
  );
  assert.equal(nextRow.status, 'cancelled');
  await waitOver(next);
  const { provider, state } = partner();
  await release(at(8 * HOUR));
  await run(provider, at(8 * HOUR));
  assert.equal(state.sends.length, 0);
  const balance = await balanceOf(app.appId);
  assert.equal(balance.balanceMinor, 0n);
  assert.equal(balance.heldMinor, 0n);
  // Cleared: the fee after that moves to the owner in full.
  const third = await paidTip(app, at(9 * HOUR));
  assert.deepEqual(await linesOf(`app_fee_repay.${third.tipId}`), []);
  const { state: s3 } = await moveFee(app, third, at(10 * HOUR));
  assert.equal(s3.sends[0].amountMinor, APP_NET);
});

test('I-9: fees already waiting when TipMe covers a shortfall repay it first', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const out = await withdraw(app, APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  const waitingTip = await paidTip(app, at(2 * HOUR));
  await lose(tip);
  const repaid = await linesOf(`app_fee_repay.${waitingTip.tipId}`);
  assert.equal(repaid.length, 2);
  const row = (await appRows(app.appId)).find(
    (r) => r.tip_id === waitingTip.tipId && r.kind === 'share',
  );
  assert.equal(row.status, 'cancelled');
  assert.equal((await balanceOf(app.appId)).balanceMinor, 0n);
});

test('N-2 (round 5): a fee partly used to repay one loss still repays the next loss from what is left', async () => {
  const app = await connectedApp();
  const first = await paidTip(app);
  const second = await paidTip(app);
  await ownerVerified();
  await moveFee(app, first);
  await moveFee(app, second);
  const out = await withdraw(app, 2n * APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  // One fee still waiting: it is what repays TipMe.
  const waiting = await paidTip(app, at(2 * HOUR));
  const loseHalf = async (tip, now) => {
    const disputed = TOTAL / 2n;
    await apply(disputeEvent(tip, { amountMinor: disputed }), now);
    await apply(
      disputeEvent(tip, {
        amountMinor: disputed,
        eventType: 'dispute.updated',
        status: 'lost',
        occurredAt: now,
      }),
      now,
    );
    return (disputed * APP_NET) / (await paidOf(tip));
  };
  const waitingRow = async () =>
    (await appRows(app.appId)).find(
      (r) => r.tip_id === waiting.tipId && r.kind === 'share',
    );
  const repaidFrom = async () =>
    (
      await q(
        `SELECT COALESCE(SUM(e.amount_minor), 0)::text AS total
           FROM ledger_entries e
           JOIN ledger_transactions t ON t.id = e.transaction_id
           JOIN ledger_accounts a ON a.id = e.account_id
          WHERE t.operation_key LIKE $1 AND a.code = 'held_for_recipients' AND e.side = 'credit'`,
        [`app_fee_repay.${waiting.tipId}%`],
      )
    )[0].total;
  const part1 = await loseHalf(first, at(7 * HOUR));
  assert.ok(part1 > 0n && part1 < APP_NET, 'the first loss uses only part');
  assert.equal(BigInt((await waitingRow()).amount), APP_NET - part1);
  assert.equal(BigInt(await repaidFrom()), part1);
  // The second loss takes what is left of the same fee before anything goes to the owner.
  const part2 = await loseHalf(second, at(8 * HOUR));
  const take2 = part2 < APP_NET - part1 ? part2 : APP_NET - part1;
  assert.equal(BigInt(await repaidFrom()), part1 + take2);
  const row = await waitingRow();
  if (take2 === APP_NET - part1) assert.equal(row.status, 'cancelled');
  else assert.equal(BigInt(row.amount), APP_NET - part1 - take2);
  // Nothing of that fee moves to the owner while TipMe is still out of pocket.
  await waitOver(waiting);
  const { provider, state } = partner();
  await release(at(9 * HOUR));
  await run(provider, at(9 * HOUR));
  assert.equal(state.sends.length, 0);
});

test('I-10: releasing a closed dispute’s hold releases the person’s share, not the app’s', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  assert.equal(
    (await apply(disputeEvent(tip), at(2 * HOUR))).outcome,
    'opened',
  );
  await apply(
    disputeEvent(tip, {
      eventType: 'dispute.closed',
      status: 'closed',
      occurredAt: at(3 * HOUR),
    }),
    at(3 * HOUR),
  );
  await ops.runDisputeSteps(database.db, { now: at(3 * HOUR) });
  const held = await adaShare(tip);
  assert.equal(held.status, 'review');
  const [dispute] = await q(
    `SELECT id FROM disputes WHERE partner_dispute_id = $1`,
    [tip.disputeRef],
  );
  await database.db.transaction((tx) =>
    ops.releaseDisputeHold(tx, { disputeId: dispute.id, now: at(4 * HOUR) }),
  );
  assert.notEqual((await adaShare(tip)).status, 'review');
  await waitOver(tip);
  assert.ok((await release(at(5 * HOUR))) >= 1);
  assert.equal((await appRows(app.appId))[0].status, 'ready');
});

test('I-12: a loss while a withdrawal is in flight opens the below-zero issue', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  await withdraw(app, APP_NET);
  await lose(tip);
  assert.equal(
    (await q(`SELECT 1 FROM issues WHERE kind = 'balance_below_zero'`)).length,
    1,
  );
});

test('I-6: App earnings withdrawals obey the owner’s You collect limits and share their daily total', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  // A first withdrawal cap below the amount.
  const settings = (firstCap, from) =>
    q(
      `INSERT INTO collect_settings (id, cap_minor, cap_days, reminder_days, delay_hours, delay_for_days,
         first_withdrawal_cap_minor, new_daily_limit_minor, new_daily_limit_days,
         reserve_warning_minor, reserve_critical_minor, effective_from, reason)
       VALUES ($1, 5000000, 14, ARRAY[3], 0, 0, $2, 20000000, 90, 2, 1, $3, 'Test')`,
      [randomUUID(), firstCap, from],
    );
  await settings(200_000, at(-2 * DAY));
  assert.equal(await refusal(withdraw(app, APP_NET)), 'WITHDRAWAL_FIRST_CAP');
  // Tobi's tip withdrawals today leave ₦1,000 of the ₦200k day.
  await q(
    `INSERT INTO payouts (id, profile_id, amount_minor, currency, status, idempotency_key,
       request_fingerprint)
     VALUES ($1, $2, 19900000, 'NGN', 'PAID', $3, $3)`,
    [randomUUID(), TOBI.id, randomUUID()],
  );
  assert.equal(await refusal(withdraw(app, APP_NET)), 'WITHDRAWAL_DAILY_LIMIT');
  await q(`DELETE FROM payouts WHERE profile_id = $1`, [TOBI.id]);
  // And an app withdrawal counts against the owner’s own day and first withdrawal.
  await settings(5_000_000, at(-DAY));
  await withdraw(app, APP_NET);
  const room = await database.db.transaction((tx) =>
    ops.collectWithdrawalRoom(tx, TOBI.id, new Date()),
  );
  assert.equal(room.firstCapMinor, null, 'no longer a first withdrawal');
  assert.equal(room.dailyLeftMinor, 20_000_000n - APP_NET);
});

test('M-4: the last of App earnings under ₦2,000 can still be withdrawn in full', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const first = await withdraw(app, 200_000n);
  await payoutOutcome(first.payoutId, 'paid');
  const left = APP_NET - 200_000n; // ₦450
  assert.equal(await refusal(withdraw(app, 20_000n)), 'WITHDRAWAL_TOO_SMALL');
  assert.equal(await refusal(withdraw(app, left)), 'accepted');
});

test('I-4: an app with App earnings, fees on their way or below zero can’t be deleted', async () => {
  const app = await connectedApp();
  const owner = await userOf(TOBI);
  const del = () =>
    refusal(ops.deleteOAuthApp(database.db, owner, app.clientId, at(HOUR)));
  const tip = await paidTip(app);
  assert.equal(await del(), 'OAUTH_APP_HAS_EARNINGS', 'a fee still waiting');
  await ownerVerified();
  await moveFee(app, tip);
  assert.equal(await del(), 'OAUTH_APP_HAS_EARNINGS', 'Ready to withdraw');
  const out = await withdraw(app, APP_NET);
  assert.equal(await del(), 'OAUTH_APP_HAS_EARNINGS', 'a withdrawal in flight');
  await payoutOutcome(out.payoutId, 'paid');
  await lose(tip);
  assert.equal(await del(), 'OAUTH_APP_HAS_EARNINGS', 'below zero');
  // Filled again by a new fee (which repays TipMe): nothing left, so it can go.
  await paidTip(app, at(7 * HOUR));
  assert.equal(await del(), 'accepted');
});

test('I-11: an app payout takes the owner’s account lock to claim a fee top-up, as their tip payouts do', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const out = await withdraw(app, APP_NET);
  await q(
    `INSERT INTO provider_fee_credits (account_reference, provider, currency, amount_minor,
       transfer_reference, payout_id)
     VALUES ($1, 'bachs', 'NGN', 5000, 'tr_fee_1', $2)`,
    [TOBI_ACCOUNT, out.payoutId],
  );
  const [payout] = await database.db
    .select()
    .from(ops.schema.payouts)
    .where(eq(ops.schema.payouts.id, out.payoutId));
  // Tobi's own tip payout is choosing a top-up on the same account: it holds his profile.
  const held = await database.pool.connect();
  try {
    await held.query('BEGIN');
    await held.query('SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE', [
      TOBI.id,
    ]);
    let done = false;
    const claim = ops
      .claimFeeCredit(database.db, payout, TOBI_ACCOUNT, 5_000n)
      .then((ref) => {
        done = true;
        return ref;
      });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(done, false, 'waits for the account’s lock');
    await held.query('COMMIT');
    assert.equal(await claim, 'tr_fee_1');
  } finally {
    held.release();
  }
});

test('M-5: F2 says set up only when the receive-only account takes manual payouts, as Withdraw needs', async () => {
  const app = await connectedApp();
  await ownerVerified();
  await q(
    `UPDATE payment_accounts SET manual_payouts_at = NULL WHERE profile_id = $1`,
    [TOBI.id],
  );
  const owner = await userOf(TOBI);
  const read = () =>
    ops.appEarnings(database.db, {
      clientId: app.clientId,
      ownerUserId: owner,
      now: at(HOUR),
    });
  assert.equal((await read()).payout.setupNeeded, true);
  await q(
    `UPDATE payment_accounts SET manual_payouts_at = $2 WHERE profile_id = $1`,
    [TOBI.id, at(-DAY)],
  );
  assert.equal((await read()).payout.setupNeeded, false);
});

test('M-6: recon reports an app-fee transfer the partner lists that TipMe never moved', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await waitOver(tip);
  await release(at(HOUR));
  const { provider, state } = partner();
  await run(provider, at(HOUR));
  assert.equal((await appRows(app.appId))[0].status, 'paid');
  const stray = `tipme-appfee-${randomUUID()}`;
  state.listed.push({
    transferRef: 'tr_stray',
    status: 'paid',
    amountMinor: APP_NET,
    currency: 'NGN',
    group: stray,
    accountRef: TOBI_ACCOUNT,
  });
  await ops.reconcileCollect(database.db, {
    provider: { ...provider, listDisputes: async () => [] },
    day: new Date(),
  });
  const raised = await q(
    `SELECT dedupe_key FROM issues WHERE kind = 'collect_recon_mismatch' ORDER BY dedupe_key`,
  );
  assert.deepEqual(
    raised.map((r) => r.dedupe_key),
    [`collect_recon.transfer.${stray}.extra`],
  );
});

test('F3: a withdrawal that came back is named in the view until the next one is made', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const owner = await userOf(TOBI);
  const read = () =>
    ops.appEarnings(database.db, {
      clientId: app.clientId,
      ownerUserId: owner,
    });
  assert.equal((await read()).returned, null);
  const first = await withdraw(app, APP_NET);
  assert.equal((await read()).returned, null, 'on its way, not back');
  await payoutOutcome(first.payoutId, 'failed');
  const view = await read();
  assert.equal(view.returned.amountMinor, String(APP_NET));
  assert.equal(typeof view.returned.at, 'string');
  // A new withdrawal replaces it.
  await withdraw(app, APP_NET);
  assert.equal((await read()).returned, null);
});

test('N-3 (round 5): money landing on a deleted app stays visible and withdrawable by its owner', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  // The owner deleted it while a supporter was already paying (the payment lands after).
  await q(`UPDATE oauth_apps SET deleted_at = $2 WHERE id = $1`, [
    app.appId,
    at(HOUR),
  ]);
  const owner = await userOf(TOBI);
  const list = await ops.listOwnerApps(database.db, owner);
  assert.equal(
    list.apps.some((a) => a.clientId === app.clientId),
    false,
    'not among the apps the plan counts',
  );
  const deleted = list.deleted.find((a) => a.clientId === app.clientId);
  assert.ok(deleted, 'listed as a deleted app with App earnings');
  assert.equal(typeof deleted.deletedAt, 'string');
  const view = await ops.findOwnerApp(database.db, owner, app.clientId);
  assert.equal(view?.clientId, app.clientId);
  assert.equal(typeof view?.deletedAt, 'string');
  const earnings = await ops.appEarnings(database.db, {
    clientId: app.clientId,
    ownerUserId: owner,
  });
  assert.equal(earnings?.readyMinor, String(APP_NET));
  const out = await withdraw(app, APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  // Nothing left: it is gone from the list, as a deleted app is.
  const after = await ops.listOwnerApps(database.db, owner);
  assert.equal(after.deleted.length, 0);
  assert.equal(await ops.findOwnerApp(database.db, owner, app.clientId), null);
});

test('an app withdrawal said failed after it was paid: one issue for staff, App earnings unchanged', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  await ownerVerified();
  await moveFee(app, tip);
  const out = await withdraw(app, APP_NET);
  await payoutOutcome(out.payoutId, 'paid');
  const earnings = () =>
    q(
      `SELECT e.side, e.amount_minor FROM ledger_entries e
         JOIN ledger_accounts a ON a.id = e.account_id
        WHERE a.code = 'app_payable' ORDER BY e.id`,
    );
  const before = await earnings();
  await payoutOutcome(out.payoutId, 'failed');
  await payoutOutcome(out.payoutId, 'failed');
  assert.deepEqual(await earnings(), before);
  const rows = await q(
    `SELECT id FROM issues WHERE kind = 'payout_conflict' AND subject->>'payoutId' = $1`,
    [out.payoutId],
  );
  assert.equal(rows.length, 1);
});

test('closing the owner’s account waits for their apps’ money; a balance below zero doesn’t stop it', async () => {
  const app = await connectedApp();
  const owner = await userOf(TOBI);
  const close = () =>
    refusal(
      ops.deleteAccount(database.db, {
        userId: owner,
        sealing: ops.mailSealing(Buffer.alloc(32, 7)),
        now: at(HOUR),
      }),
    );
  const tip = await paidTip(app);
  assert.equal(await close(), 'OAUTH_APP_HAS_EARNINGS', 'a fee still waiting');
  await ownerVerified();
  await moveFee(app, tip);
  assert.equal(await close(), 'OAUTH_APP_HAS_EARNINGS', 'Ready to withdraw');
  const out = await withdraw(app, APP_NET);
  assert.equal(await close(), 'OAUTH_APP_HAS_EARNINGS', 'on its way to them');
  await payoutOutcome(out.payoutId, 'paid');
  await lose(tip);
  // What an app owes is like what a page owes: it is kept in the records and holds nobody back.
  assert.equal(await close(), 'accepted');
});
