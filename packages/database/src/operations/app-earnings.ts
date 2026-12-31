import { createHash } from 'node:crypto';
import {
  bachsEnvironment,
  PAYOUT_START_EVENT,
  recordedProviderName,
  type AppEarningsView,
  type AppEarningsWithdrawal,
  type AppFeeLine,
  type AppFeeLinePage,
  type AppFeeLineState,
} from '@tipme/contracts';
import { belowWithdrawalMinimum, FEE_POLICY_V1 } from '@tipme/domain';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  oauthApps,
  paymentAccounts,
  payoutDestinations,
  payouts,
  profiles,
  withdrawalHolds,
} from '../schema.js';
import { appFeesOpen } from './app-fee-settings.js';
import { appBalanceIn } from './balance.js';
import {
  collectWithdrawalRoom,
  refuseOverCollectLimits,
} from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import { activeTraceId, newId } from './ids.js';
import { enqueueOutbox } from './outbox.js';
import { holdsOf } from './payouts.js';
import { recordTransition } from './transitions.js';
import {
  assertWithdrawalPin,
  checkWithdrawalPin,
  type WithdrawalPinEntry,
} from './withdrawal-pin.js';
import { withdrawalsSwitchState } from './withdrawals-switch.js';

/**
 * App earnings (public API step 9, F2 and F4): an app's own fees on top of tips, apart from the
 * owner's tips. The balance is the ledger's `app_payable` for the app; each fee's state follows the
 * tip it came with (plan decision 5): Waiting until the tip's collect share is released, Held while
 * the tip has an unsettled dispute, else Ready; a refund keeps the fee, a lost dispute takes the
 * app's part back. Only the app's owner reads it (another account: NOT_FOUND).
 *
 * Owner, 21 Dec 2026 ("move app fees like tip shares"): a fee is Waiting until its own share
 * (`tipme-appfee-<tipId>`) has moved to the owner's receive-only account; only moved money is Ready
 * and can be withdrawn, by a normal payout from that account (`requestAppEarningsWithdrawal`).
 */

/** The ₦50 withdrawal fee people pay on every withdrawal (owner, 25 Nov 2026), as tips. */
const WITHDRAWAL_FEE_MINOR = 5_000n;
const PAGE = 50;

type Row = {
  tip_id: string;
  public_id: string;
  handle: string | null;
  tip_minor: string;
  fee_minor: string;
  processing_minor: string;
  payer: string | null;
  at: Date;
  refunded_at: Date | null;
  lost_at: Date | null;
  taken_minor: string;
  open_dispute: boolean;
  waiting: boolean;
};

/**
 * The app, if this person owns it. A deleted one too (round 5, N-3): money can still land on it after
 * deletion (a payment already under way, a lost dispute), and its owner must see and withdraw that.
 */
async function ownedApp(
  db: Database,
  input: { clientId: string; ownerUserId: string },
): Promise<{ id: string; ownerUserId: string } | null> {
  const [app] = await db
    .select({ id: oauthApps.id, ownerUserId: oauthApps.ownerUserId })
    .from(oauthApps)
    .where(
      and(
        eq(oauthApps.clientId, input.clientId),
        eq(oauthApps.ownerUserId, input.ownerUserId),
      ),
    );
  return app ?? null;
}

