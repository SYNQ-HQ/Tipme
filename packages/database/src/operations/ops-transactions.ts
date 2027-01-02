import type {
  OpsProState,
  OpsRefundState,
  OpsTipState,
  OpsTransactionDetail,
  OpsTransactionKind,
  OpsTransactionParty,
  OpsTransactionRow,
  OpsTransactionsHead,
  OpsTransactionsPage,
  OpsTransactionsQuery,
  OpsTransactionStep,
  OpsWithdrawalState,
} from '@tipme/contracts';
import { OPS_TRANSACTION_KINDS } from '@tipme/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { tipQuotes } from '../schema.js';
import { arrivingReadyAtSql } from './collect-transfers.js';
import { maskEmail } from './email-address.js';
import { guarded } from './errors.js';
import { featureOn } from './feature-switches.js';
import type { MoneyOwner } from './owner.js';
import { isRefusedCode, startRefusedEventId } from './payout-refusal.js';
import { proRefundFacts } from './pro-refunds.js';
import { readyWithMargin } from './ready-margin.js';

// Transactions (board batch 54, approved 2 Jan 2027): every tip, withdrawal, refund and Pro payment a
// page at a time, and one of them in full, for search.view. Built like People: one count and one page
// query in one short read. Nothing a supporter wrote is ever selected here, a bank account is only
// its last four, and a reference only its last six. Release checks' pages are left out.

type Rows = Record<string, unknown>;
const iso = (value: unknown) => new Date(value as string).toISOString();
const isoOrNull = (value: unknown) => (value ? iso(value) : null);
const text = (value: unknown) => (typeof value === 'string' ? value : null);
const tail = (value: unknown) =>
  typeof value === 'string' && value ? value.slice(-6).toUpperCase() : null;

/** `q` as plain text inside LIKE: its own % and _ match only themselves. */
const likeText = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Whose it is, from a page `p`, a business `b`, an organisation `g` or an app `oa`. */
const partyColumns = (app: boolean) => sql`
  p.user_id AS party_user, p.display_name AS party_person, p.handle AS party_handle,
  p.page_state = 'deleted' AS party_closed, b.id AS party_business_id, b.name AS party_business,
  g.name AS party_organisation, ${app ? sql`oa.name` : sql`NULL::text`} AS party_app`;

function party(row: Rows): OpsTransactionParty {
  const userId = text(row['party_user']);
  const businessId = text(row['party_business_id']);
  if (businessId)
    return {
      kind: 'business',
      name: text(row['party_business']) ?? 'A business',
      handle: null,
      money: { businessId },
    };
  if (userId || row['party_person'] !== null)
    return {
      kind: 'person',
      name: text(row['party_person']) ?? 'No name',
      handle: row['party_closed'] === true ? null : text(row['party_handle']),
      money: userId ? { userId } : null,
    };
  const organisation = text(row['party_organisation']);
  return organisation
    ? { kind: 'organisation', name: organisation, handle: null, money: null }
    : {
        kind: 'app',
        name: text(row['party_app']) ?? 'An app',
        handle: null,
        money: null,
      };
}

const TIP_STATE = sql`CASE
  WHEN t.status = 'SUCCEEDED' THEN 'paid'
  WHEN t.status = 'FAILED' THEN 'failed'
  WHEN t.status = 'CANCELLED' THEN 'cancelled'
  WHEN t.status = 'PENDING_VERIFICATION' OR EXISTS (
    SELECT 1 FROM payment_attempts pending
     WHERE pending.intent_id = t.intent_id AND pending.status IN ('PENDING', 'UNKNOWN')) THEN 'checking'
  ELSE 'unpaid' END`;
const WITHDRAWAL_STATE = sql`CASE o.status
  WHEN 'REQUESTED' THEN 'waiting' WHEN 'PROCESSING' THEN 'sending' WHEN 'PAID' THEN 'paid'
  WHEN 'REVERSED' THEN 'returned' ELSE 'failed' END`;
const REFUND_STATE = sql`CASE r.status
  WHEN 'REQUESTED' THEN 'asked' WHEN 'PROCESSING' THEN 'sending' WHEN 'UNKNOWN' THEN 'unsure'
  WHEN 'PAID' THEN 'refunded' ELSE 'failed' END`;
