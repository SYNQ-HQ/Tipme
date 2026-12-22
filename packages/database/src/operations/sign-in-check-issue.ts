import type { SignInCheckProblem } from '@tipme/contracts';
import { and, eq, like, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { newId } from './ids.js';
import { issues } from '../schema.js';
import { guarded } from './errors.js';
import { markResolved, openIssue } from './issues.js';

const KEY = 'sign_in_check.';

/**
 * The staff issue for a bot check that is on but protecting nothing (review of #568): one open at a
 * time, however many requests or copies of the API report it, and closed here once checks work (or the
 * switch is off). A later fault opens a new one. It holds the cause only: no key, token or address.
 */
export function setSignInCheckIssue(
  db: Database,
  input: { problem: SignInCheckProblem | null; now: Date },
): Promise<'opened' | 'closed' | 'unchanged'> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended('sign_in_check_issue', 0))`,
      );
      const [open] = await tx
        .select({ id: issues.id })
        .from(issues)
        .where(
          and(eq(issues.status, 'open'), like(issues.dedupeKey, `${KEY}%`)),
        );
      if (input.problem === null) {
        if (!open) return 'unchanged';
        await markResolved(tx, {
          issueId: open.id,
          resolvedBy: 'system',
          staffUserId: null,
          reason: 'The bot check on sign-in codes works again, or is off.',
          now: input.now,
        });
        return 'closed';
      }
      if (open) return 'unchanged';
      await openIssue(tx, {
        dedupeKey: `${KEY}${newId()}`,
        kind: 'sign_in_code_spike',
        subject: { signInCheck: input.problem },
        now: input.now,
      });
      return 'opened';
    }),
  );
}
