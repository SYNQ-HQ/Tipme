import type {
  AppEarningsView,
  AppFeeLine,
  AppFeeLinePage,
  AppFeeLineState,
} from '@tipme/contracts';
import { FEE_POLICY_V1 } from '@tipme/domain';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { oauthApps } from '../schema.js';
import { appFeesOpen } from './app-fee-settings.js';
import { appBalanceIn } from './balance.js';
import { OperationError } from './errors.js';

/**
 * App earnings (public API step 9, F2 and F4): an app's own fees on top of tips, apart from the
 * owner's tips. The balance is the ledger's `app_payable` for the app; each fee's state follows the
 * tip it came with (plan decision 5): Waiting until the tip's collect share is released, Held while
 * the tip has an unsettled dispute, else Ready; a refund keeps the fee, a lost dispute takes the
 * app's part back. Only the app's owner reads it (another account: NOT_FOUND).
 */

/** The ₦50 withdrawal fee people pay on every withdrawal (owner, 25 Nov 2026), as tips. */
const WITHDRAWAL_FEE_MINOR = 5_000n;
const PAGE = 50;

type Row = {
  tip_id: string;
  public_id: string;
  handle: string | null;
  tip_minor: string;
  fee_minor: string;
  processing_minor: string;
  payer: string | null;
  at: Date;
  refunded_at: Date | null;
  lost_at: Date | null;
  taken_minor: string;
  open_dispute: boolean;
  waiting: boolean;
};

/** The app, if this person owns it and it isn't deleted. */
async function ownedApp(
  db: Database,
  input: { clientId: string; ownerUserId: string },
): Promise<{ id: string; ownerUserId: string } | null> {
  const [app] = await db
    .select({ id: oauthApps.id, ownerUserId: oauthApps.ownerUserId })
    .from(oauthApps)
    .where(
      and(
        eq(oauthApps.clientId, input.clientId),
        eq(oauthApps.ownerUserId, input.ownerUserId),
        isNull(oauthApps.deletedAt),
      ),
    );
  return app ?? null;
}

async function feeRows(
  db: Database,
  appId: string,
  now: Date,
  options: { limit: number; before?: { at: Date; tipId: string } },
): Promise<Row[]> {
  const before = options.before
    ? sql`AND (t.completed_at, t.id) < (${options.before.at.toISOString()}::timestamptz, ${options.before.tipId}::uuid)`
    : sql``;
  const result = await db.execute(sql`
    SELECT t.id AS tip_id, COALESCE(ac.tip_public_id, '') AS public_id, p.handle,
           q.tip_minor::text, q.app_fee_minor::text AS fee_minor,
           q.app_fee_processing_minor::text AS processing_minor,
           q.app_fee_processing_payer AS payer,
           t.completed_at AS at,
           (SELECT min(COALESCE(r.sent_at, t.completed_at)) FROM tip_refunds r
             WHERE r.tip_id = t.id AND r.status <> 'FAILED') AS refunded_at,
           (SELECT min(d.settled_at) FROM disputes d
             WHERE d.tip_id = t.id AND d.status = 'lost') AS lost_at,
           (SELECT COALESCE(SUM(e.amount_minor), 0)::text
              FROM ledger_entries e
              JOIN ledger_accounts a ON a.id = e.account_id
              JOIN ledger_transactions x ON x.id = e.transaction_id
             WHERE a.code = 'app_payable' AND a.oauth_app_id = ${appId}
               AND x.tip_id = t.id AND x.operation_type = 'reversal'
               AND e.side = 'debit') AS taken_minor,
           EXISTS (SELECT 1 FROM disputes d
                    WHERE d.tip_id = t.id AND d.status IN ('open', 'responded')) AS open_dispute,
           EXISTS (SELECT 1 FROM collect_transfers c
                    WHERE c.tip_id = t.id AND c.kind = 'share'
                      AND (c.status = 'review'
                           OR (c.status = 'waiting'
                               AND (c.release_after IS NULL
                                    OR c.release_after > ${now.toISOString()}::timestamptz)))) AS waiting
      FROM tips t
      JOIN payment_intents i ON i.id = t.intent_id
      JOIN tip_quotes q ON q.id = i.quote_id
      LEFT JOIN profiles p ON p.id = t.profile_id
      LEFT JOIN api_checkouts ac ON ac.quote_id = q.id
     WHERE q.app_id = ${appId} AND q.app_fee_minor > 0 AND t.status = 'SUCCEEDED'
       AND t.completed_at IS NOT NULL
       ${before}
     ORDER BY t.completed_at DESC, t.id DESC
     LIMIT ${options.limit}`);
  return result.rows as unknown as Row[];
}

