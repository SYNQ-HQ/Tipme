import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  and,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  emailCodeLockouts,
  emailCodes,
  emailTokens,
  legacyEmailCodeLockouts,
  profiles,
  sessions,
  staff,
  users,
} from '../schema.js';
import { cancelResetsOnEmailChange } from './account-reset.js';
import { recordAudit } from './audit.js';
import {
  emailChangedAtFor,
  maskEmail,
  maskEmailInWords,
  normaliseEmail,
  mailboxKey,
  normaliseStaffEmail,
} from './email-address.js';
import { guarded } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { attachReferral, type ReferralAtCreation } from './referrals.js';
import {
  dropOpsAccess,
  isActiveStaff,
  lockedActiveStaff,
  lockStaffAdmin,
  looksLikeAuditChange,
  voidEnrolments,
  withAuditChange,
} from './staff.js';

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const EMAIL_CODES_PER_HOUR = 3;
const CODE_WINDOW_MS = 60 * 60_000;
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60_000;
/** A wrong code counts towards the lock only if the one before it was less than this long ago. */
export const FAILURE_WINDOW_MS = 60 * 60_000;

export type EmailCodePurpose =
  | 'sign_in'
  | 'email_change'
  | 'recovery_email'
  | 'recovery'
  | 'recovery_new_email'
  | 'payout_destination'
  | 'giving_withdrawal'
  | 'developer_live_key'
  | 'withdrawal_pin'
  | 'business_owner_invite'
  | 'browser_unlock'
  | 'business_accountant';

/** `approves`: the one thing a code is for, when its purpose alone doesn't say; it matches no other. */
const hmacOf = (
  secret: string,
  email: string,
  purpose: string,
  code: string,
  approves?: string,
) =>
  createHmac('sha256', secret)
    .update(
      `email:${email}:${purpose}:${code}${approves === undefined ? '' : `:${approves}`}`,
    )
    .digest('hex');

const sameHex = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** When the lock on this address and purpose ends, or null when there is none. */
async function lockedUntil(
  tx: Database | Tx,
  email: string,
  purpose: EmailCodePurpose,
  now: Date,
): Promise<Date | null> {
  const [row] = await tx
    .select({ until: emailCodeLockouts.lockedUntil })
    .from(emailCodeLockouts)
    .where(
      and(
        eq(emailCodeLockouts.email, email),
        eq(emailCodeLockouts.purpose, purpose),
      ),
    );
  return row?.until && row.until > now ? row.until : null;
}

/**
 * A code request's answer. A refusal says when a new code can be asked for: the lock's end, or
 * when the oldest code counted in the last hour leaves it. Both are per address (or inbox), never
 * per account, so saying so reveals nothing about who has an account.
 */
export type IssuedEmailCode =
  { status: 'sent' } | { status: 'rate_limited' | 'locked'; retryAt: Date };

/**
 * Issues a code and queues its email in one transaction, within the limits: codes per hour count
 * per inbox (`john+1@gmail.com` and `j.ohn@gmail.com` are one), and the code goes to the address as
 * typed.
 */
