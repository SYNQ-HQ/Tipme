import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as ops from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import { setSwitch } from './helpers.mjs';

/* What the tests of moving someone who has had tips share: Ada, her old account, and her tips. */

export const [ADA] = ops.DEMO_PROFILES;
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const T0 = new Date(Math.floor(Date.now() / MIN) * MIN - 3 * DAY);
export const at = (ms) => new Date(T0.getTime() + ms);
export const OLD = 'acct_ada_old';
export const NEW = 'acct_ada_new';
export const WHERE = { provider: 'bachs', environment: 'sandbox' };
export const GROSS = 1_000_000n; // ₦10,000 on Free: TipMe keeps 5%.
export const NET = 950_000n;
const sealing = ops.mailSealing(Buffer.alloc(32, 9));

/** One object, filled in `before`: the tracing loader copies exports, so one set later is never seen. */
export const database = { db: undefined, pool: undefined };
let opened;
export async function openBench() {
  opened = await openTestDatabase();
  database.db = opened.db;
  database.pool = opened.pool;
}
export const SWITCHES = [
  'you_collect',
  'collect_moves',
  'collect_move_balances',
];
export async function closeBench() {
  for (const key of [...SWITCHES].reverse())
    await setSwitch(database.pool, key, false);
  await opened.close();
}
/** Ada on an older account, with the move and its balances switched on. */
export async function freshBench() {
  await opened.reset();
  await ops.seedDemoProfiles(database.db);
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  await q(
    `UPDATE profiles SET created_at = $1, collection_mode = 'direct' WHERE id = $2`,
    [at(-30 * DAY), ADA.id],
  );
  await account(ADA, OLD, { manual: true });
}
export const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
export const code = (wanted) => (error) => {
  assert.equal(error.code, wanted, error.stack);
  return true;
};

