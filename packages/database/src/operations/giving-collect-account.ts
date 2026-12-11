import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectBankNameReviews,
  paymentAccounts,
  payoutDestinations,
} from '../schema.js';

/**
 * Whether an organisation is ready to be paid through TipMe's own account (§5.2: You collect), on
 * the provider its collection uses. Its verification is `givingReadiness`'s; this is the rest:
 * - on a partner with connected accounts, its receive-only account is `ACTIVE` and set to pay out
 *   by hand (so only TipMe's withdrawals spend it);
 * - it has a current bank on that account (on the pretend provider, which has no accounts, the
 *   current bank at the provider) that the partner calls usable and whose name TipMe has checked
 *   (`matched`, or `approved` by staff). A destination stays `usable` while its name is under
 *   review, so the name check is read apart from the status;
 * - no bank-name review of the organisation's is open.
 *
 * The receive-only account is read in one environment: the one given, else the one a Bachs name
 * carries ('bachs-live'), else the only one the organisation has an account in. Accounts in both
 * environments with none named can't be decided, so it is not ready (never whichever comes first).
 */
export async function collectAccountReady(
  db: Database | Tx,
  input: {
    organisationId: string;
    provider: string;
    environment?: 'sandbox' | 'live' | undefined;
  },
): Promise<boolean> {
  const provider = recordedProviderName(input.provider);
  const environment = input.environment ?? bachsEnvironment(input.provider);
  let accountId: string | null = null;
  if (provider !== 'mock') {
    const accounts = await db
      .select({
        id: paymentAccounts.id,
        status: paymentAccounts.status,
        manualPayoutsAt: paymentAccounts.manualPayoutsAt,
      })
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.organisationId, input.organisationId),
          eq(paymentAccounts.provider, provider),
          eq(paymentAccounts.receiveOnly, true),
          environment
            ? eq(paymentAccounts.environment, environment)
            : undefined,
        ),
      )
      .limit(2);
    const [account, other] = accounts;
    if (
      !account ||
      other ||
      account.status !== 'ACTIVE' ||
      !account.manualPayoutsAt
    )
      return false;
    accountId = account.id;
  }
  const [bank] = await db
    .select({ id: payoutDestinations.id })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.organisationId, input.organisationId),
        eq(payoutDestinations.provider, provider),
        accountId === null
          ? undefined
          : eq(payoutDestinations.paymentAccountId, accountId),
        isNull(payoutDestinations.replacedAt),
        eq(payoutDestinations.status, 'usable'),
        inArray(payoutDestinations.nameCheck, ['matched', 'approved']),
      ),
    )
    .limit(1);
  if (!bank) return false;
  const [open] = await db
    .select({ id: collectBankNameReviews.id })
    .from(collectBankNameReviews)
    .where(
      and(
        eq(collectBankNameReviews.organisationId, input.organisationId),
        eq(collectBankNameReviews.status, 'open'),
      ),
    )
    .limit(1);
  return !open;
}
