import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  shownCount,
  type AccountantView,
  type BusinessAccountant,
  type BusinessReport,
} from '@tipme/contracts';
import { and, eq, gt, lte, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businessAccountants,
  businessAccountantVisits,
  businesses,
} from '../schema.js';
import { managerOf } from './business-access.js';
import {
  ACCOUNTANT_LINK_ID,
  accountantOf,
} from './business-accountant-mail.js';
import {
  lastFinishedMonth,
  reportExtras,
  reportFor,
  type ReportQuotes,
} from './business-reports.js';
import { maskEmail, normaliseEmail } from './email-address.js';
import {
  checkEmailCode,
  issueEmailCode,
  type EmailCodeCheck,
  type IssuedEmailCode,
} from './email-sign-in.js';
import { guarded, OperationError } from './errors.js';
import type { MailSealing } from './mail-queue.js';

// A business's accountant (board batch 49, owner 1 Jan 2027; ADR-0028): someone outside the business,
// with no TipMe account, who may open its monthly reports and nothing else. A link alone shows the
// business's name and part of their email. A code sent to that email opens the reports for 12 hours.

const PURPOSE = 'business_accountant' as const;
export const ACCOUNTANT_VISIT_MS = 12 * 60 * 60_000;

const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/**
 * Adds the accountant, or puts another in their place: the old link stops in the same moment. The same
 * email again changes nothing, so it can't start emails they stopped.
 */
export function setBusinessAccountant(
  db: Database,
  input: { userId: string; businessId: string; email: string; now: Date },
): Promise<BusinessAccountant> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await managerOf(tx, input.userId, input.businessId, { owner: true });
      const [business] = await tx
        .select({ plan: businesses.plan })
        .from(businesses)
        .where(eq(businesses.id, input.businessId))
        .for('update');
      if (business?.plan !== 'pro')
        throw new OperationError('BUSINESS_PRO_REQUIRED');
      const email = normaliseEmail(input.email);
      if (!email) throw new OperationError('INVALID_INPUT');
      const there = await accountantOf(tx, input.businessId);
      if (there?.email === email) return there;
      const values = {
        linkId: randomUUID(),
        email,
        addedBy: input.userId,
        createdAt: input.now,
        stoppedAt: null,
      };
      await tx
        .insert(businessAccountants)
        .values({ businessId: input.businessId, ...values })
        .onConflictDoUpdate({
          target: businessAccountants.businessId,
          set: values,
        });
      return { email, stopped: false };
    }),
  );
}

/** Their link stops at once. Works whatever the plan. */
export function removeBusinessAccountant(
  db: Database,
  input: { userId: string; businessId: string },
): Promise<void> {
  return guarded(async () => {
    await managerOf(db, input.userId, input.businessId, { owner: true });
    await db
      .delete(businessAccountants)
      .where(eq(businessAccountants.businessId, input.businessId));
  });
}

/** Whose link it is, while it works: a checked business on Business Pro. Null for anything else. */
async function linkOf(db: Database | Tx, linkId: string) {
  if (!ACCOUNTANT_LINK_ID.test(linkId)) return null;
  const [row] = await db
    .select({
      businessId: businesses.id,
      name: businesses.name,
      email: businessAccountants.email,
    })
    .from(businessAccountants)
    .innerJoin(businesses, eq(businesses.id, businessAccountants.businessId))
    .where(
      and(
        eq(businessAccountants.linkId, linkId),
        eq(businesses.plan, 'pro'),
        eq(businesses.status, 'verified'),
      ),
    );
  return row ?? null;
}

/** Whether this browser proved that email, and not too long ago. */
async function proved(
  db: Database | Tx,
  email: string,
  token: string | null,
  now: Date,
): Promise<boolean> {
  if (!token) return false;
  const [visit] = await db
    .select({ email: businessAccountantVisits.email })
    .from(businessAccountantVisits)
    .where(
      and(
        eq(businessAccountantVisits.tokenHash, hashOf(token)),
        eq(businessAccountantVisits.email, email),
        gt(businessAccountantVisits.expiresAt, now),
      ),
    );
  return visit !== undefined;
}