export async function account(
  profile,
  reference,
  { manual = false, ...more } = {},
) {
  const row = { status: 'ACTIVE', charges: true, payouts: true, ...more };
  await q(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference,
            status, charges_enabled, payouts_enabled, fee_collector, manual_payouts_at, created_at, updated_at)
     VALUES ($1, $2, 'bachs', 'sandbox', $3, $4, $5, $6, 'platform', $7, $8, $8)`,
    [
      randomUUID(),
      profile.id,
      reference,
      row.status,
      row.charges,
      row.payouts,
      manual ? at(-20 * DAY) : null,
      at(-20 * DAY),
    ],
  );
}

/** A tip's checkout on the old account, opened and not paid. */
export async function openTip(profile = ADA, { reference = OLD } = {}) {
  const { db } = database;
  const quote = await ops.createQuote(db, {
    handle: profile.handle,
    tipMinor: GROSS,
    currency: 'NGN',
  });
  assert.equal(quote.collectionMode, 'direct');
  const intent = await ops.createPaymentIntent(db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  const providerReference = `${reference}:cs_${randomUUID().slice(0, 8)}`;
  await ops.markAttemptInitiated(db, {
    attemptId: intent.attemptId,
    provider: 'bachs',
    providerReference,
  });
  return {
    tipId: intent.tipId,
    attemptId: intent.attemptId,
    providerReference,
  };
}
export const pay = (tip) =>
  ops.recordProviderEvent(database.db, {
    provider: 'bachs',
    environment: 'sandbox',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: tip.attemptId,
    providerReference: tip.providerReference,
    amountMinor: GROSS,
    currency: 'NGN',
    providerFeeMinor: 20_000n,
    signatureVerified: true,
    payload: {},
  });
export async function paidTip(bank, profile = ADA) {
  const tip = await openTip(profile);
  assert.equal((await pay(tip)).outcome, 'applied');
  bank?.add(OLD, NET);
  return tip;
}

export async function offer(now = T0) {
  await q(
    `INSERT INTO users (id) VALUES ('00000000-0000-7000-8000-00000000f00d') ON CONFLICT DO NOTHING`,
  );
  return database.db.transaction((tx) =>
    ops.offerCollectMove(tx, {
      profileId: ADA.id,
      ...WHERE,
      staffUserId: '00000000-0000-7000-8000-00000000f00d',
      approverId: null,
      requestId: null,
      reason: 'They would like TipMe to collect their tips.',
      now,
      sealing,
    }),
  );
}
export const accept = (moveId, now = at(HOUR)) =>
  ops.acceptCollectMove(database.db, {
    userId: ADA.userId,
    moveId,
    ...WHERE,
    now,
  });
export const balance = (profile = ADA) =>
  ops.balanceOf(database.db, profile.id);
export const where = async () => {
  const b = await balance();
  return {
    available: b.availableMinor,
    moving: b.movingMinor,
    onItsWay: b.onItsWayMinor,
    kept: b.keptMinor,
  };
};
export const moved = (more = {}) => ({
  available: 0n,
  moving: 0n,
  onItsWay: 0n,
  kept: 0n,
  ...more,
});
export const owed = async (profileId = ADA.id) =>
  BigInt(
    (
      await q(
        `SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS n
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
          WHERE a.code = 'recipient_payable' AND a.profile_id = $1`,
        [profileId],
      )
    )[0].n,
  );

/** Somebody moved with this many paid tips on the old account. */
export async function movedWith(tips, bank) {
  const paid = [];
  for (let n = 0; n < tips; n += 1) paid.push(await paidTip(bank));
  const { moveId } = await offer();
  await accept(moveId);
  return paid;
}
export const reverse = (tip, id, minor = NET) =>
  database.db.transaction((tx) =>
    ops.reverseTip(tx, {
      tipId: tip.tipId,
      partnerReversalId: id,
      refundedMinor: minor,
    }),
  );
export const nextSweep = async () =>
  (await q('SELECT next_sweep_at AS at FROM payment_account_archive'))[0].at;
export const sweepLater = (when) =>
  q('UPDATE payment_account_archive SET next_sweep_at = $1', [when]);

/** What moves a bank's worth of money in a test: every account's real balance, and a partner's answers. */
export function pretendBank() {
  const accounts = new Map();
  const capability = new Map();
  const of = (name) => accounts.get(name) ?? 0n;
  const add = (name, amount) => accounts.set(name, of(name) + amount);
  const named = (name, fields) =>
    Object.assign(new Error(name), { name, ...fields });
  const state = {
    of,
    add,
    capability,
    /** What the bank says to the next moves, in order: 'lost', 'lost-unmoved', or an error to throw. */
    answers: [],
    asked: [],
    transfers: [],
    /** Done to the bank just before the next move is answered. */
    onMove: null,
  };
  const move = async (from, to, refuseShort, input) => {
    state.asked.push([input.idempotencyKey, input.amountMinor]);
    const answer = state.answers.shift();
    if (state.onMove) await state.onMove(input);
    if (answer instanceof Error) throw answer;
    const lost = named('UncertainProviderOutcomeError');
    if (answer === 'lost-unmoved') throw lost;
    let done = state.transfers.find((t) => t.group === input.idempotencyKey);
    if (!done) {
      if (of(from) < input.amountMinor) throw refuseShort();
      add(from, -input.amountMinor);
      add(to, input.amountMinor);
      done = {
        transferRef: `tr_${state.transfers.length + 1}`,
        status: 'paid',
        amountMinor: input.amountMinor,
        currency: 'NGN',
        group: input.idempotencyKey,
        accounts: [from, to],
      };
      state.transfers.push(done);
    }
    if (answer === 'lost') throw lost;
    return { transferRef: done.transferRef, status: 'paid' };
  };
  state.provider = {
    name: 'bachs-sandbox',
    payoutCapability: async (ref) => ({
      status: capability.get(ref) ?? 'active',
    }),
    payoutBalance: async (ref) => ({
      availableMinor: of(ref) > 0n ? of(ref) : 0n,
    }),
    collectBack: (input) =>
      move(
        input.accountRef,
        'tipme',
        () => named('PayoutRejectedError', { failureReason: 'other' }),
        input,
      ),
    sendCollectTransfer: (input) =>
      move(
        'tipme',
        input.accountRef,
        () => named('CollectTransferRefusedError', { reason: 'insufficient' }),
        input,
      ),
    listAccountTransfers: async (ref) =>
      state.transfers
        .filter((t) => t.accounts.includes(ref))
        .map((t) => {
          const listed = { ...t };
          delete listed.accounts;
          return listed;
        }),
  };
  return state;
}