export async function issueEmailCode(
  tx: Tx,
  sealing: MailSealing,
  input: {
    email: string;
    purpose: EmailCodePurpose;
    mailType: string;
    secret: string;
    userId?: string | null;
    now: Date;
    codesPerHour?: number;
    /** The one thing this code approves (see `hmacOf`). */
    approves?: string;
    /** What the email says besides the code, for a type that says more. */
    mailData?: Record<string, unknown>;
  },
): Promise<IssuedEmailCode> {
  const locked = await lockedUntil(tx, input.email, input.purpose, input.now);
  if (locked) return { status: 'locked', retryAt: locked };
  const inbox = mailboxKey(input.email);
  const limit = input.codesPerHour ?? EMAIL_CODES_PER_HOUR;
  // No codes allowed at all: nothing to age out, so the wait is the whole hour.
  if (limit <= 0)
    return {
      status: 'rate_limited',
      retryAt: new Date(input.now.getTime() + CODE_WINDOW_MS),
    };
  // The newest `limit` codes in the hour: with that many, the oldest of them must age out first.
  const recent = await tx
    .select({ createdAt: emailCodes.createdAt })
    .from(emailCodes)
    .where(
      and(
        // The exact address as well: rows written before `inbox` existed have none.
        or(eq(emailCodes.inbox, inbox), eq(emailCodes.email, input.email)),
        // Per purpose: someone's email change can't use up the owner's sign-in codes.
        eq(emailCodes.purpose, input.purpose),
        gte(
          emailCodes.createdAt,
          new Date(input.now.getTime() - CODE_WINDOW_MS),
        ),
      ),
    )
    .orderBy(desc(emailCodes.createdAt))
    .limit(limit);
  const oldest = recent.at(-1);
  if (oldest && recent.length >= limit)
    return {
      status: 'rate_limited',
      retryAt: new Date(oldest.createdAt.getTime() + CODE_WINDOW_MS),
    };
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = newId();
  const expiresAt = new Date(input.now.getTime() + EMAIL_CODE_TTL_MS);
  await tx.insert(emailCodes).values({
    id,
    email: input.email,
    inbox,
    codeHmac: hmacOf(
      input.secret,
      input.email,
      input.purpose,
      code,
      input.approves,
    ),
    purpose: input.purpose,
    expiresAt,
    createdAt: input.now,
  });
  await enqueueMail(tx, sealing, {
    type: input.mailType,
    to: input.email,
    userId: input.userId ?? null,
    data: { ...input.mailData, code },
    dedupeKey: `${input.mailType}.${id}`,
    // A code that can't arrive in time is never sent late.
    expiresAt,
    now: input.now,
  });
  return { status: 'sent' };
}

/** A check refused by a lock, with when the lock ends: the 429's wait (review of #550, m2). */
export type EmailCodeLocked = { status: 'locked'; retryAt: Date };

export type EmailCodeCheck = 'ok' | 'invalid' | 'expired' | EmailCodeLocked;

/** The right code, for a request that may be sent twice: which one it was, and if already spent. */
export type EmailCodeRight = { status: 'right'; id: string; spent: boolean };

/**
 * Checks a code against the latest one for the address and purpose. Five wrong codes lock that
 * address and purpose for 15 minutes; a wrong code more than an hour after the last one starts the
 * count again. A right code clears its own purpose's count. Must run in the caller's transaction,
 * with whatever it unlocks.
 *
 * `again` is for a request that may be sent twice: the right code answers `right`, with its id, even
 * when already spent (and not yet expired). A wrong guess at a spent code then counts like any other.
 */
export async function checkEmailCode<Again extends boolean = false>(
  tx: Tx,
  input: {
    email: string;
    purpose: EmailCodePurpose;
    code: string;
    secret: string;
    now: Date;
    /** Leave a right code unspent: for checking it alongside another code. */
    keep?: boolean;
    /** What the code must have been sent to approve (see `hmacOf`). */
    approves?: string;
    again?: Again;
  },
): Promise<
  Again extends true
    ? Exclude<EmailCodeCheck, 'ok'> | EmailCodeRight
    : EmailCodeCheck
> {
  return (await judgeEmailCode(tx, input)) as Awaited<
    ReturnType<typeof checkEmailCode<Again>>
  >;
}

