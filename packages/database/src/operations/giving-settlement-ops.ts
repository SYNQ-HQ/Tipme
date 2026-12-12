import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingOrganisations, payoutDestinations } from '../schema.js';
import { guarded } from './errors.js';

// Giving slice 3a (Task 4): what staff read about one organisation's money. Plain reads; the
// organisation's own bank-saving flow (Task 6) writes the bank row these read.

/** Σ `organisation_payable` for an organisation (credits less debits): what TipMe owes it. */
export function organisationOwed(
  db: Database | Tx,
  organisationId: string,
): Promise<bigint> {
  return guarded(async () => {
    const result = await db.execute<{ owed: string }>(sql`
      SELECT coalesce(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS owed
        FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
       WHERE a.code = 'organisation_payable' AND a.organisation_id = ${organisationId}`);
    return BigInt(result.rows[0]?.owed ?? '0');
  });
}

/** The organisation's plan and its own fee (basis points), or null when it does not exist. */
export function organisationFeeFacts(
  db: Database | Tx,
  organisationId: string,
): Promise<{ plan: string; customFeeBps: number | null } | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        plan: givingOrganisations.plan,
        customFeeBps: givingOrganisations.customFeeBps,
      })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    return row ?? null;
  });
}

/** The organisation's current bank (not replaced), as staff see it: name, last four, name check. */
export function organisationBankNow(
  db: Database | Tx,
  organisationId: string,
): Promise<{
  bankName: string;
  last4: string;
  nameCheck: string | null;
} | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        bankName: payoutDestinations.bankName,
        last4: payoutDestinations.accountLast4,
        nameCheck: payoutDestinations.nameCheck,
      })
      .from(payoutDestinations)
      .where(
        and(
          eq(payoutDestinations.organisationId, organisationId),
          isNull(payoutDestinations.replacedAt),
        ),
      )
      .orderBy(desc(payoutDestinations.createdAt))
      .limit(1);
    return row ?? null;
  });
}
