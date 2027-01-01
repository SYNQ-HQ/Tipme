import type { AccountCode, LedgerLine } from '@tipme/domain';
import { isBalanced } from '@tipme/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../client.js';
import {
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
} from '../schema.js';
import { newId } from './ids.js';

const KIND: Record<AccountCode, 'asset' | 'liability' | 'revenue' | 'expense'> =
  {
    provider_clearing: 'asset',
    recipient_payable: 'liability',
    platform_fee_revenue: 'revenue',
    provider_fee_expense: 'expense',
    // Contra-expense: the provider fee recovered from the tip.
    provider_fee_recovered: 'revenue',
    promotions_expense: 'expense',
    // What TipMe owes a business (release 2), on the business's own account.
    business_payable: 'liability',
    // Paid Pro (ADR-0015; ADR-0006 addendum, needs finance sign-off).
    subscription_revenue: 'revenue',
    platform_clearing: 'asset',
    // You collect (ADR-0016; codes illustrative pending finance sign-off): money held on TipMe's
    // own partner account for recipients, debited when a You collect tip or gift payment arrives.
    held_for_recipients: 'asset',
    // Giving phase 2 (C2): what TipMe owes an organisation, on the organisation's own account.
    organisation_payable: 'liability',
    // Public API step 9: what TipMe owes an OAuth app for its fees (App earnings).
    app_payable: 'liability',
    // Tips from abroad (ADR-0018; codes illustrative pending finance sign-off, ADR-0006).
    currency_exchange: 'asset',
    awaiting_exchange: 'asset',
    // Money left on the account someone had before moving to You collect (ADR-0016's amendment).
    on_old_account: 'asset',
    exchange_difference: 'expense',
    dispute_fee_expense: 'expense',
    dispute_loss_expense: 'expense',
    refund_loss_expense: 'expense',
  };

async function accountId(
  tx: Tx,
  code: AccountCode,
  currency: string,
  profileId: string | null,
  businessId: string | null,
  organisationId: string | null,
  oauthAppId: string | null,
): Promise<string> {
  await tx
    .insert(ledgerAccounts)
    .values({
      id: newId(),
      code,
      kind: KIND[code],
      currency,
      profileId,
      businessId,
      organisationId,
      oauthAppId,
    })
    .onConflictDoNothing();
  const [row] = await tx
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(
      and(
        eq(ledgerAccounts.code, code),
        eq(ledgerAccounts.currency, currency),
        profileId === null
          ? isNull(ledgerAccounts.profileId)
          : eq(ledgerAccounts.profileId, profileId),
        // A business account has no profile either: the identity includes the business.
        businessId === null
          ? isNull(ledgerAccounts.businessId)
          : eq(ledgerAccounts.businessId, businessId),
        organisationId === null
          ? isNull(ledgerAccounts.organisationId)
          : eq(ledgerAccounts.organisationId, organisationId),
        oauthAppId === null
          ? isNull(ledgerAccounts.oauthAppId)
          : eq(ledgerAccounts.oauthAppId, oauthAppId),
      ),
    );
  if (!row) throw new Error('ledger account could not be created');
  return row.id;
}

/**
 * Posts one balanced transaction for one business operation. The unique operation key makes a
 * repeat a no-op that returns the original transaction (and inserts no entries).
 */
export async function postLedgerTransaction(
  tx: Tx,
  input: {
    operationType:
      | 'payment'
      | 'payout'
      | 'reward'
      | 'reversal'
      | 'pro_sale'
      | 'pro_refund'
      // You collect (ADR-0016, proposed): held money moved to or from a recipient's account, and a
      // dispute's fee from TipMe's own money.
      | 'collect_transfer'
      | 'dispute_fee'
      // Giving phase 2 (C2): a You collect gift, naming its gift.
      | 'gift_payment'
      // Tips from abroad (ADR-0018): a dollar tip's own money (USD) and what goes back of it, and a
      // batch of dollars exchanged (one transaction in each currency).
      | 'dollar_payment'
      | 'dollar_reversal'
      | 'currency_exchange'
      // You collect (ADR-0016's amendment): what someone who moved had on their old account, a tip
      // paid into it after, and what a refund or chargeback took from it.
      | 'collect_move';
    operationKey: string;
    currency: string;
    tipId?: string;
    payoutId?: string;
    /** Paid Pro: the purchase a `pro_sale` books. */
    proPurchaseId?: string;
    /** A reversal names the payment it takes back (the database checks it is this tip's). */
    reversesTransactionId?: string;
    /** Giving: the gift a `gift_payment` books (the database requires it there). */
    giftId?: string;
    lines: LedgerLine[];
    traceId: string | null;
  },
): Promise<{ transactionId: string; created: boolean }> {
  if (!isBalanced(input.lines))
    throw new Error('refusing to post an unbalanced transaction');
  const transactionId = newId();
  const inserted = await tx
    .insert(ledgerTransactions)
    .values({
      id: transactionId,
      operationType: input.operationType,
      operationKey: input.operationKey,
      currency: input.currency,
      tipId: input.tipId ?? null,
      payoutId: input.payoutId ?? null,
      proPurchaseId: input.proPurchaseId ?? null,
      reversesTransactionId: input.reversesTransactionId ?? null,
      giftId: input.giftId ?? null,
      traceId: input.traceId,
    })
    .onConflictDoNothing({ target: ledgerTransactions.operationKey })
    .returning({ id: ledgerTransactions.id });
  if (inserted.length === 0) {
    const [existing] = await tx
      .select({ id: ledgerTransactions.id })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.operationKey, input.operationKey));
    if (!existing) throw new Error('ledger transaction vanished');
    return { transactionId: existing.id, created: false };
  }
  for (const line of input.lines) {
    const profileId = line.profileId ?? null;
    const businessId = line.businessId ?? null;
    const organisationId = line.organisationId ?? null;
    const oauthAppId = line.oauthAppId ?? null;
    await tx.insert(ledgerEntries).values({
      id: newId(),
      transactionId,
      accountId: await accountId(
        tx,
        line.account,
        input.currency,
        profileId,
        businessId,
        organisationId,
        oauthAppId,
      ),
      profileId,
      businessId,
      organisationId,
      oauthAppId,
      side: line.side,
      amountMinor: line.amountMinor,
      currency: input.currency,
    });
  }
  return { transactionId, created: true };
}
