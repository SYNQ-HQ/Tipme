import {
  collectMoveEnd,
  collectMoveLastDay,
  COLLECT_MOVE_BLOCKS,
  type CollectMoveBlock,
  type CollectMoveView,
  type OpsOlderAccount,
  type OpsOlderAccounts,
} from '@tipme/contracts';
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  collectMoves,
  paymentAccounts,
  profiles,
  tipQuotes,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import {
  archiveUnusedPaymentSetup,
  lockResetSubject,
  paymentSetupSummary,
  paymentSetupUsed,
  refuseReset,
} from './account-reset.js';
import { recordAudit } from './audit.js';
import { balanceIn } from './balance.js';
import { collectSettingsInForce } from './collect-settings.js';
import {
  mayAssignCollect,
  moveToCollect,
  previewCollectionMode,
} from './collection-mode.js';
import { guarded, OperationError } from './errors.js';
import { readFeatureSwitch } from './feature-switches.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { bookOldBalance } from './old-account-money.js';
import { checkedReason, withAuditChange } from './staff.js';

// Moving an older account to You collect (board batch 50, owner 1 Jan 2027; ADR-0016's amendment). Staff
// offer it with a second person, and the person decides by adding their bank account. The account they had
// is retired as a reset retires it, and the page is left exactly as it is. One that took money moves only
// with `collect_move_balances` on: what is on it is written down here as still there, and follows them later
// (`old-account-money.ts`). Nothing here moves money.

/** The serious action that makes the offer. */
export const COLLECT_MOVE_ACTION = 'collect.move';

const PERMISSION = 'collect.manage';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Staff read at most this many at once. No new account joins the list, so it only gets shorter. */
const LIST_LIMIT = 100;

/** The payment provider and environment this copy takes tips with, as a quote names them. */
interface Where {
  provider: string;
  environment: 'sandbox' | 'live';
}
type Offer = typeof collectMoves.$inferSelect;

const isOpen = (offer: Offer, now: Date) =>
  offer.status === 'offered' && now < offer.expiresAt;

const lastMove = async (db: Database | Tx, profileId: string) => {
  const [last] = await db
    .select()
    .from(collectMoves)
    .where(eq(collectMoves.profileId, profileId))
    .orderBy(desc(collectMoves.createdAt), desc(collectMoves.id))
    .limit(1);
  return last ?? null;
};

/** Offers can be made and taken up: both switches, read from the database each time. */
const movesOpen = async (db: Database | Tx) =>
  (await readFeatureSwitch(db, 'collect_moves')) &&
  (await readFeatureSwitch(db, 'you_collect'));

/**
 * On an older account: tips go to an account of their own, and their next quote would leave it so. Someone
 * undecided whom the next tip puts on You collect anyway needs no offer.
 */
const onOlderAccount = async (
  db: Database | Tx,
  profileId: string,
  where: Where,
) => {
  const [account] = await db
    .select({ id: paymentAccounts.id })
    .from(paymentAccounts)
    .where(eq(paymentAccounts.profileId, profileId))
    .limit(1);
  if (!account) return false;
  // A setup that may exist at the partner is undecided, and refused by the guard with its own words.
  return (
    (await previewCollectionMode(db, {
      profileId,
      switchOn: true,
      ...where,
    })) === 'direct'
  );
};

/**
 * The one account that took money, when its money can follow them: theirs at the provider tips are taken
 * with now, and no other. Money at two providers has no one way through TipMe's account.
 */
async function accountWithMoney(
  tx: Database | Tx,
  input: Where & { profileId: string; used: Map<string, boolean> },
): Promise<{ canSend: boolean; reference: string } | null> {
  const ids = [...input.used].filter(([, used]) => used).map(([id]) => id);
  const [only, ...others] = ids;
  if (!only || others.length > 0) return null;
  const [account] = await tx
    .select({
      status: paymentAccounts.status,
      manualPayoutsAt: paymentAccounts.manualPayoutsAt,
      reference: paymentAccounts.providerAccountReference,
    })
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.id, only),
        eq(paymentAccounts.provider, input.provider),
        eq(paymentAccounts.environment, input.environment),
        isNotNull(paymentAccounts.providerAccountReference),
      ),
    );
  // As a withdrawal judges it (`routeBlock`). `payouts_enabled` is never written for a person's account.
  return account
    ? {
        canSend:
          account.status === 'ACTIVE' && account.manualPayoutsAt !== null,
        reference: account.reference!,
      }
    : null;
}

