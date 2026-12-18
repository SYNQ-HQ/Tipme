import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { users } from '../schema.js';
import {
  checkEmailCode,
  issueEmailCode,
  type EmailCodeCheck,
} from './email-sign-in.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { BANK_CHANGE_HOLD_MS } from './payout-destinations.js';

// Public API step 6a (spec "Keys": "Making a live key needs a code emailed to the account"; owner,
// 18 Dec 2026): making or rolling a live key is confirmed with a code sent to the account's own
// verified address. The code is for this one purpose (`developer_live_key`): a sign-in, bank or
// withdrawal code never makes a key, nor the reverse.

// For 72 hours after the sign-in email moves, no live key is made or rolled and no code is sent for
// one (review of #542, I2): the same hold as bank changes (payout-destinations.ts), for the same reason.
// A stolen session could otherwise move the address, have the code sent to itself and make a live
// secret key that outlives the owner's recovery. Revoking needs no code and is never held.

async function verifiedEmail(
  db: Pick<Database, 'select'>,
  userId: string,
): Promise<string | null> {
  const [user] = await db
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.id, userId),
        isNotNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
      ),
    );
  return user?.email?.toLowerCase() ?? null;
}

/** Until when live keys are held after an email change; null when they can be made now. */
export async function liveKeysHeldUntil(
  db: Pick<Database, 'select'>,
  userId: string,
  now: Date,
): Promise<Date | null> {
  const [user] = await db
    .select({ changedAt: users.emailChangedAt })
    .from(users)
    .where(eq(users.id, userId));
  if (!user?.changedAt) return null;
  const until = new Date(user.changedAt.getTime() + BANK_CHANGE_HOLD_MS);
  return until > now ? until : null;
}

/** The dashboard's confirmation of a live key: the emailed code, and how to seal the notice. */
export interface LiveKeyConfirm {
  code: string;
  secret: string;
  sealing: MailSealing;
}

/**
 * Checks and spends a live key code in the caller's transaction (review of #542, M3: the code is spent
 * with the key it makes). A refusal is returned, not thrown, so the caller can commit the wrong try
 * towards the lockout before refusing.
 */
export async function spendLiveKeyCodeIn(
  tx: Tx,
  input: { userId: string; code: string; secret: string; now: Date },
): Promise<
  { email: string } | { refused: Exclude<EmailCodeCheck, 'ok'> | 'no_email' }
> {
  const email = await verifiedEmail(tx, input.userId);
  if (!email) return { refused: 'no_email' };
  const checked = await checkEmailCode(tx, {
    email,
    purpose: 'developer_live_key',
    code: input.code,
    secret: input.secret,
    now: input.now,
  });
  return checked === 'ok' ? { email } : { refused: checked };
}

/**
 * Sends a live key code to the account's own verified address; the caller never names one. During the
 * hold after an email change, none is sent: `held`, with until when.
 */
export function requestDeveloperLiveKeyCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; secret: string; now?: Date },
): Promise<
  | { status: 'sent' | 'rate_limited' | 'locked' | 'no_email' }
  | { status: 'held'; until: Date }
> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx: Tx) => {
      const until = await liveKeysHeldUntil(tx, input.userId, now);
      if (until) return { status: 'held' as const, until };
      const email = await verifiedEmail(tx, input.userId);
      if (!email) return { status: 'no_email' as const };
      return {
        status: await issueEmailCode(tx, sealing, {
          email,
          purpose: 'developer_live_key',
          mailType: 'developer_live_key_code',
          secret: input.secret,
          userId: input.userId,
          now,
        }),
      };
    }),
  );
}

/** Checks and spends a live key code on its own (the dashboard spends it with the key: spendLiveKeyCodeIn). */
export function spendDeveloperLiveKeyCode(
  db: Database,
  input: { userId: string; code: string; secret: string; now?: Date },
): Promise<EmailCodeCheck | 'no_email'> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx: Tx) => {
      const email = await verifiedEmail(tx, input.userId);
      if (!email) return 'no_email' as const;
      return checkEmailCode(tx, {
        email,
        purpose: 'developer_live_key',
        code: input.code,
        secret: input.secret,
        now,
      });
    }),
  );
}