const PRO_STATE = sql`CASE c.status
  WHEN 'PAID' THEN 'paid' WHEN 'PENDING' THEN 'unpaid' WHEN 'FAILED' THEN 'failed'
  WHEN 'EXPIRED' THEN 'expired' ELSE 'checking' END`;

/** The attempt that took the money, or else the latest one. */
const ATTEMPT = sql`LEFT JOIN LATERAL (
    SELECT at.method, at.provider_reference, at.collected_at FROM payment_attempts at
     WHERE at.intent_id = t.intent_id
     ORDER BY (at.status = 'VERIFIED_SUCCEEDED') DESC, at.attempt_number DESC LIMIT 1
  ) a ON true`;

/** When the month it paid for ends; for one not paid, when the month its owner is on ends. */
const endsAt = (
  now: Date,
) => sql`COALESCE(period.ends_at, CASE WHEN c.status <> 'PAID' THEN (
    SELECT max(running.ends_at) FROM pro_periods running
     WHERE running.ends_at > ${now.toISOString()}::timestamptz
       AND (running.profile_id = c.profile_id OR running.business_id = c.business_id
            OR running.organisation_id = c.organisation_id)) END)`;

/** Every refund, a tip's and a Pro month's, in one shape. */
const REFUNDS = sql`(
    SELECT x.id, 'tip' AS what, x.status::text AS status, x.amount_minor, x.created_at, x.updated_at,
           x.sent_at, x.provider_refund_reference, x.requested_by, x.approved_by, x.reason,
           x.tip_id, NULL::uuid AS purchase_id, t.profile_id, l.business_id,
           NULL::uuid AS organisation_id, t.gross_minor AS of_minor
      FROM tip_refunds x JOIN tips t ON t.id = x.tip_id
      LEFT JOIN business_locations l ON l.id = t.team_location_id
    UNION ALL
    SELECT x.id, 'pro', x.status::text, x.amount_minor, x.created_at, x.updated_at,
           x.sent_at, x.provider_refund_reference, x.requested_by, x.approved_by, x.reason,
           NULL::uuid, x.purchase_id, c.profile_id, c.business_id, c.organisation_id, c.amount_minor
      FROM pro_refunds x JOIN pro_purchases c ON c.id = x.purchase_id
  )`;

interface Source {
  from: SQL;
  at: SQL;
  state: SQL;
  reference: SQL;
  app: boolean;
  columns: (now: Date) => SQL;
  row: (row: Rows) => OpsTransactionRow;
}

const owners = (alias: string) => sql`
  LEFT JOIN profiles p ON p.id = ${sql.raw(alias)}.profile_id
  LEFT JOIN businesses b ON b.id = ${sql.raw(alias)}.business_id
  LEFT JOIN giving_organisations g ON g.id = ${sql.raw(alias)}.organisation_id`;