async function judgeEmailCode(
  tx: Tx,
  input: Parameters<typeof checkEmailCode<boolean>>[1],
): Promise<EmailCodeCheck | EmailCodeRight> {
  if (!/^\d{6}$/.test(input.code)) return 'invalid';
  // One check at a time per address and purpose, before the lock is read: checks that arrive
  // together are judged in turn, so none that read "not locked" can be judged after the fifth
  // wrong code set the lock (review of #550, I2). Held until the caller's transaction ends.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`email_code:${input.purpose}:${input.email}`}, 0))`,
  );
  const running = await lockedUntil(tx, input.email, input.purpose, input.now);
  if (running) return { status: 'locked', retryAt: running };
  const [latest] = await tx
    .select()
    .from(emailCodes)
    .where(
      and(
        eq(emailCodes.email, input.email),
        eq(emailCodes.purpose, input.purpose),
      ),
    )
    .orderBy(desc(emailCodes.createdAt))
    .limit(1)
    .for('update');
  // With no code waiting there is nothing to guess: counting it would let anyone lock an address.
  const spent = latest?.consumedAt != null;
  if (!latest || (spent && !input.again)) return 'invalid';
  const matches = sameHex(
    latest.codeHmac,
    hmacOf(
      input.secret,
      input.email,
      input.purpose,
      input.code,
      input.approves,
    ),
  );
  const thisLock = and(
    eq(emailCodeLockouts.email, input.email),
    eq(emailCodeLockouts.purpose, input.purpose),
  );
  if (!matches) {
    // A code that has run out can't be guessed into anything, so a wrong guess at it isn't counted:
    // otherwise a stranger could keep an address locked with one old code (review of #550, M6).
    if (latest.expiresAt <= input.now) return 'invalid';
    const windowStart = new Date(input.now.getTime() - FAILURE_WINDOW_MS);
    const [row] = await tx
      .insert(emailCodeLockouts)
      .values({
        email: input.email,
        purpose: input.purpose,
        failures: 1,
        lastFailureAt: input.now,
      })
      .onConflictDoUpdate({
        target: [emailCodeLockouts.email, emailCodeLockouts.purpose],
        // A mistake an hour or more after the last one (exactly 60 minutes included) is the first
        // again (owner, 18 Dec 2026).
        set: {
          failures: sql`CASE WHEN ${emailCodeLockouts.lastFailureAt} > ${windowStart.toISOString()}::timestamptz
            THEN ${emailCodeLockouts.failures} + 1 ELSE 1 END`,
          lastFailureAt: input.now,
        },
      })
      .returning({ failures: emailCodeLockouts.failures });
    if ((row?.failures ?? 0) < MAX_FAILURES) return 'invalid';
    const retryAt = new Date(input.now.getTime() + LOCKOUT_MS);
    await tx
      .update(emailCodeLockouts)
      .set({ failures: 0, lockedUntil: retryAt })
      .where(thisLock);
    return { status: 'locked', retryAt };
  }
  if (latest.expiresAt <= input.now) return 'expired';
  if (!input.keep && !spent)
    await tx
      .update(emailCodes)
      .set({ consumedAt: input.now })
      .where(eq(emailCodes.id, latest.id));
  await tx.delete(emailCodeLockouts).where(thisLock);
  return input.again ? { status: 'right', id: latest.id, spent } : 'ok';
}

/**
 * Emails a 6-digit sign-in code. The caller answers the same whatever happens here, so the
 * response never reveals which addresses have accounts. A malformed address stores nothing.
 */
export function requestEmailSignInCode(
  db: Database,
  sealing: MailSealing,
  input: {
    email: string;
    secret: string;
    now?: Date;
    codesPerHour?: number;
  },
): Promise<
  IssuedEmailCode & {
    /** No proven account holds this address (for the API's spike alert; never shown). */
    unowned: boolean;
  }
> {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.resolve({ status: 'sent', unowned: false });
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(verifiedOwner(email));
      return {
        ...(await issueEmailCode(tx, sealing, {
          email,
          purpose: 'sign_in',
          mailType: 'sign_in_code',
          secret: input.secret,
          userId: owner?.id ?? null,
          now,
          ...(input.codesPerHour === undefined
            ? {}
            : { codesPerHour: input.codesPerHour }),
        })),
        unowned: !owner,
      };
    }),
  );
}

export const verifiedOwner = (email: string) =>
  and(
    sql`lower(${users.email}) = ${email}`,
    isNotNull(users.emailVerifiedAt),
    isNull(users.deletedAt),
  );

export type EmailVerifyResult =
  | { status: 'ok'; userId: string; created: boolean }
  | { status: 'invalid' | 'expired' }
  | EmailCodeLocked;

/**
 * A correct code signs in to the account where this address is proven, creating it the first
 * time. Only a proven address can sign in: anyone else's unproven claim of it is cleared here, so
 * typing a victim's address onto your own account can never later sign them into it.
 */
