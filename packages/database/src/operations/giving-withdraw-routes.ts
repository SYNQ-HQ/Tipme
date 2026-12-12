import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { GIVING_WITHDRAWAL_ORDER } from '@tipme/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { paymentAccounts, payoutDestinations } from '../schema.js';
import type { PayoutReader, PayoutRoute } from './payouts.js';

/** One of an organisation's routes, and which account it is (null for the pretend provider's). */
export type OrganisationPayoutRoute = PayoutRoute & {
  paymentAccountId: string | null;
  kind: (typeof GIVING_WITHDRAWAL_ORDER)[number] | null;
};

/**
 * The organisation's payout routes at one provider, in GIVING_WITHDRAWAL_ORDER (receive-only
 * first, then merchant); one accountless route at the pretend provider. Each route has payouts.ts's
 * shape, with the destination read by `payment_account_id`. From TipMe's own records; the provider
 * is not asked here.
 */
export async function organisationPayoutRoutes(
  db: Database | Tx,
  i: { organisationId: string; provider: PayoutReader },
): Promise<OrganisationPayoutRoute[]> {
  const stored = recordedProviderName(i.provider.name);
  const destinationWhere = (paymentAccountId: string | null) =>
    and(
      eq(payoutDestinations.organisationId, i.organisationId),
      eq(payoutDestinations.provider, stored),
      paymentAccountId === null
        ? isNull(payoutDestinations.paymentAccountId)
        : eq(payoutDestinations.paymentAccountId, paymentAccountId),
      isNull(payoutDestinations.replacedAt),
    );
  const destinationOf = async (paymentAccountId: string | null) => {
    const [destination] = await db
      .select({
        id: payoutDestinations.id,
        bankCode: payoutDestinations.bankCode,
        bankName: payoutDestinations.bankName,
        last4: payoutDestinations.accountLast4,
        accountHash: payoutDestinations.accountHash,
        status: payoutDestinations.status,
      })
      .from(payoutDestinations)
      .where(destinationWhere(paymentAccountId));
    return destination ?? null;
  };

  if (i.provider.capabilities?.connectedAccounts === false)
    return [
      {
        accountless: true,
        accountReference: null,
        manualPayouts: false,
        accountChangedAt: null,
        destination: await destinationOf(null),
        paymentAccountId: null,
        kind: null,
      },
    ];

  const environment = bachsEnvironment(i.provider.name);
  if (!environment) return [];
  const accounts = await db
    .select({
      id: paymentAccounts.id,
      reference: paymentAccounts.providerAccountReference,
      manualPayoutsAt: paymentAccounts.manualPayoutsAt,
      updatedAt: paymentAccounts.updatedAt,
      receiveOnly: paymentAccounts.receiveOnly,
    })
    .from(paymentAccounts)
    .where(
      and(
        eq(paymentAccounts.organisationId, i.organisationId),
        eq(paymentAccounts.provider, stored),
        eq(paymentAccounts.environment, environment),
      ),
    );
  const kindOf = (receiveOnly: boolean) =>
    receiveOnly ? 'receive_only' : 'merchant';
  const routes: OrganisationPayoutRoute[] = [];
  for (const kind of GIVING_WITHDRAWAL_ORDER) {
    for (const account of accounts.filter(
      (a) => kindOf(a.receiveOnly) === kind,
    ))
      routes.push({
        accountless: false,
        accountReference: account.reference ?? null,
        manualPayouts: Boolean(account.manualPayoutsAt),
        accountChangedAt: account.updatedAt.toISOString(),
        destination: await destinationOf(account.id),
        paymentAccountId: account.id,
        kind,
      });
  }
  return routes;
}