/** Each finished month with tips, newest first: what the list shows, and all a file may be asked for. */
async function monthsOf(
  db: Database,
  businessId: string,
  now: Date,
): Promise<{ month: string; n: number }[]> {
  const counted = await db.execute<{ month: string; n: number }>(sql`
    SELECT to_char(t.completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS month,
           count(*)::int AS n
      FROM tips t JOIN business_locations l ON l.id = t.business_location_id
      JOIN profiles p ON p.id = t.profile_id
     WHERE l.business_id = ${businessId} AND t.status = 'SUCCEEDED'
       AND p.rehearsal_run_id IS NULL
     GROUP BY 1 ORDER BY 1 DESC`);
  const last = lastFinishedMonth(now);
  return counted.rows.filter(({ month }) => month <= last);
}

/** What the link's page shows: `months` is null until its email is proved. Null: it has stopped working. */
export function accountantView(
  db: Database,
  input: { linkId: string; token: string | null; now: Date },
): Promise<AccountantView | null> {
  return guarded(async () => {
    const link = await linkOf(db, input.linkId);
    if (!link) return null;
    return {
      business: link.name,
      email: maskEmail(link.email),
      months: (await proved(db, link.email, input.token, input.now))
        ? (await monthsOf(db, link.businessId, input.now)).map(
            ({ month, n }) => ({ month, tips: shownCount(n) }),
          )
        : null,
    };
  });
}

/** Sends the code to the link's own email. Null: the link has stopped working. */
export function sendAccountantCode(
  db: Database,
  sealing: MailSealing,
  input: { linkId: string; secret: string; now: Date },
): Promise<IssuedEmailCode | null> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const link = await linkOf(tx, input.linkId);
      if (!link) return null;
      return issueEmailCode(tx, sealing, {
        email: link.email,
        purpose: PURPOSE,
        mailType: 'business_accountant_code',
        secret: input.secret,
        now: input.now,
      });
    }),
  );
}

export type OpenedAccountantLink =
  | { status: 'open'; token: string; expiresAt: Date }
  | { status: 'invalid' | 'expired' }
  | Exclude<EmailCodeCheck, string>;

/** Takes the code. `token` is for the browser alone: only its hash is kept. Null: the link has stopped. */
export function openAccountantLink(
  db: Database,
  input: { linkId: string; code: string; secret: string; now: Date },
): Promise<OpenedAccountantLink | null> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const link = await linkOf(tx, input.linkId);
      if (!link) return null;
      const checked = await checkEmailCode(tx, {
        email: link.email,
        purpose: PURPOSE,
        code: input.code,
        secret: input.secret,
        now: input.now,
      });
      if (checked !== 'ok')
        return typeof checked === 'string' ? { status: checked } : checked;
      await tx
        .delete(businessAccountantVisits)
        .where(lte(businessAccountantVisits.expiresAt, input.now));
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(input.now.getTime() + ACCOUNTANT_VISIT_MS);
      await tx.insert(businessAccountantVisits).values({
        tokenHash: hashOf(token),
        email: link.email,
        expiresAt,
      });
      return { status: 'open', token, expiresAt };
    }),
  );
}

/** One month as a file. Null: not proved, not a month on the list, or the link has stopped working. */
export function accountantFile(
  db: Database,
  input: { linkId: string; token: string | null; month: string; now: Date },
): Promise<{
  report: BusinessReport;
  extras: { businessName: string; quotes: ReportQuotes };
} | null> {
  return guarded(async () => {
    const link = await linkOf(db, input.linkId);
    if (!link || !(await proved(db, link.email, input.token, input.now)))
      return null;
    const months = await monthsOf(db, link.businessId, input.now);
    if (!months.some(({ month }) => month === input.month)) return null;
    const { report } = await reportFor(
      db,
      { businessId: link.businessId, locationId: null },
      { period: 'month', month: input.month },
      input.now,
    );
    return (
      report && {
        report,
        extras: await reportExtras(db, link.businessId, report),
      }
    );
  });
}