/**
 * The partner's account whose money would follow them, for the caller to ask the partner whether it can send
 * now: TipMe's own record of that can be days old. Null when nothing on it would move.
 */
export function oldAccountToEmpty(
  db: Database,
  input: Where & { profileId: string },
): Promise<string | null> {
  return guarded(async () => {
    const used = await paymentSetupUsed(db, input.profileId);
    const from = await accountWithMoney(db, { ...input, used });
    if (!from) return null;
    const { availableMinor } = await balanceIn(db, input.profileId);
    return availableMinor > 0n ? from.reference : null;
  });
}

/**
 * What stops a move, at the offer and again when it is taken up. First whether the account ever took money
 * (`paymentSetupUsed`, the reset's strict test): then it needs `collect_move_balances`, and a balance needs
 * an account that can send it. Then everything that stops a reset: anything still moving, a hold, a
 * recovery, a suspended or closed page, and (unless it follows them) money that is theirs. A bank change
 * under way doesn't: taking it up is one, and a save for the retired account is refused
 * (`accountReference`).
 */
async function refuseMove(
  tx: Database | Tx,
  input: Where & { profileId: string; userId: string; now: Date },
): Promise<{
  handle: string;
  used: Map<string, boolean>;
  /** What is theirs on the account that took money; null for one that never did. */
  balanceMinor: bigint | null;
}> {
  const { profileId, userId, now } = input;
  if (!(await movesOpen(tx)) || !(await onOlderAccount(tx, profileId, input)))
    throw new OperationError('COLLECT_MOVE_UNAVAILABLE');
  const used = await paymentSetupUsed(tx, profileId);
  const moneyFollows = paymentSetupSummary(used) !== 'clear';
  const from = moneyFollows
    ? (await readFeatureSwitch(tx, 'collect_move_balances')) &&
      (await accountWithMoney(tx, { ...input, used }))
    : null;
  if (moneyFollows && !from) throw new OperationError('COLLECT_MOVE_HAS_TIPS');
  const { handle } = await refuseReset(tx as Tx, {
    profileId,
    userId,
    staffUserId: null,
    now,
    allowBankChange: true,
    moneyFollows,
  });
  const balanceMinor = from
    ? (await balanceIn(tx, profileId)).availableMinor
    : null;
  if (from && !from.canSend && balanceMinor !== 0n)
    throw new OperationError('COLLECT_MOVE_CANNOT_SEND');
  if (!(await mayAssignCollect(tx)))
    throw new OperationError('COLLECT_MOVE_UNAVAILABLE');
  return { handle, used, balanceMinor };
}

const isBlock = (code: string): code is CollectMoveBlock =>
  (COLLECT_MOVE_BLOCKS as readonly string[]).includes(code);

/** `refuseMove`'s answer as a word for a screen: null when nothing stops it. */
async function blockOf(
  db: Database | Tx,
  input: Parameters<typeof refuseMove>[1],
): Promise<CollectMoveBlock | null> {
  try {
    await refuseMove(db, input);
    return null;
  } catch (error) {
    if (!(error instanceof OperationError)) throw error;
    return isBlock(error.code) ? error.code : 'COLLECT_MOVE_UNAVAILABLE';
  }
}

/** Whether supporters can tip the page today, as checkout asks it of an account of their own. */
const takesTips = async (
  db: Database | Tx,
  profileId: string,
  where: Where,
): Promise<boolean> => {
  const [account] = await db
    .select({
      status: paymentAccounts.status,
      charges: paymentAccounts.chargesEnabled,
    })
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.profileId, profileId),
        eq(paymentAccounts.provider, where.provider),
        eq(paymentAccounts.environment, where.environment),
      ),
    );
  return account?.status === 'ACTIVE' && account.charges;
};