const SOURCES: Record<OpsTransactionKind, Source> = {
  tips: {
    from: sql`FROM tips t
      LEFT JOIN profiles p ON p.id = t.profile_id
      LEFT JOIN business_locations l ON l.id = t.team_location_id
      LEFT JOIN businesses b ON b.id = l.business_id
      LEFT JOIN giving_organisations g ON false
      ${ATTEMPT}`,
    at: sql`t.created_at`,
    state: TIP_STATE,
    reference: sql`a.provider_reference`,
    app: false,
    columns: () =>
      sql`t.id, t.gross_minor::text AS amount, t.created_at AS at, a.method`,
    row: (row) => ({
      kind: 'tips',
      id: String(row['id']),
      party: party(row),
      amountMinor: String(row['amount']),
      state: row['state'] as OpsTipState,
      // Nobody has paid yet: the way they picked is not "paid with".
      method:
        row['state'] === 'unpaid'
          ? null
          : (text(row['method']) as 'card' | 'bank_transfer' | null),
      at: iso(row['at']),
    }),
  },
  withdrawals: {
    from: sql`FROM payouts o ${owners('o')}
      LEFT JOIN oauth_apps oa ON oa.id = o.oauth_app_id
      LEFT JOIN payout_destinations d ON d.id = o.destination_id`,
    at: sql`o.created_at`,
    state: WITHDRAWAL_STATE,
    reference: sql`o.provider_reference`,
    app: true,
    columns: () => sql`o.id, o.amount_minor::text AS amount, o.created_at AS at,
      d.bank_name, d.account_last4,
      (SELECT e.payload ->> 'refusedCode' FROM provider_events e
        WHERE e.payout_id = o.id AND e.provider_event_id = ${startRefusedEventId('')} || o.id::text
        LIMIT 1) AS refused_code`,
    row: (row) => ({
      kind: 'withdrawals',
      id: String(row['id']),
      party: party(row),
      amountMinor: String(row['amount']),
      state: row['state'] as OpsWithdrawalState,
      refusedCode: isRefusedCode(row['refused_code'])
        ? row['refused_code']
        : null,
      bank: row['account_last4']
        ? {
            bankName: text(row['bank_name']) ?? 'Bank',
            last4: String(row['account_last4']),
          }
        : null,
      at: iso(row['at']),
    }),
  },
  refunds: {
    from: sql`FROM ${REFUNDS} r ${owners('r')}`,
    at: sql`r.created_at`,
    state: REFUND_STATE,
    reference: sql`r.provider_refund_reference`,
    app: false,
    columns: () =>
      sql`r.id, r.what, r.amount_minor::text AS amount, r.created_at AS at`,
    row: (row) => ({
      kind: 'refunds',
      id: String(row['id']),
      party: party(row),
      what: row['what'] === 'pro' ? 'pro' : 'tip',
      amountMinor: String(row['amount']),
      state: row['state'] as OpsRefundState,
      at: iso(row['at']),
    }),
  },
  pro: {
    from: sql`FROM pro_purchases c ${owners('c')}
      LEFT JOIN pro_periods period ON period.purchase_id = c.id`,
    at: sql`c.created_at`,
    state: PRO_STATE,
    reference: sql`c.provider_reference`,
    app: false,
    columns: (now) =>
      sql`c.id, c.amount_minor::text AS amount, c.created_at AS at, c.method, period.paid_by, ${endsAt(now)} AS ends_at`,
    row: (row) => ({
      kind: 'pro',
      id: String(row['id']),
      party: party(row),
      amountMinor: String(row['amount']),
      state: row['state'] as OpsProState,
      // The month's own word for it: a checkout offers both, and the payer picks there.
      method: (text(row['paid_by']) ?? row['method']) as
        'card' | 'bank_transfer' | 'balance' | 'saved_card',
      endsAt: isoOrNull(row['ends_at']),
      at: iso(row['at']),
    }),
  },
};

const NOT_A_CHECK = sql`(p.id IS NULL OR p.rehearsal_run_id IS NULL)`;

/** What the search box finds: a username, a name, or the last six characters of a reference. */
async function found(
  tx: Tx,
  source: Source,
  raw: string,
): Promise<SQL | undefined> {
  const typed = raw.replace(/^…/, '').trim();
  const handle = typed.replace(/^@/, '').toLowerCase();
  if (!handle) return undefined;
  if (typed.startsWith('@')) {
    // A username that exists is that one person, not everyone whose name it begins.
    const exact = await tx.execute(
      sql`SELECT 1 FROM profiles WHERE handle_lower = ${handle} LIMIT 1`,
    );
    return exact.rows.length > 0
      ? sql`p.handle_lower = ${handle}`
      : sql`p.handle_lower LIKE ${`${likeText(handle)}%`} ESCAPE '\\'`;
  }
  const like = likeText(typed);
  const names = [
    sql`p.handle_lower LIKE ${`${like.toLowerCase()}%`} ESCAPE '\\'`,
    ...[
      'p.display_name',
      'b.name',
      'g.name',
      ...(source.app ? ['oa.name'] : []),
    ].map((column) => sql`${sql.raw(column)} ILIKE ${`%${like}%`} ESCAPE '\\'`),
  ];
  // Only a whole ending, so a search can't spell a reference out.
  if (/^[a-z0-9]{6}$/i.test(typed))
    names.push(
      sql`lower(right(${source.reference}, 6)) = ${typed.toLowerCase()}`,
    );
  return sql`(${sql.join(names, sql` OR `)})`;
}