function lineOf(row: Row): AppFeeLine {
  const fee = BigInt(row.fee_minor);
  const processing = row.payer === 'app' ? BigInt(row.processing_minor) : 0n;
  const taken = BigInt(row.taken_minor);
  const state: AppFeeLineState =
    row.lost_at !== null || taken > 0n
      ? 'charged_back'
      : row.open_dispute
        ? 'held'
        : row.refunded_at !== null
          ? 'refunded'
          : row.waiting
            ? 'waiting'
            : 'ready';
  const changed =
    state === 'charged_back'
      ? row.lost_at
      : state === 'refunded'
        ? row.refunded_at
        : null;
  return {
    tip: row.public_id,
    handle: row.handle ?? '',
    tipMinor: row.tip_minor,
    feeMinor: fee.toString(),
    processingMinor: processing.toString(),
    netMinor: (state === 'charged_back' ? -taken : fee - processing).toString(),
    state,
    at: new Date(row.at).toISOString(),
    changedAt: changed ? new Date(changed).toISOString() : null,
  };
}

/** What a still-counting fee adds to the balance (its credit); 0 once taken back. */
const creditOf = (line: AppFeeLine): bigint =>
  line.state === 'charged_back' ? 0n : BigInt(line.netMinor);

/** The owner's current bank and whether it is checked (You collect name check), for F2 and F3. */
async function ownerPayout(
  db: Database,
  ownerUserId: string,
): Promise<AppEarningsView['payout']> {
  const result = await db.execute(sql`
    SELECT d.bank_name, d.account_last4, d.status, d.name_check, p.display_name
      FROM profiles p
      JOIN payout_destinations d ON d.profile_id = p.id AND d.replaced_at IS NULL
     WHERE p.user_id = ${ownerUserId}
     ORDER BY p.created_at, d.created_at DESC
     LIMIT 1`);
  const row = result.rows[0] as
    | {
        bank_name: string;
        account_last4: string;
        status: string;
        name_check: string | null;
        display_name: string | null;
      }
    | undefined;
  if (!row) return { ready: false, bank: null };
  return {
    ready:
      row.status === 'usable' &&
      (row.name_check === 'matched' || row.name_check === 'approved'),
    bank: {
      name: row.bank_name,
      last4: row.account_last4,
      accountName: row.display_name ?? '',
    },
  };
}

/** F2: App earnings for one of the person's apps; null when it isn't theirs. */
export async function appEarnings(
  db: Database,
  input: { clientId: string; ownerUserId: string; now?: Date },
): Promise<AppEarningsView | null> {
  const now = input.now ?? new Date();
  const app = await ownedApp(db, input);
  if (!app) return null;
  const [open, { balanceMinor }, rows, payout] = await Promise.all([
    appFeesOpen(db, now),
    appBalanceIn(db, app.id),
    // Every fee still Waiting or Held is recent: the newest 500 cover them by far.
    feeRows(db, app.id, now, { limit: 500 }),
    ownerPayout(db, app.ownerUserId),
  ]);
  const lines = rows.map(lineOf);
  const sum = (state: AppFeeLineState) =>
    lines
      .filter((line) => line.state === state)
      .reduce((total, line) => total + creditOf(line), 0n);
  const waiting = sum('waiting');
  const held = sum('held');
  const belowZero = balanceMinor < 0n;
  const ready = belowZero
    ? balanceMinor
    : balanceMinor - waiting - held > 0n
      ? balanceMinor - waiting - held
      : 0n;
  const cause = belowZero
    ? lines.find((line) => line.state === 'charged_back')
    : undefined;
  const heldLine = lines.find((line) => line.state === 'held');
  return {
    open,
    readyMinor: ready.toString(),
    waitingMinor: waiting.toString(),
    heldMinor: held.toString(),
    balanceMinor: balanceMinor.toString(),
    belowZero,
    currency: 'NGN',
    minimumMinor: FEE_POLICY_V1.minTipMinor.toString(),
    withdrawalFeeMinor: WITHDRAWAL_FEE_MINOR.toString(),
    payout,
    latest: lines.slice(0, 3),
    belowZeroCause: cause
      ? {
          tipAmountMinor: cause.tipMinor,
          handle: cause.handle,
          feeMinor: cause.feeMinor,
          at: cause.changedAt ?? cause.at,
        }
      : null,
    held: heldLine
      ? { feeMinor: heldLine.feeMinor, handle: heldLine.handle }
      : null,
  };
}

