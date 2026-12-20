/*
 * Ops reads for app fees (public API step 9, plan Task 9; boards F8 and F10): the cap in force and
 * its history, the apps that charge a fee or carry a custom rate with their App earnings, and one
 * app's ledger lines. Owners by handle; never an email. No number is shown for a cap that was never
 * set (`current: null`, "Not set").
 */
import type {
  AppFeeSetting,
  OpsAppEarnings,
  OpsAppFees,
} from '@tipme/contracts';
import { and, asc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  issues,
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
  oauthApps,
  profiles,
} from '../schema.js';
import {
  APP_FEE_CAP_CHANGE_ACTION,
  appFeeCapHistory,
  appFeeCapInForce,
  feeSettingOf,
  waitingAppFeeRequest,
} from './app-fee-settings.js';
import { appBalanceIn } from './balance.js';
import { featureOn } from './feature-switches.js';

async function ownerHandleOf(
  db: Database | Tx,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ handle: profiles.handle })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .orderBy(asc(profiles.createdAt))
    .limit(1);
  return row?.handle ?? null;
}

/** F8: the cap (null: Not set), its last changes, a waiting request, and the apps with fees. */
export async function opsAppFees(
  db: Database,
  now: Date = new Date(),
): Promise<OpsAppFees> {
  const [cap, history, waitingRequestId, switchOn] = await Promise.all([
    appFeeCapInForce(db, now),
    appFeeCapHistory(db, 20),
    waitingAppFeeRequest(db, APP_FEE_CAP_CHANGE_ACTION),
    featureOn(db, 'developer_app_fees'),
  ]);
  const earning = db
    .selectDistinct({ appId: ledgerAccounts.oauthAppId })
    .from(ledgerAccounts)
    .where(isNotNull(ledgerAccounts.oauthAppId));
  const rows = await db
    .select({
      appId: oauthApps.id,
      clientId: oauthApps.clientId,
      name: oauthApps.name,
      ownerUserId: oauthApps.ownerUserId,
      kind: oauthApps.feeKind,
      bps: oauthApps.feeBps,
      amountMinor: oauthApps.feeAmountMinor,
      customFeeBps: oauthApps.customFeeBps,
    })
    .from(oauthApps)
    .where(
      or(
        ne(oauthApps.feeKind, 'none'),
        isNotNull(oauthApps.customFeeBps),
        sql`${oauthApps.id} IN (${earning})`,
      ),
    )
    .orderBy(asc(oauthApps.name));
  const apps: OpsAppFees['apps'] = [];
  for (const row of rows) {
    const { balanceMinor } = await appBalanceIn(db, row.appId);
    apps.push({
      appId: row.appId,
      clientId: row.clientId,
      name: row.name,
      ownerHandle: await ownerHandleOf(db, row.ownerUserId),
      fee: feeSettingOf(row) as AppFeeSetting,
      customFeeBps: row.customFeeBps,
      balanceMinor: balanceMinor.toString(),
      belowZero: balanceMinor < 0n,
    });
  }
  return {
    current: cap
      ? {
          capBps: cap.capBps,
          processingPayer: cap.processingPayer,
          effectiveFrom: cap.row.effectiveFrom.toISOString(),
        }
      : null,
    history: history.map((row) => ({
      id: row.id,
      capBps: row.capBps,
      processingPayer: row.processingPayer,
      effectiveFrom: row.effectiveFrom.toISOString(),
      setBy: row.setBy,
      approvedBy: row.approvedBy,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    })),
    waitingRequestId,
    switchOn,
    apps,
  };
}

type LineKind = NonNullable<OpsAppEarnings['lines']>[number]['kind'];

/** What a ledger line on an app's `app_payable` was, from its transaction. */
function kindOf(
  operationType: string,
  operationKey: string,
  side: string,
): LineKind {
  if (operationType === 'payment') return 'fee';
  if (operationType === 'reversal')
    return operationKey.startsWith('dispute_loss.') ? 'dispute' : 'chargeback';
  if (operationType === 'payout')
    return side === 'credit' ? 'withdrawal_returned' : 'withdrawal';
  return side === 'credit' ? 'withdrawal_returned' : 'withdrawal';
}

/**
 * F10: one app's App earnings and, with `lines` (staff with `collect.view`), every line on its
 * `app_payable`, newest first. Null for an unknown app.
 */
export async function opsAppEarnings(
  db: Database,
  appId: string,
  options: { lines: boolean },
): Promise<OpsAppEarnings | null> {
  const [app] = await db
    .select({
      appId: oauthApps.id,
      clientId: oauthApps.clientId,
      name: oauthApps.name,
      ownerUserId: oauthApps.ownerUserId,
    })
    .from(oauthApps)
    .where(eq(oauthApps.id, appId));
  if (!app) return null;
  const { balanceMinor } = await appBalanceIn(db, appId);
  const [issue] = await db
    .select({ id: issues.id })
    .from(issues)
    .where(
      and(
        eq(issues.kind, 'balance_below_zero'),
        eq(issues.status, 'open'),
        sql`${issues.subject}->>'oauthAppId' = ${appId}`,
      ),
    )
    .limit(1);
  let lines: OpsAppEarnings['lines'] = null;
  if (options.lines) {
    const rows = await db
      .select({
        at: ledgerEntries.createdAt,
        operationType: ledgerTransactions.operationType,
        operationKey: ledgerTransactions.operationKey,
        tipId: ledgerTransactions.tipId,
        payoutId: ledgerTransactions.payoutId,
        side: ledgerEntries.side,
        amountMinor: ledgerEntries.amountMinor,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, ledgerEntries.accountId))
      .innerJoin(
        ledgerTransactions,
        eq(ledgerTransactions.id, ledgerEntries.transactionId),
      )
      .where(
        and(
          eq(ledgerAccounts.code, 'app_payable'),
          eq(ledgerAccounts.oauthAppId, appId),
        ),
      )
      .orderBy(
        sql`${ledgerEntries.createdAt} DESC`,
        sql`${ledgerEntries.id} DESC`,
      )
      .limit(200);
    lines = rows.map((row) => ({
      at: row.at.toISOString(),
      kind: kindOf(String(row.operationType), row.operationKey, row.side),
      tip: row.tipId,
      payout: row.payoutId,
      amountMinor: row.amountMinor.toString(),
      direction: row.side === 'credit' ? 'credit' : 'debit',
    }));
  }
  return {
    app: {
      appId: app.appId,
      clientId: app.clientId,
      name: app.name,
      ownerHandle: await ownerHandleOf(db, app.ownerUserId),
    },
    balanceMinor: balanceMinor.toString(),
    belowZero: balanceMinor < 0n,
    issueId: issue?.id ?? null,
    lines,
  };
}
