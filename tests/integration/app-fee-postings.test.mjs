import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { postLedgerTransaction } from '../../packages/database/dist/operations/ledger.js';
import { buildPayoutPosting } from '../../packages/domain/dist/index.js';
import { setSwitch } from './helpers.mjs';

/*
 * Public API step 9 (plan Task 5, Review Focus 2 and 3): the app fee in the ledger. A paid collect
 * tip with an app fee credits the app's own `app_payable` (fee less processing when the app pays
 * it); a repeat delivery books nothing twice; a lost dispute takes the app's part in proportion, and
 * one taken after the app withdrew leaves its balance below zero with one issue. A test-only cap
 * (1234 bps) is stored; no number here is a real cap. No partner is called: a fake answers instead.
 */

const [ADA, TOBI] = ops.DEMO_PROFILES;
const TIP = 1_000_000n; // ₦10,000 on Free: TipMe keeps 5%.
const NET = 950_000n;
const FEE = 50_000n; // the app's 5%
const PROCESSING = 1_000n; // 2% card rate on the fee (the coded default)
const TOTAL = TIP + FEE;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T0 = new Date(Math.floor(Date.now() / MIN) * MIN - 3 * DAY);
const at = (ms) => new Date(T0.getTime() + ms);
const ID = () => randomBytes(12).toString('hex').slice(0, 24);

let database;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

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
  await q(`UPDATE profiles SET created_at = $1`, [at(-30 * DAY)]);
});

