import type { Database, Tx } from '../client.js';
import { verifiedEmail } from './developer-key-codes.js';
import {
  checkEmailCode,
  issueEmailCode,
  type EmailCodeCheck,
  type IssuedEmailCode,
} from './email-sign-in.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';

// Closing an account can't be undone, so it is confirmed with a code sent to the account's own proven
// address (audit fix, 28 Dec 2026). It shares the email change code's purpose, as both go to the
// current address before the account is given up; `approves` keeps either from doing the other's work.
const CLOSING = {
  purpose: 'email_change' as const,
  approves: 'close_account',
};

/** Sends the code. `no_email`: the account has no proven address, and closes without one. */
export function requestAccountCloseCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; secret: string; now?: Date },
): Promise<IssuedEmailCode | { status: 'no_email' }> {
  return guarded(() =>
    db.transaction(async (tx: Tx) => {
      const email = await verifiedEmail(tx, input.userId);
      if (!email) return { status: 'no_email' as const };
      return issueEmailCode(tx, sealing, {
        ...CLOSING,
        email,
        mailType: 'account_close_code',
        secret: input.secret,
        userId: input.userId,
        now: input.now ?? new Date(),
      });
    }),
  );
}

/**
 * Checks the code and leaves it unspent: closing can still be refused (money on its way, a business
 * with no other owner), and the same code then works once that is settled. Closing ends the account,
 * so there is nothing left for it to be used on again.
 */
export function checkAccountCloseCode(
  db: Database,
  input: { userId: string; code: string | null; secret: string; now?: Date },
): Promise<EmailCodeCheck> {
  return guarded(() =>
    db.transaction(async (tx: Tx) => {
      const email = await verifiedEmail(tx, input.userId);
      if (!email) return 'ok' as const;
      if (!input.code) return 'invalid' as const;
      return checkEmailCode(tx, {
        ...CLOSING,
        email,
        code: input.code,
        secret: input.secret,
        keep: true,
        now: input.now ?? new Date(),
      });
    }),
  );
}