async function feeRows(
  db: Database,
  appId: string,
  now: Date,
  options: { limit: number; before?: { at: Date; tipId: string } },
): Promise<Row[]> {
  const before = options.before
    ? sql`AND (t.completed_at, t.id) < (${options.before.at.toISOString()}::timestamptz, ${options.before.tipId}::uuid)`
    : sql``;
  const result = await db.execute(sql`
    SELECT t.id AS tip_id, COALESCE(ac.tip_public_id, '') AS public_id, p.handle,
           q.tip_minor::text, q.app_fee_minor::text AS fee_minor,
           q.app_fee_processing_minor::text AS processing_minor,
           q.app_fee_processing_payer AS payer,
           t.completed_at AS at,
           (SELECT min(COALESCE(r.sent_at, t.completed_at)) FROM tip_refunds r
             WHERE r.tip_id = t.id AND r.status <> 'FAILED') AS refunded_at,
           (SELECT min(d.settled_at) FROM disputes d
             WHERE d.tip_id = t.id AND d.status = 'lost') AS lost_at,
           (SELECT COALESCE(SUM(e.amount_minor), 0)::text
              FROM ledger_entries e
              JOIN ledger_accounts a ON a.id = e.account_id
              JOIN ledger_transactions x ON x.id = e.transaction_id
             WHERE a.code = 'app_payable' AND a.oauth_app_id = ${appId}
               AND x.tip_id = t.id AND x.operation_type = 'reversal'
               AND e.side = 'debit') AS taken_minor,
           EXISTS (SELECT 1 FROM disputes d
                    WHERE d.tip_id = t.id AND d.status IN ('open', 'responded')) AS open_dispute,
           EXISTS (SELECT 1 FROM collect_transfers c
                    WHERE c.tip_id = t.id AND c.kind = 'share' AND c.oauth_app_id = ${appId}
                      AND c.status NOT IN ('paid', 'cancelled')) AS waiting
      FROM tips t
      JOIN payment_intents i ON i.id = t.intent_id
      JOIN tip_quotes q ON q.id = i.quote_id
      LEFT JOIN profiles p ON p.id = t.profile_id
      LEFT JOIN api_checkouts ac ON ac.quote_id = q.id
     WHERE q.app_id = ${appId} AND q.app_fee_minor > 0 AND t.status = 'SUCCEEDED'
       AND t.completed_at IS NOT NULL
       ${before}
     ORDER BY t.completed_at DESC, t.id DESC
     LIMIT ${options.limit}`);
  return result.rows as unknown as Row[];
}

function lineOf(row: Row): AppFeeLine {
  const fee = BigInt(row.fee_minor);
  const processing = row.payer === 'app' ? BigInt(row.processing_minor) : 0n;
  const taken = BigInt(row.taken_minor);
  const state: AppFeeLineState =
    row.lost_at !== null || taken > 0n
      ? 'charged_back'
      : row.open_dispute
        ? 'held'
        : row.refunded_at !== null
          ? 'refunded'
          : row.waiting
            ? 'waiting'
            : 'ready';
  const changed =
    state === 'charged_back'
      ? row.lost_at
      : state === 'refunded'
        ? row.refunded_at
        : null;
  return {
    tip: row.public_id,
    handle: row.handle ?? '',
    tipMinor: row.tip_minor,
    feeMinor: fee.toString(),
    processingMinor: processing.toString(),
    netMinor: (state === 'charged_back' ? -taken : fee - processing).toString(),
    state,
    at: new Date(row.at).toISOString(),
    changedAt: changed ? new Date(changed).toISOString() : null,
  };
}

/** What a still-counting fee adds to the balance (its credit); 0 once taken back. */
const creditOf = (line: AppFeeLine): bigint =>
  line.state === 'charged_back' ? 0n : BigInt(line.netMinor);

/**
 * The owner's current bank and whether it is checked (You collect name check), for F2 and F3, and
 * whether they still need to set up: verified for You collect, with a receive-only account that
 * takes manual payouts (M-5, as Withdraw needs). The read has no payout provider, so the provider
 * and environment are checked by Withdraw alone.
 */
async function ownerPayout(
  db: Database,
  ownerUserId: string,
): Promise<AppEarningsView['payout']> {
  const result = await db.execute(sql`
    SELECT d.bank_name, d.account_last4, d.status, d.name_check, p.display_name,
           (p.collect_verified_at IS NOT NULL
            AND EXISTS (SELECT 1 FROM payment_accounts pa
                         WHERE pa.profile_id = p.id
                           AND pa.provider_account_reference IS NOT NULL
                           AND pa.manual_payouts_at IS NOT NULL)) AS set_up
      FROM profiles p
      LEFT JOIN payout_destinations d ON d.profile_id = p.id AND d.replaced_at IS NULL
     WHERE p.user_id = ${ownerUserId}
     ORDER BY p.created_at, d.created_at DESC
     LIMIT 1`);
  const row = result.rows[0] as
    | {
        bank_name: string | null;
        account_last4: string | null;
        status: string | null;
        name_check: string | null;
        display_name: string | null;
        set_up: boolean;
      }
    | undefined;
  const setupNeeded = row?.set_up !== true;
  if (!row || row.bank_name === null || row.account_last4 === null)
    return { ready: false, setupNeeded, bank: null };
  return {
    ready:
      !setupNeeded &&
      row.status === 'usable' &&
      (row.name_check === 'matched' || row.name_check === 'approved'),
    setupNeeded,
    bank: {
      name: row.bank_name,
      last4: row.account_last4,
      accountName: row.display_name ?? '',
    },
  };
}