export function verifyEmailSignInCode(
  db: Database,
  sealing: MailSealing,
  input: {
    email: string;
    code: string;
    secret: string;
    deviceHash: string | null;
    deviceLabel?: string;
    webOrigin: string;
    /** What the visitor arrived with; fixed for the new account in this same transaction. */
    referral?: ReferralAtCreation;
    now?: Date;
  },
): Promise<EmailVerifyResult> {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.resolve({ status: 'invalid' });
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx): Promise<EmailVerifyResult> => {
      const checked = await checkEmailCode(tx, {
        email,
        purpose: 'sign_in',
        code: input.code,
        secret: input.secret,
        now,
      });
      if (checked !== 'ok')
        return typeof checked === 'string' ? { status: checked } : checked;
      await tx
        .update(users)
        .set({ email: null })
        .where(
          and(
            sql`lower(${users.email}) = ${email}`,
            isNull(users.emailVerifiedAt),
          ),
        );
      await tx
        .delete(emailTokens)
        .where(
          and(
            sql`lower(${emailTokens.email}) = ${email}`,
            eq(emailTokens.purpose, 'verify'),
            isNull(emailTokens.usedAt),
          ),
        );
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(verifiedOwner(email));
      if (owner) {
        if (input.deviceHash) {
          const [seen] = await tx
            .select({ id: sessions.id })
            .from(sessions)
            .where(
              and(
                eq(sessions.userId, owner.id),
                eq(sessions.deviceHash, input.deviceHash),
              ),
            )
            .limit(1);
          if (!seen)
            await enqueueMail(tx, sealing, {
              type: 'new_sign_in_notice',
              to: email,
              userId: owner.id,
              data: {
                deviceLabel: (input.deviceLabel ?? '').slice(0, 80),
                at: now.toISOString(),
              },
              dedupeKey: `new_sign_in_notice.${owner.id}.${newId()}`,
              now,
            });
        }
        return { status: 'ok', userId: owner.id, created: false };
      }
      const id = newId();
      await tx.insert(users).values({ id, email, emailVerifiedAt: now });
      await enqueueMail(tx, sealing, {
        type: 'welcome',
        to: email,
        userId: id,
        data: {},
        dedupeKey: `welcome.${id}`,
        now,
      });
      if (input.referral)
        await attachReferral(tx, { userId: id, referral: input.referral, now });
      return { status: 'ok', userId: id, created: true };
    }),
  );
}

/** The proven address a move to `email` leaves, which has to agree to it; null when there is none. */
const leftAddress = (
  me: { email: string | null; verifiedAt: Date | null } | undefined,
  email: string,
): string | null => {
  const current = me?.verifiedAt ? me.email?.toLowerCase() : null;
  return current && current !== email ? current : null;
};

type CodeRefused = Exclude<IssuedEmailCode, { status: 'sent' }>;

/** One of the two codes can't be sent: rolls the other back, so neither counts. */
class ChangeCodeRefused extends Error {
  constructor(readonly answer: CodeRefused) {
    super('email change code refused');
  }
}

/**
 * A code to the new address, and one to the current address that names it: both are needed to move.
 * `signInCode` says whether there was a current address to ask. The caller answers the same whether
 * or not the new address is in use.
 */
export function requestEmailChangeCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; email: string; secret: string; now?: Date },
): Promise<
  | { status: 'sent'; signInCode: boolean }
  | CodeRefused
  | { status: 'staff_account' }
> {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.resolve({ status: 'sent', signInCode: false });
  const now = input.now ?? new Date();
  return guarded(() =>
    db
      .transaction(async (tx) => {
        if (await isActiveStaff(tx, input.userId))
          return { status: 'staff_account' as const };
        const [me] = await tx
          .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
          .from(users)
          .where(eq(users.id, input.userId));
        const current = leftAddress(me, email);
        const common = {
          purpose: 'email_change' as const,
          secret: input.secret,
          userId: input.userId,
          now,
        };
        const answers = [
          await issueEmailCode(tx, sealing, {
            ...common,
            email,
            mailType: 'email_change_code',
          }),
          ...(current
            ? [
                await issueEmailCode(tx, sealing, {
                  ...common,
                  email: current,
                  mailType: 'email_change_approval_code',
                  approves: email,
                  mailData: { newEmailHint: maskEmailInWords(email) },
                }),
              ]
            : []),
        ];
        for (const answer of answers)
          if (answer.status !== 'sent') throw new ChangeCodeRefused(answer);
        return { status: 'sent' as const, signInCode: current !== null };
      })
      .catch((error: unknown) => {
        if (error instanceof ChangeCodeRefused) return error.answer;
        throw error;
      }),
  );
}

export type EmailChangeResult =
  | { status: 'ok'; email: string; handle: string | null }
  | {
      status:
        | 'invalid'
        | 'expired'
        | 'taken'
        | 'staff_account'
        | 'needs_sign_in_code';
    }
  | EmailCodeLocked;

