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

// Public API step 6a (spec "Keys": "Making a live key needs a code emailed to the account"; owner,
// 18 Dec 2026): making or rolling a live key is confirmed with a code sent to the account's own
// verified address. The code is for this one purpose (`developer_live_key`): a sign-in, bank or
// withdrawal code never makes a key, nor the reverse.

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

/** Sends a live key code to the account's own verified address; the caller never names one. */
export function requestDeveloperLiveKeyCode(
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

/** Checks and spends a live key code, committing first: one code buys one attempt. */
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