/** F2: App earnings for one of the person's apps; null when it isn't theirs. */
export async function appEarnings(
  db: Database,
  input: { clientId: string; ownerUserId: string; now?: Date },
): Promise<AppEarningsView | null> {
  const now = input.now ?? new Date();
  const app = await ownedApp(db, input);
  if (!app) return null;
  const [open, { balanceMinor, availableMinor }, rows, payout] =
    await Promise.all([
      appFeesOpen(db, now),
      appBalanceIn(db, app.id),
      // M-8: Waiting and Held are summed over the newest 500 fee lines only. A fee is Waiting or
      // Held for days, not months, so the newest 500 cover them by far today; an app taking more
      // than 500 fees inside one hold window would under-count both (the balance itself is exact,
      // from the ledger). Move these sums into SQL before any app gets near that.
      feeRows(db, app.id, now, { limit: 500 }),
      ownerPayout(db, app.ownerUserId),
    ]);
  const returned = await lastReturned(db, app.id);
  const lines = rows.map(lineOf);
  const sum = (state: AppFeeLineState) =>
    lines
      .filter((line) => line.state === state)
      .reduce((total, line) => total + creditOf(line), 0n);
  const waiting = sum('waiting');
  const held = sum('held');
  const belowZero = balanceMinor < 0n;
  // Only moved money is Ready (owner, 21 Dec 2026); below zero shows the balance itself.
  const ready = belowZero
    ? balanceMinor
    : availableMinor > 0n
      ? availableMinor
      : 0n;
  const cause = belowZero
    ? lines.find((line) => line.state === 'charged_back')
    : undefined;
  const heldLine = lines.find((line) => line.state === 'held');
  return {
    open,
    readyMinor: ready.toString(),
    waitingMinor: waiting.toString(),
    heldMinor: held.toString(),
    balanceMinor: balanceMinor.toString(),
    belowZero,
    currency: 'NGN',
    minimumMinor: FEE_POLICY_V1.minTipMinor.toString(),
    withdrawalFeeMinor: WITHDRAWAL_FEE_MINOR.toString(),
    payout,
    latest: lines.slice(0, 3),
    belowZeroCause: cause
      ? {
          tipAmountMinor: cause.tipMinor,
          handle: cause.handle,
          feeMinor: cause.feeMinor,
          at: cause.changedAt ?? cause.at,
        }
      : null,
    held: heldLine
      ? { feeMinor: heldLine.feeMinor, handle: heldLine.handle }
      : null,
    returned,
  };
}

/**
 * F3 "It came back" (round 4): the app's newest withdrawal, when the bank sent it back (FAILED or
 * REVERSED); null once a newer one is made. The amount is what went back into App earnings: the
 * payout and the ₦50 fee the owner paid.
 */
async function lastReturned(
  db: Database,
  appId: string,
): Promise<AppEarningsView['returned']> {
  const [last] = await db
    .select({
      status: payouts.status,
      amountMinor: payouts.amountMinor,
      userFeeMinor: payouts.userFeeMinor,
      feePayer: payouts.feePayer,
      createdAt: payouts.createdAt,
    })
    .from(payouts)
    .where(eq(payouts.oauthAppId, appId))
    .orderBy(desc(payouts.createdAt), desc(payouts.id))
    .limit(1);
  if (!last || (last.status !== 'FAILED' && last.status !== 'REVERSED'))
    return null;
  const fee = last.feePayer === 'user' ? (last.userFeeMinor ?? 0n) : 0n;
  return {
    amountMinor: (BigInt(last.amountMinor) + fee).toString(),
    at: new Date(last.createdAt).toISOString(),
  };
}