/**
 * Moves the account to a proven new address, once the current one has agreed to it with its own code:
 * the old address is told and every other session ends. Someone who can't read the current address
 * uses account recovery (email-recovery.ts), which waits 24 hours and tells that address.
 * Refused for active staff: an owner's reset is emailed here, so moving it is a server-side decision.
 */
export function changeEmail(
  db: Database,
  sealing: MailSealing,
  input: {
    userId: string;
    email: string;
    /** From the new address. */
    code: string;
    /** From the current address, when it is proven. */
    signInCode?: string;
    secret: string;
    keepSessionId: string;
    now?: Date;
  },
): Promise<EmailChangeResult> {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.resolve({ status: 'invalid' });
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx): Promise<EmailChangeResult> => {
      if (await lockedActiveStaff(tx, input.userId))
        return { status: 'staff_account' };
      const [me] = await tx
        .select({
          email: users.email,
          verifiedAt: users.emailVerifiedAt,
          recoveryEmail: users.recoveryEmail,
        })
        .from(users)
        .where(eq(users.id, input.userId))
        .for('update');
      const current = leftAddress(me, email);
      if (current && !input.signInCode) return { status: 'needs_sign_in_code' };
      const checks = [
        { email, code: input.code },
        ...(current && input.signInCode
          ? [{ email: current, code: input.signInCode, approves: email }]
          : []),
        // In one order whoever asks, as each takes its address's lock.
      ].sort((a, b) => (a.email < b.email ? -1 : 1));
      // Neither code is spent until both are right, so a typo in one doesn't kill the other.
      for (const keep of [true, false])
        for (const check of checks) {
          const checked = await checkEmailCode(tx, {
            ...check,
            purpose: 'email_change',
            secret: input.secret,
            now,
            keep,
          });
          if (checked !== 'ok')
            return typeof checked === 'string' ? { status: checked } : checked;
        }
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(verifiedOwner(email));
      if (owner && owner.id !== input.userId) return { status: 'taken' };
      await tx
        .update(users)
        .set({ email: null })
        .where(
          and(
            sql`lower(${users.email}) = ${email}`,
            isNull(users.emailVerifiedAt),
            ne(users.id, input.userId),
          ),
        );
      await tx
        .update(users)
        .set({
          email,
          emailVerifiedAt: now,
          emailChangedAt: emailChangedAtFor(email, now),
          // The sign-in address can't also be its own way back in.
          ...(me?.recoveryEmail?.toLowerCase() === email
            ? { recoveryEmail: null, recoveryEmailVerifiedAt: null }
            : {}),
        })
        .where(eq(users.id, input.userId));
      // A real change of address ends the open reset: its link went to the old one (spec §5.8).
      await cancelResetsOnEmailChange(tx, {
        userId: input.userId,
        from: me?.email ?? null,
        to: email,
        now,
      });
      if (me?.email && me.verifiedAt && me.email !== email)
        await enqueueMail(tx, sealing, {
          type: 'email_changed_notice',
          to: me.email,
          userId: input.userId,
          data: { newEmailHint: maskEmail(email) },
          dedupeKey: `email_changed_notice.${input.userId}.${newId()}`,
          now,
        });
      // A confirmation link from before this change can't move the account back.
      await tx
        .update(emailTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(emailTokens.userId, input.userId),
            eq(emailTokens.purpose, 'verify'),
            isNull(emailTokens.usedAt),
          ),
        );
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.userId, input.userId),
            isNull(sessions.revokedAt),
            ne(sessions.id, input.keepSessionId),
          ),
        );
      // Not staff (checked above), but a removed person's leftovers must not survive the move.
      await dropOpsAccess(tx, input.userId, now);
      const [page] = await tx
        .select({ handle: profiles.handleLower })
        .from(profiles)
        .where(eq(profiles.userId, input.userId));
      return { status: 'ok', email, handle: page?.handle ?? null };
    }),
  );
}

/**
 * For `pnpm ops:set-email`: gives an existing account a proven address, on someone's say-so. Named
 * by page handle, or by its current address for accounts with no page, such as staff. The old
 * address is told when a mail key is at hand; the log says whether it was.
 */