/** What `collect.move` pins: a mode, an account or an offer that changed since makes the request stale. */
export async function collectMoveFacts(
  db: Database | Tx,
  input: { profileId: string },
): Promise<{
  mode: string | null;
  accounts: string[];
  lastMoveId: string | null;
}> {
  const { profileId } = input;
  const [page] = UUID.test(profileId)
    ? await db
        .select({ mode: profiles.collectionMode })
        .from(profiles)
        .where(eq(profiles.id, profileId))
    : [];
  if (!page) throw new OperationError('PROFILE_NOT_FOUND');
  const accounts = await db
    .select({ id: paymentAccounts.id })
    .from(paymentAccounts)
    .where(eq(paymentAccounts.profileId, profileId))
    .orderBy(paymentAccounts.id);
  return {
    mode: page.mode,
    accounts: accounts.map(({ id }) => id),
    lastMoveId: (await lastMove(db, profileId))?.id ?? null,
  };
}

/**
 * The serious action's work, in its transaction: the offer, its email and its audit. Nothing about how they
 * are tipped changes. One open offer each; one that lapsed is marked so first.
 */
export async function offerCollectMove(
  tx: Tx,
  input: Where & {
    profileId: string;
    staffUserId: string;
    approverId: string | null;
    requestId: string | null;
    reason: string;
    now: Date;
    sealing: MailSealing;
  },
): Promise<{ moveId: string }> {
  const { profileId, now } = input;
  const reason = checkedReason(input.reason);
  if (!UUID.test(profileId)) throw new OperationError('PROFILE_NOT_FOUND');
  const { userId } = await lockResetSubject(tx, profileId);
  await refuseMove(tx, { ...input, userId });
  const last = await lastMove(tx, profileId);
  if (last && isOpen(last, now))
    throw new OperationError('COLLECT_MOVE_OFFERED');
  await tx
    .update(collectMoves)
    .set({ status: 'expired', endedAt: now })
    .where(
      and(
        eq(collectMoves.profileId, profileId),
        eq(collectMoves.status, 'offered'),
      ),
    );
  const moveId = newId();
  const { lastDay, endsAt } = collectMoveEnd(now);
  await tx.insert(collectMoves).values({
    id: moveId,
    profileId,
    reason,
    offeredBy: input.staffUserId,
    approvedBy: input.approverId,
    approvalRequestId: input.requestId,
    createdAt: now,
    expiresAt: endsAt,
  });
  await mailOwner(tx, input.sealing, {
    userId,
    type: 'collect_move_offer',
    data: { takingTips: await takesTips(tx, profileId, input), lastDay },
    dedupeKey: `collect_move_offer.${moveId}`,
    now,
    expiresAt: endsAt,
  });
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'collect_move.offered',
    permission: PERMISSION,
    subjectType: 'profile',
    subjectId: profileId,
    reason: withAuditChange(reason, { moveId, lastDay }),
    now,
  });
  return { moveId };
}

/** Staff take an open offer back: one person, since it only leaves things as they are. */
export function withdrawCollectMove(
  db: Database,
  input: {
    profileId: string;
    moveId: string;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<void> {
  const { profileId, moveId, staffUserId } = input;
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(moveId) || !UUID.test(profileId))
      throw new OperationError('COLLECT_MOVE_ENDED');
    await db.transaction(async (tx) => {
      const [back] = await tx
        .update(collectMoves)
        .set({ status: 'withdrawn', endedAt: now })
        .where(
          and(
            eq(collectMoves.id, moveId),
            eq(collectMoves.profileId, profileId),
            eq(collectMoves.status, 'offered'),
            gt(collectMoves.expiresAt, now),
          ),
        )
        .returning({ id: collectMoves.id });
      if (!back) throw new OperationError('COLLECT_MOVE_ENDED');
      await recordAudit(tx, {
        staffUserId,
        action: 'collect_move.withdrawn',
        permission: PERMISSION,
        subjectType: 'profile',
        subjectId: profileId,
        reason: withAuditChange(reason, { moveId }),
        now,
      });
    });
  });
}