const cursorOf = (row: Row): string =>
  Buffer.from(`${new Date(row.at).toISOString()}|${row.tip_id}`).toString(
    'base64url',
  );

function parseCursor(cursor: string): { at: Date; tipId: string } {
  const [at, tipId] = Buffer.from(cursor, 'base64url')
    .toString('utf8')
    .split('|');
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(tipId ?? ''))
    throw new OperationError('INVALID_INPUT');
  return { at: date, tipId: tipId! };
}

/** F4: every fee, tip by tip, newest first, a page at a time; null when the app isn't theirs. */
export async function appFeeLines(
  db: Database,
  input: {
    clientId: string;
    ownerUserId: string;
    cursor?: string | null;
    limit?: number;
    now?: Date;
  },
): Promise<AppFeeLinePage | null> {
  const app = await ownedApp(db, input);
  if (!app) return null;
  const limit = input.limit ?? PAGE;
  const rows = await feeRows(db, app.id, input.now ?? new Date(), {
    limit: limit + 1,
    ...(input.cursor ? { before: parseCursor(input.cursor) } : {}),
  });
  const page = rows.slice(0, limit);
  return {
    lines: page.map(lineOf),
    nextCursor:
      rows.length > limit && page.length
        ? cursorOf(page[page.length - 1]!)
        : null,
  };
}

const CSV_STATES: Record<AppFeeLineState, string> = {
  waiting: 'Waiting',
  ready: 'Ready',
  held: 'Held',
  refunded: 'Refunded, fee kept',
  charged_back: 'Chargeback, fee taken back',
};

const naira = (minor: string): string => {
  const value = BigInt(minor);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
};