export function setAccountEmail(
  db: Database,
  input: ({ handle: string } | { currentEmail: string }) & {
    email: string;
    reason: string;
    sealing?: MailSealing;
    now?: Date;
  },
): Promise<
  | 'set'
  | 'taken'
  | 'not_found'
  | 'invalid'
  | 'bad_reason'
  | 'needs_mail_key'
  | 'staff_mailbox_taken'
> {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.resolve('invalid');
  if (looksLikeAuditChange(input.reason)) return Promise.resolve('bad_reason');
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      // Who is staff must hold still, and it keeps this in the order deleting an account uses.
      await lockStaffAdmin(tx);
      const current =
        'currentEmail' in input ? normaliseEmail(input.currentEmail) : null;
      const [page] =
        'handle' in input
          ? await tx
              .select({ userId: profiles.userId })
              .from(profiles)
              .where(eq(profiles.handleLower, input.handle.toLowerCase()))
          : current
            ? await tx
                .select({ userId: users.id })
                .from(users)
                .where(verifiedOwner(current))
            : [];
      if (!page?.userId) return 'not_found';
      const [owner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(verifiedOwner(email));
      if (owner && owner.id !== page.userId) return 'taken';
      // The one route that may move a staff account: whoever runs it vouches, and it's logged.
      const isStaff = await lockedActiveStaff(tx, page.userId);
      // Someone's staff address must not move unseen: without a key the old one can't be told.
      if (isStaff && !input.sealing) return 'needs_mail_key';
      const mailbox = normaliseStaffEmail(email);
      const others = await tx
        .select({ email: users.email })
        .from(staff)
        .innerJoin(users, eq(users.id, staff.userId))
        .where(and(isNull(staff.revokedAt), ne(staff.userId, page.userId)));
      if (
        others.some(
          (other) =>
            other.email && normaliseStaffEmail(other.email) === mailbox,
        )
      )
        return 'staff_mailbox_taken';
      const [before] = await tx
        .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, page.userId));
      await tx
        .update(users)
        .set({
          email,
          emailVerifiedAt: now,
          emailChangedAt: emailChangedAtFor(email, now),
        })
        .where(eq(users.id, page.userId));
      await cancelResetsOnEmailChange(tx, {
        userId: page.userId,
        from: before?.email ?? null,
        to: email,
        now,
      });
      if (isStaff) await voidEnrolments(tx, page.userId, now);
      const tell =
        input.sealing && before?.email && before.verifiedAt
          ? before.email !== email
          : false;
      if (tell)
        await enqueueMail(tx, input.sealing!, {
          type: 'email_changed_notice',
          to: before!.email!,
          userId: page.userId,
          data: { newEmailHint: maskEmail(email) },
          dedupeKey: `email_changed_notice.${page.userId}.${newId()}`,
          now,
        });
      await recordAudit(tx, {
        staffUserId: null,
        action: 'account.email_set_by_script',
        subjectType: 'user',
        subjectId: page.userId,
        reason: withAuditChange(input.reason, {
          from: before?.email ? maskEmail(before.email) : null,
          to: maskEmail(email),
          staff: isStaff,
          oldAddressNotified: tell,
        }),
        now,
      });
      return 'set';
    }),
  );
}

/**
 * These hold addresses anyone can type, so they don't stay: codes go a day after expiring, and a
 * failure count goes once no code for its purpose remains and no lock is running. Returns lockout
 * rows removed. The old per-address rows (before 0171, written only by the previous release during
 * a switch) go once their lock has passed.
 */
export async function purgeEmailCodes(
  db: Database,
  now: Date,
): Promise<number> {
  await db
    .delete(emailCodes)
    .where(lt(emailCodes.expiresAt, new Date(now.getTime() - 86_400_000)));
  const removed = await db
    .delete(emailCodeLockouts)
    .where(
      and(
        or(
          isNull(emailCodeLockouts.lockedUntil),
          lt(emailCodeLockouts.lockedUntil, now),
        ),
        sql`NOT EXISTS (SELECT 1 FROM ${emailCodes} c
              WHERE c.email = ${emailCodeLockouts.email} AND c.purpose = ${emailCodeLockouts.purpose})`,
      ),
    )
    .returning({ email: emailCodeLockouts.email });
  await db
    .delete(legacyEmailCodeLockouts)
    .where(
      or(
        isNull(legacyEmailCodeLockouts.lockedUntil),
        lt(legacyEmailCodeLockouts.lockedUntil, now),
      ),
    );
  return removed.length;
}