async function conditions(
  tx: Tx,
  source: Source,
  query: OpsTransactionsQuery,
  now: Date,
): Promise<SQL> {
  const where: SQL[] = [NOT_A_CHECK];
  if (query.status) where.push(sql`${source.state} = ${query.status}`);
  // Lagos days, both ends included.
  if (query.from)
    where.push(
      sql`${source.at} >= (${query.from}::date::timestamp AT TIME ZONE 'Africa/Lagos')`,
    );
  if (query.to)
    where.push(
      sql`${source.at} < ((${query.to}::date + 1)::timestamp AT TIME ZONE 'Africa/Lagos')`,
    );
  if (query.kind === 'tips' && query.method)
    where.push(sql`a.method = ${query.method} AND ${source.state} <> 'unpaid'`);
  if (query.kind === 'refunds' && query.what)
    where.push(sql`r.what = ${query.what}`);
  const owner = (alias: 'o' | 'c', who: string) =>
    sql`${sql.raw(
      `${alias}.${
        {
          person: 'profile_id',
          business: 'business_id',
          organisation: 'organisation_id',
          app: 'oauth_app_id',
        }[who] ?? 'profile_id'
      }`,
    )} IS NOT NULL`;
  if (query.kind === 'withdrawals' && query.who)
    where.push(owner('o', query.who));
  if (query.kind === 'pro' && query.plan) where.push(owner('c', query.plan));
  if (query.kind === 'pro' && query.ends) {
    const at = sql`${now.toISOString()}::timestamptz`;
    where.push(
      query.ends === 'soon'
        ? sql`${endsAt(now)} >= ${at} AND ${endsAt(now)} < ${at} + interval '7 days'`
        : sql`${endsAt(now)} < ${at} AND ${endsAt(now)} >= ${at} - interval '30 days'`,
    );
  }
  const search = query.q ? await found(tx, source, query.q) : undefined;
  if (search) where.push(search);
  return sql.join(where, sql` AND `);
}

/** The figures above a list: for everyone, so they don't follow the filters. */
async function head(
  tx: Tx,
  kind: OpsTransactionKind,
  now: Date,
): Promise<OpsTransactionsHead> {
  const start = (unit: 'day' | 'month') =>
    sql`(date_trunc(${sql.raw(`'${unit}'`)}, ${now.toISOString()}::timestamptz AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos')`;
  const shown = (amount: SQL, paid: SQL, checking: SQL, failed: SQL) => sql`
    SELECT COALESCE(SUM(${amount}) FILTER (WHERE ${paid}), 0)::text AS amount,
           COUNT(*) FILTER (WHERE ${paid})::int AS count,
           COUNT(*) FILTER (WHERE ${checking})::int AS checking,
           COUNT(*) FILTER (WHERE ${failed})::int AS failed`;
  const none = sql`false`;
  const query = {
    // Only what can count: paid today, or not finished.
    tips: sql`${shown(
      sql`t.gross_minor`,
      sql`t.status = 'SUCCEEDED'`,
      sql`${TIP_STATE} = 'checking'`,
      none,
    )} FROM tips t LEFT JOIN profiles p ON p.id = t.profile_id
       WHERE ${NOT_A_CHECK} AND ((t.status = 'SUCCEEDED' AND t.completed_at >= ${start('day')})
          OR t.status IN ('PENDING_VERIFICATION', 'AWAITING_PAYMENT'))`,
    withdrawals: sql`${shown(
      sql`o.amount_minor`,
      sql`o.status IN ('REQUESTED', 'PROCESSING')`,
      none,
      sql`o.status = 'FAILED' AND EXISTS (
        SELECT 1 FROM status_transitions s WHERE s.entity_type = 'payout' AND s.entity_id = o.id
           AND s.to_status = 'FAILED' AND s.created_at >= ${start('day')})`,
    )} FROM payouts o LEFT JOIN profiles p ON p.id = o.profile_id WHERE ${NOT_A_CHECK}`,
    refunds: sql`${shown(
      sql`r.amount_minor`,
      sql`r.status IN ('REQUESTED', 'PROCESSING', 'UNKNOWN')`,
      none,
      none,
    )} FROM ${REFUNDS} r LEFT JOIN profiles p ON p.id = r.profile_id WHERE ${NOT_A_CHECK}`,
    pro: sql`${shown(
      sql`c.amount_minor`,
      sql`c.status = 'PAID' AND c.paid_at >= ${start('month')}`,
      sql`${PRO_STATE} = 'checking'`,
      sql`c.status = 'FAILED' AND c.created_at >= ${start('month')}`,
    )} FROM pro_purchases c LEFT JOIN profiles p ON p.id = c.profile_id WHERE ${NOT_A_CHECK}`,
  }[kind];
  const row = (await tx.execute<Rows>(query)).rows[0];
  return {
    amountMinor: String(row?.['amount'] ?? '0'),
    count: Number(row?.['count'] ?? 0),
    checking: Number(row?.['checking'] ?? 0),
    failed: Number(row?.['failed'] ?? 0),
  };
}

