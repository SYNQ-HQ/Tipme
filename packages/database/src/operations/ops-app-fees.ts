/*
 * Ops reads for app fees (public API step 9, plan Task 9; boards F8 and F10): the cap in force and
 * its history, the apps that charge a fee or carry a custom rate with their App earnings, and one
 * app's ledger lines. Owners by handle; never an email. No number is shown for a cap that was never
 * set (`current: null`, "Not set").
 */
import type {
  AppFeeSetting,
  OpsAppEarnings,
  OpsAppFeeSandboxRecord,
  OpsAppFeeSandboxWaiting,
  OpsAppFeeWaiting,
  OpsAppFees,
  OpsAppRateWaiting,
} from '@tipme/contracts';
import { and, asc, desc, eq, isNotNull, ne, or, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  issues,
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
  oauthApps,
  profiles,
  users,
} from '../schema.js';
import {
  APP_FEE_CAP_CHANGE_ACTION,
  APP_FEE_SANDBOX_CONFIRM_ACTION,
  DEVELOPER_APP_RATE_CHANGE_ACTION,
  appFeeCapHistory,
  appFeeCapInForce,
  appFeeSandboxPassed,
  checkedAppFeeCapPayload,
  checkedAppFeeSandboxPayload,
  checkedAppRatePayload,
  feeSettingOf,
} from './app-fee-settings.js';
import { appEarnings } from './app-earnings.js';
import { appBalanceIn } from './balance.js';
import { maskEmail } from './email-address.js';
import { featureOn } from './feature-switches.js';

/** Pending requests for one app fee action, newest first, with who asked (masked) and why. */
async function waitingOf(
  db: Database | Tx,
  action:
    | typeof APP_FEE_CAP_CHANGE_ACTION
    | typeof DEVELOPER_APP_RATE_CHANGE_ACTION
    | typeof APP_FEE_SANDBOX_CONFIRM_ACTION,
  actorId: string | null,
) {
  const rows = await db
    .select({
      id: approvalRequests.id,
      requestedBy: approvalRequests.requestedBy,
      payload: approvalRequests.payload,
      reason: approvalRequests.reason,
      createdAt: approvalRequests.createdAt,
      email: users.email,
    })
    .from(approvalRequests)
    .leftJoin(users, eq(users.id, approvalRequests.requestedBy))
    .where(
      and(
        eq(approvalRequests.action, action),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt));
  return rows.map((row) => ({
    payload: row.payload as Record<string, unknown>,
    who: {
      requestId: row.id,
      reason: row.reason,
      requestedBy: row.email ? maskEmail(row.email) : '',
      requestedAt: row.createdAt.toISOString(),
      mine: actorId !== null && row.requestedBy === actorId,
    },
  }));
}

async function waitingCap(
  db: Database | Tx,
  actorId: string | null,
): Promise<OpsAppFeeWaiting | null> {
  for (const row of await waitingOf(db, APP_FEE_CAP_CHANGE_ACTION, actorId)) {
    try {
      const payload = checkedAppFeeCapPayload({
        capBps: row.payload.capBps,
        processingPayer: row.payload.processingPayer,
      });
      return { ...row.who, ...payload };
    } catch {
      continue;
    }
  }
  return null;
}

async function waitingSandbox(
  db: Database | Tx,
  actorId: string | null,
): Promise<OpsAppFeeSandboxWaiting | null> {
  for (const row of await waitingOf(
    db,
    APP_FEE_SANDBOX_CONFIRM_ACTION,
    actorId,
  )) {
    try {
      return {
        ...row.who,
        ...checkedAppFeeSandboxPayload({ note: row.payload.note }),
      };
    } catch {
      continue;
    }
  }
  return null;
}

/** Approved default 9: the latest sandbox record, with who recorded and approved it (masked). */
async function sandboxRecord(
  db: Database | Tx,
): Promise<OpsAppFeeSandboxRecord | null> {
  const row = await appFeeSandboxPassed(db);
  if (!row) return null;
  const emailOf = async (id: string | null) => {
    if (!id) return null;
    const [user] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, id));
    return user?.email ? maskEmail(user.email) : '';
  };
  return {
    confirmedBy: (await emailOf(row.confirmedBy)) ?? '',
    approvedBy: await emailOf(row.approvedBy),
    confirmedAt: row.createdAt.toISOString(),
    note: row.note,
  };
}

async function waitingRates(
  db: Database | Tx,
  actorId: string | null,
): Promise<OpsAppRateWaiting[]> {
  const out: OpsAppRateWaiting[] = [];
  for (const row of await waitingOf(
    db,
    DEVELOPER_APP_RATE_CHANGE_ACTION,
    actorId,
  )) {
    try {
      const payload = checkedAppRatePayload({
        appId: row.payload.appId,
        bps: row.payload.bps,
        agreement: row.payload.agreement,
      });
      out.push({ ...row.who, ...payload });
    } catch {
      continue;
    }
  }
  return out;
}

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
  /** Who is reading: their own requests come back `mine` (Cancel request, not approve). */
  actorId: string | null = null,
  now: Date = new Date(),
): Promise<OpsAppFees> {
  const [cap, history, waiting, rates, switchOn, sandbox, sandboxWaiting] =
    await Promise.all([
      appFeeCapInForce(db, now),
      appFeeCapHistory(db, 20),
      waitingCap(db, actorId),
      waitingRates(db, actorId),
      featureOn(db, 'developer_app_fees'),
      sandboxRecord(db),
      waitingSandbox(db, actorId),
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
      agreement: oauthApps.customFeeAgreement,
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
      agreement: row.agreement,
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
    waitingRequestId: waiting?.requestId ?? null,
    waiting,
    rates,
    switchOn,
    sandbox,
    sandboxWaiting,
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
  const view = await appEarnings(db, {
    clientId: app.clientId,
    ownerUserId: app.ownerUserId,
  });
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
    const ledger: NonNullable<OpsAppEarnings['lines']> = rows.map((row) => ({
      at: row.at.toISOString(),
      kind: kindOf(String(row.operationType), row.operationKey, row.side),
      tip: row.tipId,
      payout: row.payoutId,
      amountMinor: row.amountMinor.toString(),
      direction: row.side === 'credit' ? 'credit' : 'debit',
    }));
    // F10 (round 4): a refund posts nothing to app_payable (the fee is kept), so its line is read
    // from the refund itself, for ₦0, as the board draws "Refund of … by staff: app fee kept".
    const refunds = await db.execute<{ tip_id: string; at: string | Date }>(sql`
      SELECT t.id AS tip_id, min(COALESCE(r.sent_at, r.created_at)) AS at
        FROM tip_refunds r
        JOIN tips t ON t.id = r.tip_id
        JOIN payment_intents i ON i.id = t.intent_id
        JOIN tip_quotes q ON q.id = i.quote_id
       WHERE q.app_id = ${appId} AND q.app_fee_minor > 0 AND r.status <> 'FAILED'
       GROUP BY t.id
       ORDER BY at DESC
       LIMIT 200`);
    const kept: NonNullable<OpsAppEarnings['lines']> = refunds.rows.map(
      (row) => ({
        at: new Date(row.at).toISOString(),
        kind: 'refund_kept',
        tip: row.tip_id,
        payout: null,
        amountMinor: '0',
        direction: 'credit',
      }),
    );
    lines = [...ledger, ...kept]
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, 200);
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
    totals: {
      readyMinor: view?.readyMinor ?? '0',
      waitingMinor: view?.waitingMinor ?? '0',
      heldMinor: view?.heldMinor ?? '0',
    },
    issueId: issue?.id ?? null,
    lines,
  };
}
