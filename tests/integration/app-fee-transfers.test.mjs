import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { UncertainProviderOutcomeError } from '../../packages/payments/dist/index.js';
import { setSwitch } from './helpers.mjs';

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
  // The next fee fills the hole: back to zero, no longer below.
  const next = await paidTip(app, at(7 * HOUR));
  await moveFee(app, next, at(8 * HOUR));
  assert.equal((await balanceOf(app.appId)).balanceMinor, 0n);
  assert.notEqual(await refusal(withdraw(app, 200_000n)), 'BALANCE_BELOW_ZERO');
});