/**
 * The person takes it up, once the code from their email was right and the bank's name for the account isn't
 * somebody else's. One transaction under the page's lock, which a new payment's row needs: the account that
 * never took money is retired, their tips are collected by TipMe from now on, and a quote taken before can't
 * start a payment after. What was on an account that took money is booked as still there, and never part of
 * what they can withdraw until it has reached the new one. Their name, page, link and codes are not touched. The caller adds the bank next, as
 * for anyone on You collect, and drops the cached provider quotes.
 */
export function acceptCollectMove(
  db: Database,
  input: Where & { userId: string; moveId: string; now?: Date },
): Promise<{ profileId: string; handle: string }> {
  const { userId, moveId } = input;
  const now = input.now ?? new Date();
  return guarded(async () => {
    if (!UUID.test(moveId)) throw new OperationError('COLLECT_MOVE_ENDED');
    return db.transaction(async (tx) => {
      const [seen] = await tx
        .select({ profileId: collectMoves.profileId })
        .from(collectMoves)
        .innerJoin(profiles, eq(profiles.id, collectMoves.profileId))
        .where(and(eq(collectMoves.id, moveId), eq(profiles.userId, userId)));
      if (!seen) throw new OperationError('COLLECT_MOVE_ENDED');
      const { profileId } = seen;
      const owner = await lockResetSubject(tx, profileId);
      const [offer] = await tx
        .select()
        .from(collectMoves)
        .where(eq(collectMoves.id, moveId))
        .for('update');
      if (owner.userId !== userId || !offer || !isOpen(offer, now))
        throw new OperationError('COLLECT_MOVE_ENDED');
      const { handle, used, balanceMinor } = await refuseMove(tx, {
        ...input,
        profileId,
        now,
      });
      const { archivedAccountIds, replacedDestinationIds } =
        await archiveUnusedPaymentSetup(tx, {
          profileId,
          moveId,
          now,
          used,
          ...(balanceMinor === null ? {} : { sweepFrom: now }),
        });
      if (balanceMinor)
        await bookOldBalance(tx, {
          profileId,
          amountMinor: balanceMinor,
          key: moveId,
        });
      await moveToCollect(tx, profileId);
      await tx
        .update(tipQuotes)
        .set({ expiresAt: now })
        .where(
          and(eq(tipQuotes.profileId, profileId), gt(tipQuotes.expiresAt, now)),
        );
      await tx
        .update(collectMoves)
        .set({ status: 'done', endedAt: now })
        .where(eq(collectMoves.id, moveId));
      await recordAudit(tx, {
        staffUserId: userId,
        action: 'collect_move.accepted',
        subjectType: 'profile',
        subjectId: profileId,
        reason: withAuditChange('Taken up by the account owner', {
          moveId,
          archivedAccountIds,
          replacedDestinationIds,
          ...(balanceMinor === null
            ? {}
            : { balanceMinor: balanceMinor.toString() }),
        }),
        now,
      });
      return { profileId, handle };
    });
  });
}

/** Where the person's offer stands. With either switch off there is nothing to say. Reads only. */
export function collectMoveView(
  db: Database,
  input: Where & { userId: string; now?: Date },
): Promise<CollectMoveView> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const [page] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.userId, input.userId));
    const last = page && (await lastMove(db, page.id));
    if (!last || !(await movesOpen(db))) return { state: 'none' };
    if (last.status === 'done')
      return { state: 'done', at: last.endedAt!.toISOString() };
    if (!isOpen(last, now)) return { state: 'ended' };
    const settings = await collectSettingsInForce(db, now);
    return {
      state: 'offered',
      id: last.id,
      lastDay: collectMoveLastDay(last.expiresAt),
      takingTips: await takesTips(db, page.id, input),
      blocked: await blockOf(db, { ...input, profileId: page.id, now }),
      limits: {
        waitHours: settings.delayHours,
        allowanceMinor: settings.allowanceMinor.toString(),
        firstWithdrawalMinor: settings.firstWithdrawalCapMinor.toString(),
        dailyMinor: settings.newDailyLimitMinor.toString(),
      },
    };
  });
}