/** One page of a list, newest first. The caller has checked `search.view`. */
export function listOpsTransactions(
  db: Database,
  query: OpsTransactionsQuery,
  { now }: { now: Date },
): Promise<OpsTransactionsPage> {
  const source = SOURCES[query.kind];
  return guarded(() =>
    db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
      const where = await conditions(tx, source, query, now);
      const counted = await tx.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n ${source.from} WHERE ${where}`,
      );
      const total = counted.rows[0]?.n ?? 0;
      const page = Math.min(
        query.page,
        Math.max(1, Math.ceil(total / query.perPage)),
      );
      const rows = await tx.execute<Rows>(sql`
        SELECT ${source.columns(now)}, ${source.state} AS state, ${partyColumns(source.app)}
          ${source.from}
         WHERE ${where}
         ORDER BY ${source.at} DESC, 1 DESC
         LIMIT ${query.perPage} OFFSET ${(page - 1) * query.perPage}`);
      return {
        kind: query.kind,
        head: await head(tx, query.kind, now),
        items: rows.rows.map(source.row),
        total,
        page,
        perPage: query.perPage,
      };
    }),
  );
}

/** A person's or business's latest of every kind together, newest first. */
export async function latestOpsTransactions(
  db: Database | Tx,
  owner: MoneyOwner,
  { now, limit }: { now: Date; limit: number },
): Promise<OpsTransactionRow[]> {
  const whose =
    'profileId' in owner
      ? sql`p.id = ${owner.profileId}::uuid`
      : sql`b.id = ${owner.businessId}::uuid`;
  const found: OpsTransactionRow[] = [];
  for (const kind of OPS_TRANSACTION_KINDS) {
    const source = SOURCES[kind];
    const rows = await db.execute<Rows>(sql`
      SELECT ${source.columns(now)}, ${source.state} AS state, ${partyColumns(source.app)}
        ${source.from}
       WHERE ${whose}
       ORDER BY ${source.at} DESC, 1 DESC LIMIT ${limit}`);
    found.push(...rows.rows.map(source.row));
  }
  return found
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
}

// ---- One of them in full ----

const inOrder = (steps: (OpsTransactionStep | null)[]): OpsTransactionStep[] =>
  steps
    .filter((step) => step !== null)
    .map((step, order) => ({ step, order }))
    .sort(
      (a, b) =>
        Date.parse(a.step.at) - Date.parse(b.step.at) || a.order - b.order,
    )
    .map(({ step }) => step);
const step = (
  what: OpsTransactionStep['what'],
  at: unknown,
): OpsTransactionStep | null => (at ? { what, at: iso(at) } : null);

/** When it last became `status`, as SQL. */
const became = (entity: string, id: SQL, status: string) =>
  sql`(SELECT max(s.created_at) FROM status_transitions s
        WHERE s.entity_type = ${sql.raw(`'${entity}'`)} AND s.entity_id = ${id}
          AND s.to_status = ${status})`;

type Extra = {
  select: SQL;
  detail: (row: Rows, base: OpsTransactionRow) => OpsTransactionDetail;
};

const DETAILS: Record<OpsTransactionKind, Extra> = {
  tips: {
    select: sql`t.created_at AS started, t.completed_at, a.provider_reference, a.collected_at, t.profile_id,
      (SELECT ${tipQuotes.collectionMode} FROM tip_quotes JOIN payment_intents i ON i.quote_id = tip_quotes.id
        WHERE i.id = t.intent_id) AS mode,
      (SELECT (q.tip_minor - q.recipient_net_minor)::text FROM tip_quotes q JOIN payment_intents i ON i.quote_id = q.id
        WHERE i.id = t.intent_id) AS fee,
      (SELECT q.recipient_net_minor::text FROM tip_quotes q JOIN payment_intents i ON i.quote_id = q.id
        WHERE i.id = t.intent_id) AS net,
      (SELECT q.app_fee_minor::text FROM tip_quotes q JOIN payment_intents i ON i.quote_id = q.id
        WHERE i.id = t.intent_id) AS app_fee,
      (SELECT s.share_minor::text FROM tip_business_shares s WHERE s.tip_id = t.id) AS share,
      (SELECT sb.name FROM tip_business_shares s JOIN businesses sb ON sb.id = s.business_id
        WHERE s.tip_id = t.id) AS share_name,
      (SELECT jsonb_build_object('status', w.status, 'release', w.release_after, 'reason', w.review_reason)
         FROM collect_transfers w
        WHERE w.tip_id = t.id AND w.kind = 'share' AND w.profile_id IS NOT NULL) AS moving,
      (SELECT p2.collect_verified_at IS NOT NULL FROM profiles p2 WHERE p2.id = t.profile_id) AS verified,
      EXISTS (SELECT 1 FROM tip_dollar_charges dollars JOIN payment_intents i ON i.quote_id = dollars.quote_id
        WHERE i.id = t.intent_id) AS abroad,
      (SELECT max(s.created_at) FROM tip_refunds x JOIN status_transitions s
          ON s.entity_type = 'tip_refund' AND s.entity_id = x.id AND s.to_status = 'PAID'
        WHERE x.tip_id = t.id) AS refunded_at,
      (SELECT min(x.posted_at) FROM ledger_transactions x
        WHERE x.tip_id = t.id AND x.operation_type = 'reversal') AS reversed_at,
      ${became('tip', sql`t.id`, 'FAILED')} AS failed_at,
      ${became('tip', sql`t.id`, 'CANCELLED')} AS cancelled_at`,
    detail: (row, base) => {
      const moving = row['moving'] as {
        status: string;
        release: string | null;
        reason: string | null;
      } | null;
      const arriving =
        base.kind === 'tips' &&
        base.state === 'paid' &&
        moving !== null &&
        ['waiting', 'ready', 'sent', 'unknown', 'review'].includes(
          moving.status,
        );
      const share = text(row['share']);
      return {
        ...(base as Extract<OpsTransactionRow, { kind: 'tips' }>),
        collection: row['mode'] === 'collect' ? 'collect' : 'direct',
        feeMinor: String(row['fee'] ?? '0'),
        netMinor: String(row['net'] ?? '0'),
        appFeeMinor: String(row['app_fee'] ?? '0'),
        businessShare: share
          ? {
              name: text(row['share_name']) ?? 'A business',
              amountMinor: share,
            }
          : null,
        arriving: arriving
          ? {
              // Said only when the whole amount on its way has a time (`arrivingReadyAtSql`): its
              // checks are this one's too, and this one's own time is never later.
              readyAt:
                row['all_ready_at'] &&
                moving.status === 'waiting' &&
                moving.release
                  ? readyWithMargin(new Date(moving.release))
                  : null,
              needsBank: row['verified'] !== true,
            }
          : null,
        fromAbroad: row['abroad'] === true,
        referenceTail: tail(row['provider_reference']),
        steps: inOrder([
          step('started', row['started']),
          step(
            'paid',
            row['completed_at'] && (row['collected_at'] ?? row['completed_at']),
          ),
          step('added', row['completed_at']),
          step('failed', row['failed_at']),
          step('cancelled', row['cancelled_at']),
          row['refunded_at']
            ? step('refunded', row['refunded_at'])
            : step('charged_back', row['reversed_at']),
        ]),
      };
    },
  },
  withdrawals: {
    select: sql`o.provider_reference, o.fee_payer, o.paid_at,
      (CASE WHEN o.fee_payer = 'user' THEN o.user_fee_minor ELSE COALESCE(o.fee_minor, 0) END)::text AS fee,
      ${became('payout', sql`o.id`, 'PROCESSING')} AS sent_at,
      ${became('payout', sql`o.id`, 'FAILED')} AS failed_at,
      ${became('payout', sql`o.id`, 'REVERSED')} AS returned_at`,
    detail: (row, base) => ({
      ...(base as Extract<OpsTransactionRow, { kind: 'withdrawals' }>),
      feeMinor: String(row['fee'] ?? '0'),
      feePaidBy: row['fee_payer'] === 'user' ? 'user' : 'tipme',
      referenceTail: tail(row['provider_reference']),
      steps: inOrder([
        step('asked', row['at']),
        step('sent', row['sent_at']),
        step('paid', row['paid_at']),
        step('failed', row['failed_at']),
        step('returned', row['returned_at']),
      ]),
    }),
  },
  refunds: {
    select: sql`r.provider_refund_reference, r.tip_id, r.purchase_id, r.of_minor::text AS of_minor,
      (r.of_minor - r.amount_minor)::text AS kept, r.reason, r.sent_at,
      (SELECT u.email FROM users u WHERE u.id = r.requested_by) AS asked_email,
      (SELECT u.email FROM users u WHERE u.id = r.approved_by) AS approved_email,
      r.approved_by IS NOT NULL AS approved,
      COALESCE(${became('tip_refund', sql`r.id`, 'PAID')}, ${became('pro_refund', sql`r.id`, 'PAID')}) AS paid_at,
      COALESCE(${became('tip_refund', sql`r.id`, 'FAILED')}, ${became('pro_refund', sql`r.id`, 'FAILED')}) AS failed_at`,
    detail: (row, base) => {
      const masked = (email: unknown) =>
        typeof email === 'string' && email ? maskEmail(email) : null;
      return {
        ...(base as Extract<OpsTransactionRow, { kind: 'refunds' }>),
        ofId: String(row['tip_id'] ?? row['purchase_id']),
        ofAmountMinor: String(row['of_minor']),
        keptMinor: String(row['kept']),
        reason: text(row['reason']) ?? '',
        askedBy: masked(row['asked_email']),
        approvedBy: masked(row['approved_email']),
        // A refund is recorded as it is approved.
        approvedAt: row['approved'] === true ? iso(row['at']) : null,
        referenceTail: tail(row['provider_refund_reference']),
        steps: inOrder([
          step('asked', row['at']),
          step('sent', row['sent_at']),
          step('refunded', row['paid_at']),
          step('failed', row['failed_at']),
        ]),
      };
    },
  },
  pro: {
    select: sql`c.provider_reference, c.paid_at, period.starts_at,
      (SELECT x.status FROM pro_refunds x WHERE x.purchase_id = c.id
        ORDER BY x.created_at DESC LIMIT 1) AS refund_status,
      ${became('pro_purchase', sql`c.id`, 'FAILED')} AS failed_at,
      ${became('pro_purchase', sql`c.id`, 'EXPIRED')} AS expired_at`,
    detail: (row, base) => {
      const refund: Record<string, OpsRefundState> = {
        REQUESTED: 'asked',
        PROCESSING: 'sending',
        UNKNOWN: 'unsure',
        PAID: 'refunded',
        FAILED: 'failed',
      };
      return {
        ...(base as Extract<OpsTransactionRow, { kind: 'pro' }>),
        startsAt: isoOrNull(row['starts_at']),
        refund: refund[String(row['refund_status'])] ?? null,
        refundable: row['refundable'] === true,
        referenceTail: tail(row['provider_reference']),
        steps: inOrder([
          step('started', row['at']),
          step('paid', row['paid_at']),
          step('failed', row['failed_at']),
          step('expired', row['expired_at']),
        ]),
      };
    },
  },
};

const ID: Record<OpsTransactionKind, SQL> = {
  tips: sql`t.id`,
  withdrawals: sql`o.id`,
  refunds: sql`r.id`,
  pro: sql`c.id`,
};

/** One tip, withdrawal, refund or Pro payment in full; null when there is none of that kind. */
export function readOpsTransaction(
  db: Database,
  input: { kind: OpsTransactionKind; id: string; now: Date },
): Promise<OpsTransactionDetail | null> {
  const source = SOURCES[input.kind];
  const extra = DETAILS[input.kind];
  return guarded(async () => {
    const found = await db.execute<Rows>(sql`
      SELECT ${source.columns(input.now)}, ${source.state} AS state, ${partyColumns(source.app)},
             ${extra.select}
        ${source.from}
       WHERE ${ID[input.kind]} = ${input.id}::uuid AND ${NOT_A_CHECK}
       LIMIT 1`);
    const row = found.rows[0];
    if (!row) return null;
    if (input.kind === 'tips' && row['moving'] && row['profile_id']) {
      const ready = await db.execute<{ at: string | null }>(
        sql`SELECT ${arrivingReadyAtSql(String(row['profile_id']), input.now)} AS at`,
      );
      row['all_ready_at'] = ready.rows[0]?.at ?? null;
    }
    if (input.kind === 'pro' && row['state'] === 'paid')
      row['refundable'] =
        (await featureOn(db, 'pro_refunds')) &&
        (await proRefundFacts(db, input.id, input.now)).refundable;
    return extra.detail(row, source.row(row));
  });
}