/** Tobi's app, which Ada connected allowing 5%, and a test-only cap. */
async function connectedApp({ payer = 'app' } = {}) {
  const [{ user_id: adaUser }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA.id],
  );
  const [{ user_id: tobiUser }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI.id],
  );
  // I-3 (owner, 21 Dec 2026, option 1): Tobi owns the app; only an owner on You collect charges a fee.
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    TOBI.id,
  ]);
  const appId = randomUUID();
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash, review_state, fee_kind, fee_bps)
     VALUES ($1, $2, $3, 'Example Books', 'server', 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['checkouts:write'], $4, 'reviewed', 'percent', 500)`,
    [appId, `app_${ID()}`, tobiUser, randomBytes(32)],
  );
  const grantId = randomUUID();
  await q(
    `INSERT INTO oauth_grants (id, public_id, app_id, user_id, mode, scopes, allowed_at,
       allowed_fee_kind, allowed_fee_bps)
     VALUES ($1, $2, $3, $4, 'live', ARRAY['checkouts:write'], now(), 'percent', 500)`,
    [grantId, `grant_${ID()}`, appId, adaUser],
  );
  await q(
    `INSERT INTO app_fee_cap_settings (id, cap_bps, processing_payer, effective_from, reason)
     VALUES ($1, 1234, $2, $3, 'Test-only cap.')`,
    [randomUUID(), payer, at(-DAY)],
  );
  return { appId, grantId };
}

/** A paid collect tip to Ada made by the app's checkout, read back by reconciliation. */
async function paidTip(app, settledAt = T0) {
  const { db } = database;
  await q(`UPDATE profiles SET collection_mode = 'collect' WHERE id = $1`, [
    ADA.id,
  ]);
  const quote = await ops.createQuote(db, {
    handle: ADA.handle,
    tipMinor: TIP,
    currency: 'NGN',
    app: { ...app, asked: null, feesOn: true },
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
            feeMinor: 21_000n,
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
  };
}

const linesOf = (operationKey) =>
  q(
    `SELECT a.code, e.oauth_app_id AS app, e.side::text AS side,
            e.amount_minor::text AS amount
       FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.transaction_id
       JOIN ledger_accounts a ON a.id = e.account_id
      WHERE t.operation_key = $1 ORDER BY a.code, e.side`,
    [operationKey],
  );
const appBalance = async (appId) =>
  BigInt(
    (
      await q(
        `SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS b
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
          WHERE a.code = 'app_payable' AND e.oauth_app_id = $1`,
        [appId],
      )
    )[0].b,
  );
const balanced = async (operationKey) => {
  const lines = await linesOf(operationKey);
  const total = (side) =>
    lines
      .filter((l) => l.side === side)
      .reduce((t, l) => t + BigInt(l.amount), 0n);
  assert.equal(total('debit'), total('credit'), operationKey);
  return lines;
};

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
  occurredAt: at(HOUR),
  ...over,
});
const apply = (event, now = at(HOUR)) =>
  ops.applyDisputeEvent(database.db, { event, provider: 'bachs', now });
async function lose(tip, amountMinor = TOTAL) {
  assert.equal(
    (await apply(disputeEvent(tip, { amountMinor }))).outcome,
    'opened',
  );
  assert.equal(
    (
      await apply(
        disputeEvent(tip, {
          amountMinor,
          eventType: 'dispute.updated',
          status: 'lost',
          occurredAt: at(2 * HOUR),
        }),
        at(2 * HOUR),
      )
    ).outcome,
    'lost',
  );
  const [row] = await q(
    `SELECT id, settled_at FROM disputes WHERE partner_dispute_id = $1`,
    [tip.disputeRef],
  );
  assert.ok(row.settled_at, 'the loss is booked');
  return row.id;
}

test('a paid collect tip credits the app’s fee less processing; a repeat books nothing twice', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const lines = await balanced(`payment.${tip.attemptId}`);
  const appLines = lines.filter((l) => l.code === 'app_payable');
  assert.deepEqual(appLines, [
    {
      code: 'app_payable',
      app: app.appId,
      side: 'credit',
      amount: String(FEE - PROCESSING),
    },
  ]);
  // The person's part is the tip's alone.
  assert.equal(
    lines.find((l) => l.code === 'recipient_payable').amount,
    String(NET),
  );
  assert.equal(
    lines.find(
      (l) =>
        l.code === 'provider_fee_recovered' && l.amount === String(PROCESSING),
    )?.amount,
    String(PROCESSING),
  );
  // The tip row records what the supporter paid; the share sent on is the net.
  const [share] = await q(
    `SELECT amount_minor::text AS amount FROM collect_transfers WHERE tip_id = $1 AND kind = 'share'`,
    [tip.tipId],
  );
  assert.equal(share.amount, String(NET));
  // The partner's event again (or a second read-back): nothing new.
  assert.equal((await tip.reconcile()).applied ?? 0, 0);
  assert.equal(await appBalance(app.appId), FEE - PROCESSING);
});

test('TipMe pays processing: the app is credited the whole fee', async () => {
  const app = await connectedApp({ payer: 'tipme' });
  const tip = await paidTip(app);
  const lines = await balanced(`payment.${tip.attemptId}`);
  assert.equal(lines.find((l) => l.code === 'app_payable').amount, String(FEE));
});

test('a whole lost dispute takes back the app’s part; TipMe absorbs only the rest', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const disputeId = await lose(tip);
  const lines = await balanced(`dispute_loss.${disputeId}`);
  assert.deepEqual(
    lines.filter((l) => l.code === 'app_payable'),
    [
      {
        code: 'app_payable',
        app: app.appId,
        side: 'debit',
        amount: String(FEE - PROCESSING),
      },
    ],
  );
  // Ada's held share comes back whole (950000); the app's 49000; TipMe absorbs 51000.
  assert.equal(
    lines.find((l) => l.code === 'dispute_loss_expense').amount,
    String(TOTAL - NET - (FEE - PROCESSING)),
  );
  assert.equal(await appBalance(app.appId), 0n);
  // Its balance never went below zero: no issue.
  assert.deepEqual(
    await q(`SELECT 1 FROM issues WHERE kind = 'balance_below_zero'`),
    [],
  );
});

test('I-8: a partial lost dispute takes the app’s part in proportion first; Ada gives only the rest', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const disputed = TOTAL / 2n;
  const disputeId = await lose(tip, disputed);
  const lines = await balanced(`dispute_loss.${disputeId}`);
  // Round 4 (review I-8): the app's part is never taken from the recipient, even when her held
  // share could cover the whole loss.
  const appPart = (disputed * (FEE - PROCESSING)) / TOTAL;
  assert.equal(
    lines.find((l) => l.code === 'app_payable').amount,
    String(appPart),
  );
  assert.equal(
    lines.find((l) => l.code === 'held_for_recipients').amount,
    String(disputed - appPart),
  );
  assert.equal(await appBalance(app.appId), FEE - PROCESSING - appPart);
});

test('past what Ada can give back, the app gives its part in proportion; TipMe absorbs the rest', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const disputed = 1_000_000n;
  const disputeId = await lose(tip, disputed);
  const lines = await balanced(`dispute_loss.${disputeId}`);
  // Ada gives her whole net (950000); the app 1000000 × 49000 / 1050000 = 46666; TipMe 3334.
  const appPart = (disputed * (FEE - PROCESSING)) / TOTAL;
  assert.equal(appPart, 46_666n);
  assert.equal(
    lines.find((l) => l.code === 'app_payable').amount,
    String(appPart),
  );
  assert.equal(
    lines.find((l) => l.code === 'dispute_loss_expense').amount,
    String(disputed - NET - appPart),
  );
});

test('a lost dispute after the app withdrew leaves its balance below zero and opens one issue', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  // The app withdrew all of it (Task 6 posts this through the payout machine).
  await database.db.transaction((tx) =>
    postLedgerTransaction(tx, {
      operationType: 'payout',
      operationKey: `test-app-payout.${app.appId}`,
      currency: 'NGN',
      lines: buildPayoutPosting({
        amountMinor: FEE - PROCESSING,
        oauthAppId: app.appId,
      }),
    }),
  );
  assert.equal(await appBalance(app.appId), 0n);
  const disputeId = await lose(tip);
  assert.equal(await appBalance(app.appId), -(FEE - PROCESSING));
  const issues = await q(
    `SELECT dedupe_key, subject FROM issues WHERE kind = 'balance_below_zero'`,
  );
  assert.equal(issues.length, 1);
  assert.equal(
    issues[0].dedupe_key,
    `balance_below_zero.dispute_loss.${disputeId}.${app.appId}`,
  );
  // The tip's page is named too (openIssue adds it); the app is what it is about.
  assert.equal(issues[0].subject.tipId, tip.tipId);
  assert.equal(issues[0].subject.oauthAppId, app.appId);
});

/* Task 6 (F2, F4): App earnings reads, the owner's only. */

const tobiUserId = async () =>
  (await q('SELECT user_id FROM profiles WHERE id = $1', [TOBI.id]))[0].user_id;
const clientOf = async (appId) =>
  (await q('SELECT client_id FROM oauth_apps WHERE id = $1', [appId]))[0]
    .client_id;
const earnings = async (app, now = at(HOUR), ownerUserId) =>
  ops.appEarnings(database.db, {
    clientId: await clientOf(app.appId),
    ownerUserId: ownerUserId ?? (await tobiUserId()),
    now,
  });

test('App earnings: a fee is Waiting until the tip’s share is released, then Ready; only the owner reads it', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const shares = await q(
    `SELECT status, release_after FROM collect_transfers
      WHERE tip_id = $1 AND kind = 'share' AND oauth_app_id IS NULL`,
    [tip.tipId],
  );
  assert.equal(shares.length, 1);
  // A day's wait on the share (as for a page with no clean days yet).
  await q(
    `UPDATE collect_transfers SET release_after = $2 WHERE tip_id = $1 AND kind = 'share'`,
    [tip.tipId, at(DAY)],
  );
  const waiting = await earnings(app);
  assert.equal(waiting.open, false, 'the switch is off in this test');
  assert.equal(waiting.balanceMinor, String(FEE - PROCESSING));
  assert.equal(waiting.waitingMinor, String(FEE - PROCESSING));
  assert.equal(waiting.readyMinor, '0');
  assert.equal(waiting.heldMinor, '0');
  assert.equal(waiting.belowZero, false);
  assert.equal(waiting.minimumMinor, '200000');
  assert.equal(waiting.withdrawalFeeMinor, '5000');
  assert.deepEqual(
    waiting.latest.map((line) => [
      line.state,
      line.handle,
      line.tipMinor,
      line.feeMinor,
      line.processingMinor,
      line.netMinor,
    ]),
    [
      [
        'waiting',
        ADA.handle,
        String(TIP),
        String(FEE),
        String(PROCESSING),
        String(FEE - PROCESSING),
      ],
    ],
  );
  // Past the share's release time it still waits (owner, 21 Dec 2026): only money moved to the
  // owner's account is Ready, and Tobi has no account yet (app-fee-transfers covers the move).
  const later = at(DAY + MIN);
  const ready = await earnings(app, later);
  assert.equal(ready.readyMinor, '0');
  assert.equal(ready.waitingMinor, String(FEE - PROCESSING));
  assert.equal(ready.latest[0].state, 'waiting');
  assert.equal(ready.payout.setupNeeded, true);
  // Someone else's account: nothing (the route answers 404).
  const [{ user_id: adaUser }] = await q(
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA.id],
  );
  assert.equal(await earnings(app, later, adaUser), null);
  assert.equal(
    await ops.appFeeLines(database.db, {
      clientId: await clientOf(app.appId),
      ownerUserId: adaUser,
    }),
    null,
  );
});

test('App earnings: an open dispute holds the fee; a loss after a withdrawal is below zero, its cause named', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  assert.equal(
    (await apply(disputeEvent(tip, { amountMinor: TOTAL }))).outcome,
    'opened',
  );
  const held = await earnings(app);
  assert.equal(held.heldMinor, String(FEE - PROCESSING));
  assert.equal(held.waitingMinor, '0');
  assert.deepEqual(held.held, { feeMinor: String(FEE), handle: ADA.handle });
  // Withdrawn, then lost.
  await database.db.transaction((tx) =>
    postLedgerTransaction(tx, {
      operationType: 'payout',
      operationKey: `test-app-payout.${app.appId}`,
      currency: 'NGN',
      lines: buildPayoutPosting({
        amountMinor: FEE - PROCESSING,
        oauthAppId: app.appId,
      }),
    }),
  );
  assert.equal(
    (
      await apply(
        disputeEvent(tip, {
          eventType: 'dispute.updated',
          status: 'lost',
          occurredAt: at(2 * HOUR),
        }),
        at(2 * HOUR),
      )
    ).outcome,
    'lost',
  );
  const below = await earnings(app, at(3 * HOUR));
  assert.equal(below.belowZero, true);
  assert.equal(below.readyMinor, String(-(FEE - PROCESSING)));
  assert.equal(below.heldMinor, '0');
  assert.equal(below.belowZeroCause.tipAmountMinor, String(TIP));
  assert.equal(below.belowZeroCause.feeMinor, String(FEE));
  const page = await ops.appFeeLines(database.db, {
    clientId: await clientOf(app.appId),
    ownerUserId: await tobiUserId(),
  });
  assert.equal(page.lines.length, 1);
  assert.equal(page.lines[0].state, 'charged_back');
  assert.equal(page.lines[0].netMinor, String(-(FEE - PROCESSING)));
  assert.equal(page.nextCursor, null);
  const csv = await ops.appFeeLinesCsv(database.db, {
    clientId: await clientOf(app.appId),
    ownerUserId: await tobiUserId(),
  });
  const [header, row] = csv.trim().split('\n');
  assert.equal(
    header,
    'When,Tip,Page,Tip amount (NGN),Your fee (NGN),Processing (NGN),You get (NGN),State',
  );
  assert.match(
    row,
    new RegExp(
      `,${ADA.handle},10000\\.00,500\\.00,10\\.00,-490\\.00,"Chargeback, fee taken back"$`,
    ),
  );
});

test('App earnings: fee lines page newest first', async () => {
  const app = await connectedApp();
  await paidTip(app, at(0));
  await paidTip(app, at(10 * MIN));
  const ownerUserId = await tobiUserId();
  const clientId = await clientOf(app.appId);
  const one = await ops.appFeeLines(database.db, {
    clientId,
    ownerUserId,
    limit: 1,
  });
  assert.equal(one.lines.length, 1);
  assert.ok(one.nextCursor);
  const two = await ops.appFeeLines(database.db, {
    clientId,
    ownerUserId,
    limit: 1,
    cursor: one.nextCursor,
  });
  assert.equal(two.lines.length, 1);
  assert.ok(two.lines[0].at < one.lines[0].at, 'newest first');
  assert.equal(two.nextCursor, null);
});

test('F7: the recipient’s tip sheet names the app, its fee, and a chargeback', async () => {
  const app = await connectedApp();
  const tip = await paidTip(app);
  const before = await ops.myTipDetail(database.db, ADA.id, tip.tipId);
  assert.deepEqual(before.app, {
    name: 'Example Books',
    feeMinor: String(FEE),
    reversal: null,
  });
  assert.equal(
    before.netMinor,
    String(NET),
    'what Ada keeps is the tip’s alone',
  );
  await lose(tip);
  const after = await ops.myTipDetail(database.db, ADA.id, tip.tipId);
  assert.equal(after.app.reversal.kind, 'chargeback');
  assert.equal(after.app.reversal.amountMinor, String(TOTAL));
});
