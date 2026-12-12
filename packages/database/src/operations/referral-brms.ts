import { normaliseReferralCode } from '@tipme/contracts';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { referralBrms, referralCodes, users } from '../schema.js';
import { recordAudit } from './audit.js';
import { normaliseEmail } from './email-address.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { PERMISSION } from './referral-admin-shared.js';
import {
  tellBrmEnded,
  warnEndedNoticeFailed,
  warnWelcomeFailed,
  welcomeBrm,
} from './referral-notices.js';
import { ensureReferralCode } from './referrals.js';
import { canonicalId, checkedReason } from './staff.js';

/* Referral links, staff side: BRMs, custom codes, codes off, flags cleared (spec §6, §8). */

/** A calendar day as `YYYY-MM-DD`, or an INVALID_INPUT error. */
function checkedDay(text: string): string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text))
    throw new OperationError('INVALID_INPUT');
  const parsed = new Date(`${text}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== text
  )
    throw new OperationError('INVALID_INPUT');
  return text;
}

/* BRMs and codes */

const lockUser = (tx: Tx, userId: string) =>
  tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'referral_user:' + userId}))`,
  );

/** Makes a verified account a BRM from `startsOn`. A past BRM gets a new period. */
export async function makeBrm(
  db: Database,
  input: {
    actorId: string;
    displayName: string;
    startsOn: string;
    now?: Date;
    /** When given, the person is told at once (the `referrals` switch is on); else the daily run tells them. */
    notify?: { sealing: MailSealing } | null;
  } & (
    { email: string; accountId?: never } | { accountId: string; email?: never }
  ),
): Promise<{ userId: string; brmId: string; code: string | null }> {
  // By email for a new BRM; by account for "Make again", where an account that is gone or closed
  // (deleted_at set) is refused as BRM_ACCOUNT_NOT_FOUND, never made a BRM on some other account.
  const byAccount = input.accountId !== undefined;
  const email = byAccount ? null : normaliseEmail(input.email ?? '');
  const accountId = byAccount ? canonicalId(input.accountId) : null;
  const displayName =
    typeof input.displayName === 'string' ? input.displayName.trim() : '';
  if (
    byAccount === (input.email !== undefined) ||
    (!byAccount && !email) ||
    displayName.length < 1 ||
    displayName.length > 80
  )
    throw new OperationError('INVALID_INPUT');
  const startsOn = checkedDay(input.startsOn);
  const now = input.now ?? new Date();
  return guarded(async () => {
    const made = await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            byAccount
              ? accountId
                ? eq(users.id, accountId)
                : sql`false`
              : sql`lower(${users.email}) = ${email}`,
            isNotNull(users.emailVerifiedAt),
            isNull(users.deletedAt),
          ),
        )
        .limit(1);
      if (!user)
        throw new OperationError(
          byAccount ? 'BRM_ACCOUNT_NOT_FOUND' : 'ACCOUNT_NOT_FOUND',
        );
      await lockUser(tx, user.id);
      const [open] = await tx
        .select({ id: referralBrms.id })
        .from(referralBrms)
        .where(
          and(eq(referralBrms.userId, user.id), isNull(referralBrms.endsOn)),
        );
      if (open) throw new OperationError('ALREADY_BRM');
      const brmId = newId();
      await tx.insert(referralBrms).values({
        id: brmId,
        userId: user.id,
        displayName,
        startsOn,
        createdBy: input.actorId,
        createdAt: now,
      });
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.brm_made',
        permission: PERMISSION,
        subjectType: 'user',
        subjectId: user.id,
        reason: `Made a BRM from ${startsOn}`,
        now,
      });
      return { userId: user.id, brmId };
    });
    const { userId, brmId } = made;
    // A BRM needs a link to hand out. Not part of the change: the code is also made on first open.
    const code = await ensureReferralCode(db, userId).catch(() => null);
    if (input.notify)
      // After the commit, and never a reason to fail: the daily run tells anyone left untold.
      await welcomeBrm(db, input.notify.sealing, { brmId, now }).catch(
        warnWelcomeFailed,
      );
    return { userId, brmId, code: code?.code ?? null };
  });
}

/** Closes the account's open BRM period on `endsOn`. Their code stays live and their referrals stay. */
export async function endBrm(
  db: Database,
  input: {
    actorId: string;
    userId: string;
    endsOn: string;
    reason: string;
    sealing: MailSealing;
    now?: Date;
  },
): Promise<void> {
  const endsOn = checkedDay(input.endsOn);
  const reason = checkedReason(input.reason);
  const userId = canonicalId(input.userId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!userId) throw new OperationError('BRM_NOT_FOUND');
      await lockUser(tx, userId);
      const [open] = await tx
        .select({
          id: referralBrms.id,
          startsOn: referralBrms.startsOn,
          displayName: referralBrms.displayName,
          welcomedAt: referralBrms.welcomedAt,
        })
        .from(referralBrms)
        .where(
          and(eq(referralBrms.userId, userId), isNull(referralBrms.endsOn)),
        )
        // Row lock: a welcome claiming this row at the same moment commits first, so `welcomedAt`
        // is never stale here (welcomeBrm's claim in turn re-checks `ends_on IS NULL`).
        .for('update');
      if (!open) throw new OperationError('BRM_NOT_FOUND');
      if (endsOn < open.startsOn) throw new OperationError('INVALID_INPUT');
      await tx
        .update(referralBrms)
        .set({ endsOn })
        .where(eq(referralBrms.id, open.id));
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.brm_ended',
        permission: PERMISSION,
        subjectType: 'user',
        subjectId: userId,
        reason: `${reason} (BRM period ended ${endsOn})`,
        now,
      });
      // Told only if they were told they were made one. A failure to tell never undoes the end.
      if (open.welcomedAt)
        await tx
          .transaction((sp) =>
            tellBrmEnded(sp, input.sealing, {
              brmId: open.id,
              userId,
              displayName: open.displayName,
              endsOn,
              now,
            }),
          )
          .catch(warnEndedNoticeFailed);
    }),
  );
}

