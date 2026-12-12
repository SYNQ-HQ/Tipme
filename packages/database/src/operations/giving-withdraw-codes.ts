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

// Giving slice 3b (spec §8): an organisation's withdrawal is confirmed with a code sent to the
// asking person's own verified address, as a bank change is. A code is for this one purpose
// (`giving_withdrawal`): a bank or sign-in code never confirms a withdrawal, nor the reverse.

/** The verified address a withdrawal code goes to; the caller never names one. */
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

/** Sends a withdrawal code to the asking person's own verified address. */
export function requestGivingWithdrawalCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; secret: string; now?: Date },
): Promise<{ status: 'sent' | 'rate_limited' | 'locked' | 'no_email' }> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx: Tx) => {
      const email = await verifiedEmail(tx, input.userId);
      if (!email) return { status: 'no_email' as const };
      return {
        status: await issueEmailCode(tx, sealing, {
          email,
          purpose: 'giving_withdrawal',
          mailType: 'giving_withdrawal_code',
          secret: input.secret,
          userId: input.userId,
          now,
        }),
      };
    }),
  );
}

/**
 * Checks and spends a withdrawal code, committing before the request is written, so one code buys
 * one attempt: a refusal after this asks for a new code.
 */
export function spendGivingWithdrawalCode(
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
        purpose: 'giving_withdrawal',
        code: input.code,
        secret: input.secret,
        now,
      });
    }),
  );
}