const cursorOf = (row: Row): string =>
  Buffer.from(`${new Date(row.at).toISOString()}|${row.tip_id}`).toString(
    'base64url',
  );

function parseCursor(cursor: string): { at: Date; tipId: string } {
  const [at, tipId] = Buffer.from(cursor, 'base64url')
    .toString('utf8')
    .split('|');
  const date = new Date(at ?? '');
  if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(tipId ?? ''))
    throw new OperationError('INVALID_INPUT');
  return { at: date, tipId: tipId! };
}

/** F4: every fee, tip by tip, newest first, a page at a time; null when the app isn't theirs. */
export async function appFeeLines(
  db: Database,
  input: {
    clientId: string;
    ownerUserId: string;
    cursor?: string | null;
    limit?: number;
    now?: Date;
  },
): Promise<AppFeeLinePage | null> {
  const app = await ownedApp(db, input);
  if (!app) return null;
  const limit = input.limit ?? PAGE;
  const rows = await feeRows(db, app.id, input.now ?? new Date(), {
    limit: limit + 1,
    ...(input.cursor ? { before: parseCursor(input.cursor) } : {}),
  });
  const page = rows.slice(0, limit);
  return {
    lines: page.map(lineOf),
    nextCursor:
      rows.length > limit && page.length
        ? cursorOf(page[page.length - 1]!)
        : null,
  };
}

const CSV_STATES: Record<AppFeeLineState, string> = {
  waiting: 'Waiting',
  ready: 'Ready',
  held: 'Held',
  refunded: 'Refunded, fee kept',
  charged_back: 'Chargeback, fee taken back',
};

const naira = (minor: string): string => {
  const value = BigInt(minor);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
};

const cell = (value: string): string =>
  /^[=+\-@\t\r]/.test(value) && !/^-\d/.test(value)
    ? `"'${value.replace(/"/g, '""')}"`
    : /[",\n]/.test(value)
      ? `"${value.replace(/"/g, '""')}"`
      : value;

/** F4's "Download as CSV": every fee (up to 10,000), the board's columns, naira with kobo. */
export async function appFeeLinesCsv(
  db: Database,
  input: { clientId: string; ownerUserId: string; now?: Date },
): Promise<string | null> {
  const app = await ownedApp(db, input);
  if (!app) return null;
  const rows = await feeRows(db, app.id, input.now ?? new Date(), {
    limit: 10_000,
  });
  const header = [
    'When',
    'Tip',
    'Page',
    'Tip amount (NGN)',
    'Your fee (NGN)',
    'Processing (NGN)',
    'You get (NGN)',
    'State',
  ];
  const body = rows
    .map(lineOf)
    .map((line) =>
      [
        line.at,
        line.tip,
        line.handle,
        naira(line.tipMinor),
        naira(line.feeMinor),
        naira(line.processingMinor),
        naira(line.netMinor),
        CSV_STATES[line.state],
      ]
        .map(cell)
        .join(','),
    );
  return [header.join(','), ...body].join('\n') + '\n';
}