/**
 * Gives the account a custom code (4-20 letters, digits, hyphen) and switches its live code off.
 * A code never repeats, even switched off, so any code that ever existed, whoever has it, is
 * CODE_TAKEN. An account whose codes are all off gets the custom code live.
 */
export async function setCustomCode(
  db: Database,
  input: { actorId: string; userId: string; code: string; now?: Date },
): Promise<{ id: string; code: string }> {
  const code = normaliseReferralCode(
    typeof input.code === 'string' ? input.code : '',
  );
  if (!code) throw new OperationError('INVALID_INPUT');
  const userId = canonicalId(input.userId);
  const now = input.now ?? new Date();
  return guarded(async () => {
    try {
      return await db.transaction(async (tx) => {
        if (!userId) throw new OperationError('ACCOUNT_NOT_FOUND');
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, userId), isNull(users.deletedAt)));
        if (!user) throw new OperationError('ACCOUNT_NOT_FOUND');
        await lockUser(tx, userId);
        const [clash] = await tx
          .select({ id: referralCodes.id })
          .from(referralCodes)
          .where(sql`upper(${referralCodes.code}) = ${code}`)
          .limit(1);
        if (clash) throw new OperationError('CODE_TAKEN');
        const [old] = await tx
          .update(referralCodes)
          .set({ switchedOffAt: now })
          .where(
            and(
              eq(referralCodes.userId, userId),
              isNull(referralCodes.switchedOffAt),
            ),
          )
          .returning({ code: referralCodes.code });
        const id = newId();
        await tx.insert(referralCodes).values({
          id,
          code,
          userId,
          custom: true,
          createdAt: now,
        });
        await recordAudit(tx, {
          staffUserId: input.actorId,
          action: 'referral.code_set',
          permission: PERMISSION,
          subjectType: 'user',
          subjectId: userId,
          reason: `Custom referral code set (was ${old?.code ?? 'none'}; now ${code})`,
          now,
        });
        return { id, code };
      });
    } catch (error) {
      // Two staff setting the same code at once: the unique index decides.
      if (sqlStateOf(error) === '23505') throw new OperationError('CODE_TAKEN');
      throw error;
    }
  });
}

/**
 * Switches a code off: new opens record nothing, referrals already made keep counting. A code
 * already off is left as it is and writes no second audit row (`changed: false`).
 */
export async function switchCodeOff(
  db: Database,
  input: { actorId: string; codeId: string; reason: string; now?: Date },
): Promise<{ changed: boolean }> {
  const reason = checkedReason(input.reason);
  const codeId = canonicalId(input.codeId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!codeId) throw new OperationError('REFERRAL_NOT_FOUND');
      const [switched] = await tx
        .update(referralCodes)
        .set({ switchedOffAt: now })
        .where(
          and(
            eq(referralCodes.id, codeId),
            isNull(referralCodes.switchedOffAt),
          ),
        )
        .returning({ code: referralCodes.code });
      if (!switched) {
        const [exists] = await tx
          .select({ id: referralCodes.id })
          .from(referralCodes)
          .where(eq(referralCodes.id, codeId));
        if (!exists) throw new OperationError('REFERRAL_NOT_FOUND');
        return { changed: false };
      }
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.code_off',
        permission: PERMISSION,
        subjectType: 'referral_code',
        subjectId: codeId,
        reason,
        now,
      });
      return { changed: true };
    }),
  );
}

/** Marks a flag looked at. A flag already resolved is left as it is, with no second audit row. */
export async function clearFlag(
  db: Database,
  input: { actorId: string; flagId: string; reason: string; now?: Date },
): Promise<{ changed: boolean }> {
  const reason = checkedReason(input.reason);
  const flagId = canonicalId(input.flagId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!flagId) throw new OperationError('REFERRAL_NOT_FOUND');
      const result = await tx.execute(sql`
        UPDATE referral_flags
           SET resolved_at = ${now.toISOString()}::timestamptz, resolution = 'cleared',
               resolved_by = ${input.actorId}::uuid
         WHERE id = ${flagId}::uuid AND resolved_at IS NULL
        RETURNING id`);
      if (result.rows.length === 0) {
        const exists = await tx.execute(
          sql`SELECT 1 FROM referral_flags WHERE id = ${flagId}::uuid`,
        );
        if (exists.rows.length === 0)
          throw new OperationError('REFERRAL_NOT_FOUND');
        return { changed: false };
      }
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.flag_cleared',
        permission: PERMISSION,
        subjectType: 'referral_flag',
        subjectId: flagId,
        reason,
        now,
      });
      return { changed: true };
    }),
  );
}