const cell = (value: string): string =>
  /^[=+\-@\t\r]/.test(value) && !/^-\d/.test(value)
    ? `"'${value.replace(/"/g, '""')}"`
    : /[",\n]/.test(value)
      ? `"${value.replace(/"/g, '""')}"`
      : value;

/** F4's "Download as CSV": every fee (up to 10,000), the board's columns, naira with kobo. */
export async function appFeeLinesCsv(
  db: Database,
  input: { clientId: string; ownerUserId: string; now?: Date },
): Promise<string | null> {
  const app = await ownedApp(db, input);
  if (!app) return null;
  const rows = await feeRows(db, app.id, input.now ?? new Date(), {
    limit: 10_000,
  });
  const header = [
    'When',
    'Tip',
    'Page',
    'Tip amount (NGN)',
    'Your fee (NGN)',
    'Processing (NGN)',
    'You get (NGN)',
    'State',
  ];
  const body = rows
    .map(lineOf)
    .map((line) =>
      [
        line.at,
        line.tip,
        line.handle,
        naira(line.tipMinor),
        naira(line.feeMinor),
        naira(line.processingMinor),
        naira(line.netMinor),
        CSV_STATES[line.state],
      ]
        .map(cell)
        .join(','),
    );
  return [header.join(','), ...body].join('\n') + '\n';
}

/** F3's "On its way": the amount chosen, the fee, what arrives, and where. */
const withdrawalOf = (
  payoutId: string,
  sendMinor: bigint,
  bank: { name: string; last4: string },
): AppEarningsWithdrawal => ({
  payoutId,
  // The id's random end (its start is a time, shared by payouts made together).
  reference: payoutId.replace(/-/g, '').slice(-8).toUpperCase(),
  amountMinor: (sendMinor + WITHDRAWAL_FEE_MINOR).toString(),
  feeMinor: WITHDRAWAL_FEE_MINOR.toString(),
  arrivesMinor: sendMinor.toString(),
  bank,
});

/** The owner's page: whose verification, account and bank the app's money uses. */
async function ownerProfileOf(tx: Tx, ownerUserId: string) {
  const [profile] = await tx
    .select({
      id: profiles.id,
      verifiedAt: profiles.collectVerifiedAt,
      recheckAt: profiles.collectNameRecheckAt,
    })
    .from(profiles)
    .where(eq(profiles.userId, ownerUserId))
    .orderBy(profiles.createdAt, profiles.id)
    .limit(1);
  return profile ?? null;
}

/**
 * F3 (owner, 21 Dec 2026): the app's owner withdraws App earnings. A normal payout from their
 * receive-only account (where the app's fees moved), debiting only the app's `app_payable` (the
 * payout row's owner is the app): the ₦50 fee is taken from the amount chosen, the minimum is ₦2,000,
 * and only moved money can go (`appBalanceIn`). It needs the owner's You collect verification and a
 * checked bank (the bank-name check), as their tips do, and no hold on their withdrawals. Under the
 * app row's lock, which a lost dispute takes too, so two withdrawals at once can't overdraw it and a
 * loss is seen or not, never half. The idempotency key replays the same request. While the
 * `withdrawal_pin` switch is on it takes the owner's withdrawal PIN, as their tips do (ADR-0017).
 */
export function requestAppEarningsWithdrawal(
  db: Database,
  input: {
    clientId: string;
    ownerUserId: string;
    amountMinor: bigint;
    idempotencyKey: string;
    /** The payment partner this copy pays out with (its adapter's name). */
    provider: { name: string; capabilities?: { connectedAccounts: boolean } };
    /** The owner's withdrawal PIN. Left out while the switch is on, the request is refused. */
    pin?: WithdrawalPinEntry;
  },
): Promise<AppEarningsWithdrawal> {
  const traceId = activeTraceId();
  return guarded(async () => {
    const app = await ownedApp(db, input);
    if (!app) throw new OperationError('OAUTH_APP_NOT_FOUND');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          'app-withdrawal',
          app.id,
          input.amountMinor.toString(),
        ]),
      )
      .digest('hex');
    const replay = async (
      reader: Database | Tx,
    ): Promise<AppEarningsWithdrawal | null> => {
      const [existing] = await reader
        .select({
          id: payouts.id,
          fingerprint: payouts.requestFingerprint,
          amountMinor: payouts.amountMinor,
          userFeeMinor: payouts.userFeeMinor,
          bankName: payoutDestinations.bankName,
          last4: payoutDestinations.accountLast4,
        })
        .from(payouts)
        .leftJoin(
          payoutDestinations,
          eq(payoutDestinations.id, payouts.destinationId),
        )
        .where(eq(payouts.idempotencyKey, input.idempotencyKey));
      if (!existing) return null;
      if (existing.fingerprint !== fingerprint)
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      return withdrawalOf(existing.id, existing.amountMinor, {
        name: existing.bankName ?? '',
        last4: existing.last4 ?? '',
      });
    };
    const earlier = await replay(db);
    if (earlier) return earlier;
    if (input.amountMinor <= 0n) throw new OperationError('INVALID_INPUT');
    if ((await withdrawalsSwitchState(db)).paused)
      throw new OperationError('WITHDRAWALS_SWITCHED_OFF');
    // After the replay (a retry is never judged) and before anything is written.
    const now = new Date();
    const pinVersion = await checkWithdrawalPin(db, {
      userId: app.ownerUserId,
      pin: input.pin,
      now,
    });
    const stored = recordedProviderName(input.provider.name);
    const accountless =
      input.provider.capabilities?.connectedAccounts === false;
    const environment = bachsEnvironment(input.provider.name);
    return db.transaction(async (tx) => {
      // The owner's profile first, the lock their tip withdrawals take (review I-6, I-11): both
      // leave the same receive-only account under the same daily limit, so they choose in turn.
      // Then the app row, which a lost dispute takes too.
      const owner = await ownerProfileOf(tx, app.ownerUserId);
      if (owner)
        await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, owner.id))
          .for('update');
      await tx
        .select({ id: oauthApps.id })
        .from(oauthApps)
        .where(eq(oauthApps.id, app.id))
        .for('update');
      const afterLock = await replay(tx);
      if (afterLock) return afterLock;
      await assertWithdrawalPin(tx, {
        userId: app.ownerUserId,
        version: pinVersion,
        now,
      });
      if (!owner || owner.verifiedAt === null)
        throw new OperationError('PAYOUT_SETUP_NEEDED');
      // A legal name support changed is checked by the payment partner again first, as for tips.
      if (owner.recheckAt !== null)
        throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      const [hold] = await tx
        .select({ id: withdrawalHolds.id })
        .from(withdrawalHolds)
        .where(
          and(
            holdsOf({ profileId: owner.id }),
            isNull(withdrawalHolds.releasedAt),
          ),
        )
        .limit(1);
      if (hold) throw new OperationError('WITHDRAWALS_PAUSED');
      let accountReference: string | null = null;
      if (!accountless) {
        const [account] = environment
          ? await tx
              .select({
                reference: paymentAccounts.providerAccountReference,
                manualPayoutsAt: paymentAccounts.manualPayoutsAt,
              })
              .from(paymentAccounts)
              .where(
                and(
                  eq(paymentAccounts.profileId, owner.id),
                  eq(paymentAccounts.provider, stored),
                  eq(paymentAccounts.environment, environment),
                ),
              )
          : [];
        // Otherwise the partner could pay the balance out itself while this payout spends it.
        if (!account?.reference || !account.manualPayoutsAt)
          throw new OperationError('PAYOUT_SETUP_NEEDED');
        accountReference = account.reference;
      }
      const [destination] = await tx
        .select({
          id: payoutDestinations.id,
          status: payoutDestinations.status,
          nameCheck: payoutDestinations.nameCheck,
          bankName: payoutDestinations.bankName,
          last4: payoutDestinations.accountLast4,
        })
        .from(payoutDestinations)
        .where(
          and(
            eq(payoutDestinations.profileId, owner.id),
            eq(payoutDestinations.provider, stored),
            isNull(payoutDestinations.replacedAt),
          ),
        )
        .for('share');
      if (
        !accountless &&
        (!destination ||
          destination.status !== 'usable' ||
          (destination.nameCheck !== 'matched' &&
            destination.nameCheck !== 'approved'))
      )
        throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      const balance = await appBalanceIn(tx, app.id);
      // Below zero after a lost dispute: nothing leaves until new fees fill it (plan decision 7).
      if (balance.balanceMinor - balance.reservedMinor < 0n)
        throw new OperationError('BALANCE_BELOW_ZERO');
      if (input.amountMinor > balance.availableMinor)
        throw new OperationError('INSUFFICIENT_BALANCE');
      // Approved default Q7 (review I-6): the owner's You collect limits until app limits exist,
      // the first-withdrawal cap and the day's limit, counted with their tip withdrawals.
      refuseOverCollectLimits(
        input.amountMinor,
        await collectWithdrawalRoom(tx, owner.id, now),
      );
      // The smallest tip is the smallest withdrawal, except to take all that is left (review M-4),
      // as for tips: nobody is left with money they can't withdraw.
      if (belowWithdrawalMinimum(input.amountMinor, balance.availableMinor))
        throw new OperationError('WITHDRAWAL_TOO_SMALL');
      if (input.amountMinor <= WITHDRAWAL_FEE_MINOR)
        throw new OperationError('WITHDRAWAL_BELOW_FEE');
      const payoutId = newId();
      const sendMinor = input.amountMinor - WITHDRAWAL_FEE_MINOR;
      const inserted = await tx
        .insert(payouts)
        .values({
          id: payoutId,
          profileId: null,
          businessId: null,
          organisationId: null,
          oauthAppId: app.id,
          currency: 'NGN',
          amountMinor: sendMinor,
          feePayer: 'user',
          userFeeMinor: WITHDRAWAL_FEE_MINOR,
          feeMinor: WITHDRAWAL_FEE_MINOR,
          status: 'REQUESTED',
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: fingerprint,
          provider: stored,
          destinationId: destination?.id ?? null,
          accountReference,
        })
        .onConflictDoNothing({ target: payouts.idempotencyKey })
        .returning({ id: payouts.id });
      if (inserted.length === 0) {
        const raced = await replay(tx);
        if (raced) return raced;
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      }
      await recordTransition(tx, {
        entityType: 'payout',
        entityId: payoutId,
        fromStatus: null,
        toStatus: 'REQUESTED',
        cause: 'system',
        traceId,
      });
      await enqueueOutbox(tx, {
        eventType: PAYOUT_START_EVENT,
        aggregateId: payoutId,
        payload: { payoutId, oauthAppId: app.id },
      });
      return withdrawalOf(payoutId, sendMinor, {
        name: destination?.bankName ?? '',
        last4: destination?.last4 ?? '',
      });
    });
  });
}