/**
 * For `tellVerified`: the done email, once, for someone who moved. False when they never moved, so the
 * usual email goes; nobody gets both.
 */
export async function tellCollectMoveDone(
  tx: Tx,
  input: {
    profileId: string;
    userId: string;
    sealing: MailSealing;
    now: Date;
  },
): Promise<boolean> {
  const { profileId, userId, sealing, now } = input;
  const last = await lastMove(tx, profileId);
  if (last?.status !== 'done') return false;
  const [move] = await tx
    .update(collectMoves)
    .set({ toldAt: now })
    .where(and(eq(collectMoves.id, last.id), isNull(collectMoves.toldAt)))
    .returning({ id: collectMoves.id });
  if (!move) return true;
  const settings = await collectSettingsInForce(tx, now);
  await mailOwner(tx, sealing, {
    userId,
    type: 'collect_move_done',
    data: {
      allowanceMinor: settings.allowanceMinor.toString(),
      waitHours: settings.delayHours,
    },
    dedupeKey: `collect_move_done.${move.id}`,
    now,
  });
  return true;
}

/** Everyone still on an older account, the longest on one first, and where each stands. For staff. */
export function olderAccounts(
  db: Database,
  input: Where & { now?: Date },
): Promise<OpsOlderAccounts> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const open = await movesOpen(db);
    const older = and(
      eq(paymentAccounts.provider, input.provider),
      eq(paymentAccounts.environment, input.environment),
      // Undecided with none of these, the next tip puts them on You collect by itself.
      inArray(paymentAccounts.status, [
        'ACTIVE',
        'RESTRICTED',
        'FAILED',
        'UNKNOWN',
      ]),
      or(
        eq(profiles.collectionMode, 'direct'),
        and(isNull(profiles.collectionMode), isNull(profiles.collectLegalName)),
      ),
      ne(profiles.pageState, 'deleted'),
      isNull(profiles.rehearsalRunId),
    );
    const people = await db
      .select({
        profileId: profiles.id,
        userId: profiles.userId,
        handle: profiles.handle,
        name: profiles.displayName,
        total: sql<number>`count(*) OVER ()::int`,
      })
      .from(paymentAccounts)
      .innerJoin(profiles, eq(profiles.id, paymentAccounts.profileId))
      .where(older)
      .orderBy(paymentAccounts.createdAt, profiles.id)
      .limit(LIST_LIMIT);
    const asked = await db
      .select({
        id: approvalRequests.id,
        createdAt: approvalRequests.createdAt,
        profileId: sql<string>`${approvalRequests.payload}->>'profileId'`,
      })
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.action, COLLECT_MOVE_ACTION),
          eq(approvalRequests.status, 'pending'),
          gt(approvalRequests.expiresAt, now),
        ),
      );
    const rows: OpsOlderAccount[] = [];
    // One after another: this is staff's page, and the live database has few connections to spare.
    for (const { profileId, userId, handle, name } of people) {
      const last = await lastMove(db, profileId);
      const waiting = asked.find((request) => request.profileId === profileId);
      rows.push({
        profileId,
        handle,
        name,
        takingTips: await takesTips(db, profileId, input),
        // With the moves switched off nobody can be offered one; why each couldn't is said all the same.
        blocked:
          userId === null
            ? 'PROFILE_NOT_FOUND'
            : open
              ? await blockOf(db, { ...input, profileId, userId, now })
              : 'COLLECT_MOVE_UNAVAILABLE',
        offer:
          last && isOpen(last, now)
            ? {
                id: last.id,
                offeredAt: last.createdAt.toISOString(),
                lastDay: collectMoveLastDay(last.expiresAt),
              }
            : null,
        waiting: waiting
          ? {
              requestId: waiting.id,
              askedAt: waiting.createdAt.toISOString(),
            }
          : null,
      });
    }
    return { open, total: people[0]?.total ?? 0, rows };
  });
}
