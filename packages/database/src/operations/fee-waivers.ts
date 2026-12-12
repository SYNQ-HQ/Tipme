import {
  currentRuleOfKey,
  FEE_WAIVER_FEES,
  FEE_WAIVER_KINDS,
  FEE_WAIVER_PAYERS,
  feeWaiverShapeProblem,
  feeWaiverWindow,
  lagosDayStart,
  resolveFeeWaiver,
  WITHDRAWAL_FEE_COPY_MINOR,
  type FeeWaiverFee,
  type FeeWaiverKind,
  type FeeWaiverPayer,
  type FeeWaiverResolution,
  type FeeWaiverRule,
} from '@tipme/domain';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  businesses,
  feeWaivers,
  givingGifts,
  givingOrganisations,
  paymentIntents,
  payouts,
  profiles,
  tipQuotes,
  tips,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import type { PayoutOwner } from './owner.js';
import { withAuditChange } from './staff.js';

/*
 * Fee waivers (spec 2026-11-23 §4): reading the append-only rule table. The pure rules (which row
 * of a key is in force, account over kind) are in @tipme/domain; this file only fetches the rows.
 * Writing a rule is the serious action `fee_waiver.set` (Task 3): `setFeeWaiver` below.
 */

/** A stored rule, with who set it and why. */
export interface FeeWaiverRow extends FeeWaiverRule {
  reason: string;
  setBy: string | null;
  approvedBy: string | null;
}

/** One key of the table (W2): a kind-wide rule, or one account's rule, for one fee. */
export type FeeWaiverKey =
  | { scope: 'kind'; kind: FeeWaiverKind; fee: FeeWaiverFee }
  | {
      scope: 'account';
      kind: FeeWaiverKind;
      owner: PayoutOwner;
      fee: FeeWaiverFee;
    };

type Stored = typeof feeWaivers.$inferSelect;

function toRow(r: Stored): FeeWaiverRow {
  return {
    id: r.id,
    scope: r.scope as FeeWaiverRow['scope'],
    kind: r.kind as FeeWaiverKind,
    accountId: r.profileId ?? r.businessId ?? r.organisationId,
    fee: r.fee as FeeWaiverFee,
    payer: r.payer as FeeWaiverRow['payer'],
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    createdAt: r.createdAt,
    reason: r.reason,
    setBy: r.setBy,
    approvedBy: r.approvedBy,
  };
}

/**
 * A person's page follows `individual` rules, a business's balance `business` ones (W5), and an
 * organisation's withdrawals `giving` ones (Giving slice 3b).
 */
const kindOf = (owner: PayoutOwner): FeeWaiverKind =>
  'organisationId' in owner
    ? 'giving'
    : 'businessId' in owner
      ? 'business'
      : 'individual';

const ownerIs = (owner: PayoutOwner): SQL =>
  'organisationId' in owner
    ? eq(feeWaivers.organisationId, owner.organisationId)
    : 'businessId' in owner
      ? eq(feeWaivers.businessId, owner.businessId)
      : eq(feeWaivers.profileId, owner.profileId);

function keyIs(key: FeeWaiverKey): SQL {
  const common = and(
    eq(feeWaivers.scope, key.scope),
    eq(feeWaivers.kind, key.kind),
    eq(feeWaivers.fee, key.fee),
  )!;
  return key.scope === 'kind'
    ? and(
        common,
        isNull(feeWaivers.profileId),
        isNull(feeWaivers.businessId),
        isNull(feeWaivers.organisationId),
      )!
    : and(common, ownerIs(key.owner))!;
}

const newestFirst = [desc(feeWaivers.startsAt), desc(feeWaivers.createdAt)];

/**
 * The newest row of a key that has started by `now`, if any: the only row that can be in force
 * (W2). Older rows are history and never read here.
 */
async function latestStarted(
  db: Database | Tx,
  key: FeeWaiverKey,
  now: Date,
): Promise<FeeWaiverRow[]> {
  const rows = await db
    .select()
    .from(feeWaivers)
    .where(and(keyIs(key), lte(feeWaivers.startsAt, now)))
    .orderBy(...newestFirst)
    .limit(1);
  return rows.map(toRow);
}

/**
 * Who pays `fee` for `owner` at `now` (§4): the account's rule, else its kind's rule, else today's
 * default. Reads one row per key, so the cost does not grow with the history. An organisation
 * (Giving slice 3b) reads its own withdrawal rule, then the kind-wide `giving` one.
 */
export async function feeWaiverFor(
  db: Database | Tx,
  input: { owner: PayoutOwner; fee: FeeWaiverFee; now: Date },
): Promise<FeeWaiverResolution> {
  const kind = kindOf(input.owner);
  // One after the other: a transaction is one connection.
  const accountRows = await latestStarted(
    db,
    { scope: 'account', kind, owner: input.owner, fee: input.fee },
    input.now,
  );
  const kindRows = await latestStarted(
    db,
    { scope: 'kind', kind, fee: input.fee },
    input.now,
  );
  return resolveFeeWaiver({ accountRows, kindRows, now: input.now });
}

/**
 * A gift's fee has kind-scope rules only (fee waivers W1, call S17): who pays `fee` on gifts at
 * `now`. An organisation's own rule is for its withdrawal fee alone; a tip-fee one is refused when
 * asked (`feeWaiverShapeProblem`) and by the table (`fee_waivers_account`).
 *
 * `organisationId` is passed by every caller and not read.
 */
export async function givingFeeWaiver(
  db: Database | Tx,
  input: { fee: FeeWaiverFee; organisationId: string; now: Date },
): Promise<FeeWaiverResolution> {
  // A gift's fee has only a kind-wide rule (call S17): an organisation's own rule is for its
  // withdrawal fee (`feeWaiverFor`), so there is no account row to read here.
  const kindRows = await latestStarted(
    db,
    { scope: 'kind', kind: 'giving', fee: input.fee },
    input.now,
  );
  return resolveFeeWaiver({ accountRows: [], kindRows, now: input.now });
}

/**
 * The rules staff see (§8): each key's row in force at `now` (whatever its payer), and the rows not
 * started yet, soonest first. `filter.kind` keeps one kind's rules (kind-wide and account);
 * `filter.owner` keeps that one account's own rules.
 */
export async function feeWaiverRules(
  db: Database | Tx,
  input: {
    now: Date;
    filter?: { kind?: FeeWaiverKind; owner?: PayoutOwner };
  },
): Promise<{ inForce: FeeWaiverRow[]; upcoming: FeeWaiverRow[] }> {
  const { now, filter = {} } = input;
  const scoped: SQL[] = [];
  if (filter.kind !== undefined) scoped.push(eq(feeWaivers.kind, filter.kind));
  if (filter.owner !== undefined) scoped.push(ownerIs(filter.owner));
  // The newest started row of each key; currentRuleOfKey then drops a key whose row has ended.
  const latest = await db
    .selectDistinctOn([
      feeWaivers.scope,
      feeWaivers.kind,
      feeWaivers.profileId,
      feeWaivers.businessId,
      feeWaivers.organisationId,
      feeWaivers.fee,
    ])
    .from(feeWaivers)
    .where(and(lte(feeWaivers.startsAt, now), ...scoped))
    .orderBy(
      feeWaivers.scope,
      feeWaivers.kind,
      feeWaivers.profileId,
      feeWaivers.businessId,
      feeWaivers.organisationId,
      feeWaivers.fee,
      ...newestFirst,
    );
  const inForce = latest
    .map(toRow)
    .filter((row) => currentRuleOfKey([row], now) !== null)
    .sort(
      (a, b) =>
        b.startsAt.getTime() - a.startsAt.getTime() ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
  const upcoming = await db
    .select()
    .from(feeWaivers)
    .where(and(gt(feeWaivers.startsAt, now), ...scoped))
    .orderBy(asc(feeWaivers.startsAt), asc(feeWaivers.createdAt));
  return { inForce, upcoming: upcoming.map(toRow) };
}

/**
 * The newest row of a key by `starts_at` (ties: latest `created_at`), upcoming included: what a
 * waiting `fee_waiver.set` request pins, so any change to the key makes it stale (W10).
 */
export async function latestRowOfKey(
  db: Database | Tx,
  key: FeeWaiverKey,
): Promise<FeeWaiverRow | null> {
  const [row] = await db
    .select()
    .from(feeWaivers)
    .where(keyIs(key))
    .orderBy(...newestFirst)
    .limit(1);
  return row ? toRow(row) : null;
}

/** Changes to the rules still waiting for a second person, newest first, so the screen says so. */
export async function waitingFeeWaiverRequests(
  db: Database | Tx,
): Promise<string[]> {
  const rows = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, FEE_WAIVER_SET_ACTION),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt));
  return rows.map((row) => row.id);
}

/**
 * What staff call the accounts rules are for: a page's handle, a business's name and an
 * organisation's name, by id. An id that names nothing is left out, so a caller can tell an unknown
 * account.
 */
export async function feeWaiverAccountNames(
  db: Database | Tx,
  ids: {
    profileIds: readonly string[];
    businessIds: readonly string[];
    organisationIds?: readonly string[];
  },
): Promise<{
  handles: Map<string, string>;
  businessNames: Map<string, string>;
  organisationNames: Map<string, string>;
}> {
  const pages =
    ids.profileIds.length === 0
      ? []
      : await db
          .select({ id: profiles.id, handle: profiles.handle })
          .from(profiles)
          .where(inArray(profiles.id, [...ids.profileIds]));
  const firms =
    ids.businessIds.length === 0
      ? []
      : await db
          .select({ id: businesses.id, name: businesses.name })
          .from(businesses)
          .where(inArray(businesses.id, [...ids.businessIds]));
  const organisationIds = ids.organisationIds ?? [];
  const congregations =
    organisationIds.length === 0
      ? []
      : await db
          .select({
            id: givingOrganisations.id,
            name: givingOrganisations.name,
          })
          .from(givingOrganisations)
          .where(inArray(givingOrganisations.id, [...organisationIds]));
  return {
    handles: new Map(pages.map((p) => [p.id, p.handle])),
    businessNames: new Map(firms.map((b) => [b.id, b.name])),
    organisationNames: new Map(congregations.map((o) => [o.id, o.name])),
  };
}

/* Setting a rule: the serious action `fee_waiver.set` (plan Task 3) */

export const FEE_WAIVER_SET_ACTION = 'fee_waiver.set';

/** What staff ask for. The instants are ISO strings; the action decides the real start (W3). */
export type FeeWaiverSetPayload = {
  scope: 'kind' | 'account';
  kind: FeeWaiverKind;
  profileId?: string;
  businessId?: string;
  organisationId?: string;
  fee: FeeWaiverFee;
  payer: FeeWaiverPayer;
  startsAt?: string;
  endsAt?: string;
  /** The explicit confirm of the estimated monthly cost, for a kind-wide TipMe-pays rule (W11). */
  confirmCost?: true;
  /**
   * The estimate confirmed, in minor units as a digit string: what the approver reads, fixed when
   * asked so the words don't move while the request waits. It must be the live figure when asked.
   */
  costEstimateMinor?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_INSTANT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const PAYLOAD_KEYS = new Set([
  'scope',
  'kind',
  'profileId',
  'businessId',
  'organisationId',
  'fee',
  'payer',
  'startsAt',
  'endsAt',
  'confirmCost',
  'costEstimateMinor',
]);

const oneOf = <T extends string>(
  list: readonly T[],
  value: unknown,
): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

function instant(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !ISO_INSTANT.test(value))
    throw new OperationError('INVALID_INPUT');
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new OperationError('INVALID_INPUT');
  return new Date(ms).toISOString();
}

/**
 * Parses the serious action's payload (W1, W5): known fields only, an allowed shape, the account
 * id that matches the kind (a page for `individual`, a business for `business`), and ISO instants,
 * returned in UTC. Throws INVALID_INPUT.
 */
export function checkedFeeWaiverPayload(p: unknown): FeeWaiverSetPayload {
  if (typeof p !== 'object' || p === null || Array.isArray(p))
    throw new OperationError('INVALID_INPUT');
  const raw = p as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !PAYLOAD_KEYS.has(key)))
    throw new OperationError('INVALID_INPUT');
  const {
    scope,
    kind,
    fee,
    payer,
    profileId,
    businessId,
    organisationId,
    confirmCost,
    costEstimateMinor,
  } = raw;
  if (
    !oneOf(['kind', 'account'] as const, scope) ||
    !oneOf(FEE_WAIVER_KINDS, kind) ||
    !oneOf(FEE_WAIVER_FEES, fee) ||
    !oneOf(FEE_WAIVER_PAYERS, payer)
  )
    throw new OperationError('INVALID_INPUT');
  const id = (value: unknown) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !UUID.test(value))
      throw new OperationError('INVALID_INPUT');
    return value.toLowerCase();
  };
  const page = id(profileId);
  const business = id(businessId);
  const organisation = id(organisationId);
  const problem = feeWaiverShapeProblem({
    scope,
    kind,
    fee,
    payer,
    hasAccount:
      page !== undefined ||
      business !== undefined ||
      organisation !== undefined,
  });
  if (problem !== null) throw new OperationError('INVALID_INPUT', problem);
  // The account's id names its kind: a page is an individual, a business a business, an
  // organisation Giving (W1). Exactly one id, and the one that matches.
  if (
    scope === 'account' &&
    !(kind === 'individual'
      ? page !== undefined &&
        business === undefined &&
        organisation === undefined
      : kind === 'business'
        ? business !== undefined &&
          page === undefined &&
          organisation === undefined
        : organisation !== undefined &&
          page === undefined &&
          business === undefined)
  )
    throw new OperationError('INVALID_INPUT');
  if (confirmCost !== undefined && confirmCost !== true)
    throw new OperationError('INVALID_INPUT');
  // A figure is only ever confirmed, and only where it is checked (a kind-wide TipMe-pays rule), so
  // no unchecked figure reaches the words or the audit.
  if (
    costEstimateMinor !== undefined &&
    (confirmCost !== true ||
      scope !== 'kind' ||
      payer !== 'tipme' ||
      typeof costEstimateMinor !== 'string' ||
      !/^(0|[1-9][0-9]{0,15})$/.test(costEstimateMinor))
  )
    throw new OperationError('INVALID_INPUT');
  const startsAt = instant(raw.startsAt);
  const endsAt = instant(raw.endsAt);
  return {
    scope,
    kind,
    ...(page === undefined ? {} : { profileId: page }),
    ...(business === undefined ? {} : { businessId: business }),
    ...(organisation === undefined ? {} : { organisationId: organisation }),
    fee,
    payer,
    ...(startsAt === undefined ? {} : { startsAt }),
    ...(endsAt === undefined ? {} : { endsAt }),
    ...(confirmCost === true ? { confirmCost } : {}),
    ...(typeof costEstimateMinor === 'string' ? { costEstimateMinor } : {}),
  };
}

/** The key a checked payload writes to (W2). */
export function feeWaiverKeyOf(payload: FeeWaiverSetPayload): FeeWaiverKey {
  if (payload.scope === 'kind')
    return { scope: 'kind', kind: payload.kind, fee: payload.fee };
  const owner: PayoutOwner =
    payload.organisationId !== undefined
      ? { organisationId: payload.organisationId }
      : payload.businessId !== undefined
        ? { businessId: payload.businessId }
        : { profileId: payload.profileId! };
  return { scope: 'account', kind: payload.kind, owner, fee: payload.fee };
}

/**
 * The serious action's target and the advisory lock's text: `fee_waiver:<scope>:<kind>:<id|*>:<fee>`.
 * One per key, so two requests for the same key are one target (W10).
 */
export function feeWaiverTarget(payload: FeeWaiverSetPayload): string {
  const account =
    payload.profileId ?? payload.businessId ?? payload.organisationId ?? '*';
  return `fee_waiver:${payload.scope}:${payload.kind}:${account}:${payload.fee}`;
}

/** Whether a kind-wide rule makes TipMe pay: the one shape that needs its cost confirmed (W11). */
export const feeWaiverNeedsCostConfirm = (
  payload: FeeWaiverSetPayload,
): boolean => payload.scope === 'kind' && payload.payer === 'tipme';

/** Refuses a kind-wide TipMe-pays rule whose estimated cost was not explicitly confirmed, figure and all. */
export function requireFeeWaiverConfirm(payload: FeeWaiverSetPayload): void {
  if (
    feeWaiverNeedsCostConfirm(payload) &&
    (payload.confirmCost !== true || payload.costEstimateMinor === undefined)
  )
    throw new OperationError('FEE_WAIVER_CONFIRM_REQUIRED');
}

const ESTIMATE_MOVED = 'estimate_moved:';

/**
 * When asked (not on approval): the figure confirmed must be the live estimate, so nobody asks on a
 * figure they didn't see. The estimate only moves at Lagos midnight, so this refuses only across it:
 * FEE_WAIVER_CONFIRM_REQUIRED, carrying the new figure (`currentEstimateOf`) to confirm instead.
 */
export async function requireFeeWaiverEstimateCurrent(
  db: Database | Tx,
  payload: FeeWaiverSetPayload,
  now: Date,
): Promise<void> {
  requireFeeWaiverConfirm(payload);
  if (!feeWaiverNeedsCostConfirm(payload)) return;
  const live = await estimateFeeWaiverMonthlyCost(db, {
    kind: payload.kind,
    fee: payload.fee,
    now,
  });
  if (BigInt(payload.costEstimateMinor!) !== live)
    throw new OperationError(
      'FEE_WAIVER_CONFIRM_REQUIRED',
      `${ESTIMATE_MOVED}${live}`,
    );
}

/** The live estimate an `estimate_moved` refusal carries, for the screen to show; else null. */
export function currentEstimateOf(error: unknown): bigint | null {
  if (
    !(error instanceof OperationError) ||
    error.code !== 'FEE_WAIVER_CONFIRM_REQUIRED' ||
    !error.detail?.startsWith(ESTIMATE_MOVED)
  )
    return null;
  const digits = error.detail.slice(ESTIMATE_MOVED.length);
  return /^(0|[1-9][0-9]*)$/.test(digits) ? BigInt(digits) : null;
}

const ESTIMATE_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * What a kind-wide TipMe-pays rule would have cost over the last 30 days (W11), counted over whole
 * Lagos days: the 30 days before today's start in Lagos, so the figure holds all day and a screen's
 * figure is still the live one when the code is entered. For the tip fee, the fees (platform +
 * provider) of SUCCEEDED tips completed then; for the withdrawal fee, the user fees of that kind's
 * non-FAILED withdrawals asked for then (for individuals, each request once, and one TipMe paid
 * without a waiver at today's partner fee: spec addendum 27–28 Nov 2026). For Giving's gift fee,
 * the fee of each successful gift confirmed then (all-in: the partner's fee comes out of it, so it
 * is what a waiver gives up), and for a gift TipMe already covered (no fee stored, and what it
 * would have charged isn't kept), the partner's fee TipMe paid, from the gift's `gift_payment`
 * posting; for Giving's withdrawal fee, the organisations' non-FAILED withdrawals' fees. Team tips count too: their fee is charged like a person's tip. A withdrawal TipMe already
 * covered counts the fee it would have charged (`waived_fee_minor`) instead of its user fee, which
 * is then 0 (W8), and a tip it covered counts `waived_platform_fee_minor` (R23), so each counts
 * once and renewing a waiver doesn't read as free.
 */
export async function estimateFeeWaiverMonthlyCost(
  db: Database | Tx,
  input: { kind: FeeWaiverKind; fee: FeeWaiverFee; now: Date },
): Promise<bigint> {
  const { kind, fee, now } = input;
  const until = lagosDayStart(now);
  const since = new Date(until.getTime() - ESTIMATE_DAYS * DAY_MS);
  if (kind === 'giving' && fee === 'withdrawal') {
    // Giving slice 3b (§7): the fee each organisation withdrawal asked for in the window charged,
    // or would have charged under a waiver (`waived_fee_minor`); a failed one charged nothing. Only
    // the part carrying the fee has one, so a request in two parts counts once.
    const [row] = await db
      .select({
        total: sql<string>`coalesce(sum(CASE WHEN ${payouts.feeWaiverId} IS NOT NULL
          THEN ${payouts.waivedFeeMinor} ELSE ${payouts.userFeeMinor} END), 0)::text`,
      })
      .from(payouts)
      .where(
        and(
          ne(payouts.status, 'FAILED'),
          isNotNull(payouts.organisationId),
          gte(payouts.createdAt, since),
          lt(payouts.createdAt, until),
        ),
      );
    return BigInt(row?.total ?? '0');
  }
  if (kind === 'giving') {
    if (fee !== 'tip') return 0n;
    // The partner's fee a gift's posting records (`buildGiftCollectPosting`): read only for a
    // waived gift, whose own fee is 0. A gift not booked (the direct route) has none to count.
    const partnerFee = sql`(SELECT coalesce(sum(e.amount_minor), 0)
        FROM ledger_transactions t
        JOIN ledger_entries e ON e.transaction_id = t.id
        JOIN ledger_accounts a ON a.id = e.account_id
       WHERE t.gift_id = ${givingGifts.id} AND t.operation_type = 'gift_payment'
         AND a.code = 'provider_fee_expense' AND e.side = 'debit')`;
    const [row] = await db
      .select({
        total: sql<string>`coalesce(sum(CASE WHEN ${givingGifts.feeWaiverId} IS NOT NULL
          THEN ${partnerFee} ELSE coalesce(${givingGifts.feeMinor}, 0) END), 0)::text`,
      })
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.status, 'successful'),
          gte(givingGifts.verifiedAt, since),
          lt(givingGifts.verifiedAt, until),
        ),
      );
    return BigInt(row?.total ?? '0');
  }
  if (fee === 'tip') {
    if (kind !== 'individual') return 0n;
    const [row] = await db
      .select({
        // A tip TipMe already covered stores 0 and 0, and what it would have kept in
        // waived_platform_fee_minor (W7): that counts instead (R23). A fee-free credit's tip
        // (no rule) stays at its stored 0.
        total: sql<string>`coalesce(sum(CASE WHEN ${tipQuotes.feeWaiverId} IS NOT NULL
          THEN ${tipQuotes.waivedPlatformFeeMinor}
          ELSE ${tipQuotes.platformFeeMinor} + ${tipQuotes.providerFeeMinor} END), 0)::text`,
      })
      .from(tips)
      .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
      .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
      .where(
        and(
          eq(tips.status, 'SUCCEEDED'),
          gte(tips.completedAt, since),
          lt(tips.completedAt, until),
        ),
      );
    return BigInt(row?.total ?? '0');
  }
  const charged = sql`CASE WHEN ${payouts.feeWaiverId} IS NOT NULL
    THEN ${payouts.waivedFeeMinor} ELSE ${payouts.userFeeMinor} END`;
  const inWindow = and(
    ne(payouts.status, 'FAILED'),
    kind === 'business'
      ? isNotNull(payouts.businessId)
      : isNotNull(payouts.profileId),
    gte(payouts.createdAt, since),
    lt(payouts.createdAt, until),
  );
  if (kind === 'business') {
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${charged}), 0)::text` })
      .from(payouts)
      .where(inWindow);
    return BigInt(row?.total ?? '0');
  }
  // A person pays every withdrawal now (profit guards, 25 Nov 2026), but one TipMe paid without a
  // waiver (the old daily free ones, a spent top-up) stored a 0 user fee: it counts the partner's
  // fee today instead, so the figure isn't low while the old free ones are still in the window. Each request counts once, however many parts
  // it was paid in (only one part carries the fee).
  const requests = db
    .select({
      fee: sql<string>`CASE
        WHEN bool_and(${payouts.feePayer} = 'tipme' AND ${payouts.feeWaiverId} IS NULL)
        THEN ${WITHDRAWAL_FEE_COPY_MINOR.toString()}::bigint
        ELSE sum(${charged}) END`.as('fee'),
    })
    .from(payouts)
    .where(inWindow)
    .groupBy(sql`coalesce(${payouts.withdrawalGroupId}, ${payouts.id})`)
    .as('requests');
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${requests.fee}), 0)::text` })
    .from(requests);
  return BigInt(row?.total ?? '0');
}

/** Whether a payload only ends a waiver: `inherit` on an account, `account` on a kind (spec §4). */
const endsAWaiver = (payload: FeeWaiverSetPayload): boolean =>
  payload.payer === (payload.scope === 'account' ? 'inherit' : 'account');

/**
 * The TipMe-pays rows of the payload's key set to start after `from`, soonest first, when the
 * payload ends a waiver (final review I4). A row ending the waiver from `from` would leave each of
 * them to start later (W2: the greatest start wins), so `setFeeWaiver` cancels them in the same
 * action, and the approver's words name them.
 */
export async function scheduledWaiversEndedBy(
  db: Database | Tx,
  payload: FeeWaiverSetPayload,
  from: Date,
): Promise<FeeWaiverRow[]> {
  if (!endsAWaiver(payload)) return [];
  const rows = await db
    .select()
    .from(feeWaivers)
    .where(
      and(
        keyIs(feeWaiverKeyOf(payload)),
        eq(feeWaivers.payer, 'tipme'),
        gt(feeWaivers.startsAt, from),
      ),
    )
    .orderBy(asc(feeWaivers.startsAt), asc(feeWaivers.createdAt));
  return rows.map(toRow);
}

const sameInstant = (a: Date | null, b: Date | null) =>
  a === null || b === null ? a === b : a.getTime() === b.getTime();

/**
 * Whether a new row would change nothing: the key's latest row already has this payer and end and
 * has started by then, or the key has no rule (none, or the latest has ended) and this only ends it
 * (`inherit` on an account, `account` on a kind). Refused, so an overtaken request goes stale.
 */
function changesNothing(
  current: FeeWaiverRow | null,
  payload: FeeWaiverSetPayload,
  window: { startsAt: Date; endsAt: Date | null },
): boolean {
  const ends =
    payload.payer === (payload.scope === 'account' ? 'inherit' : 'account');
  const idle =
    current === null ||
    (current.endsAt !== null &&
      current.endsAt.getTime() <= window.startsAt.getTime());
  if (idle) return ends;
  return (
    current.payer === payload.payer &&
    sameInstant(current.endsAt, window.endsAt) &&
    current.startsAt.getTime() <= window.startsAt.getTime()
  );
}

const iso = (at: Date | null) => (at === null ? null : at.toISOString());

/**
 * Stores a new rule for one key. Runs inside the serious action, so `approvedBy` is the second person
 * (or null when a lone admin acted alone, with the acted-alone alert). Under the key's advisory lock
 * (W10) it fixes the dates at act time (W3: never retroactive; W4: bounds), checks the account, the
 * cost confirm (W11) and that something changes, then appends the row and audits from, to and
 * approver. Ending a waiver now is `payer: 'inherit'` (account) or `'account'` (kind) with no end;
 * it also cancels every TipMe-pays row of the key scheduled to start later (I4).
 */
export async function setFeeWaiver(
  tx: Tx,
  input: FeeWaiverSetPayload & {
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ id: string; startsAt: Date; endsAt: Date | null }> {
  const { staffUserId, approvedBy, reason, now, ...rest } = input;
  const payload = checkedFeeWaiverPayload(rest);
  const target = feeWaiverTarget(payload);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${target}))`);
  const window = feeWaiverWindow({
    requestedStart:
      payload.startsAt === undefined ? null : new Date(payload.startsAt),
    endsAt: payload.endsAt === undefined ? null : new Date(payload.endsAt),
    now,
  });
  if (typeof window === 'string')
    throw new OperationError(
      'INVALID_INPUT',
      `The ${window} is out of bounds.`,
    );
  if (payload.profileId !== undefined) {
    const [page] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.id, payload.profileId));
    if (!page) throw new OperationError('PROFILE_NOT_FOUND');
  }
  if (payload.businessId !== undefined) {
    const [business] = await tx
      .select({ id: businesses.id })
      .from(businesses)
      .where(eq(businesses.id, payload.businessId));
    if (!business) throw new OperationError('BUSINESS_NOT_FOUND');
  }
  if (payload.organisationId !== undefined) {
    const [organisation] = await tx
      .select({ id: givingOrganisations.id })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, payload.organisationId));
    if (!organisation)
      throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  }
  requireFeeWaiverConfirm(payload);
  const current = await latestRowOfKey(tx, feeWaiverKeyOf(payload));
  const scheduled = await scheduledWaiversEndedBy(tx, payload, window.startsAt);
  if (scheduled.length === 0 && changesNothing(current, payload, window))
    throw new OperationError('INVALID_INPUT', 'That changes nothing.');
  const id = newId();
  await tx.insert(feeWaivers).values({
    id,
    scope: payload.scope,
    kind: payload.kind,
    profileId: payload.profileId ?? null,
    businessId: payload.businessId ?? null,
    organisationId: payload.organisationId ?? null,
    fee: payload.fee,
    payer: payload.payer,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    reason,
    setBy: staffUserId,
    approvedBy,
    createdAt: now,
  });
  await recordAudit(tx, {
    staffUserId,
    action: FEE_WAIVER_SET_ACTION,
    permission: 'fees.manage',
    subjectType: 'fee_waiver',
    subjectId: id,
    reason: withAuditChange(reason, {
      key: target,
      from: current
        ? {
            id: current.id,
            payer: current.payer,
            startsAt: iso(current.startsAt),
            endsAt: iso(current.endsAt),
          }
        : null,
      to: {
        payer: payload.payer,
        startsAt: iso(window.startsAt),
        endsAt: iso(window.endsAt),
      },
      ...(payload.costEstimateMinor === undefined
        ? {}
        : { costEstimateMinor: payload.costEstimateMinor }),
      approvedBy,
    }),
    now,
  });
  // Ending a waiver ends what is scheduled after it too (I4): an ending row at each scheduled
  // waiver's start, created after it so it wins that start's tie (W2), each audited.
  for (const row of scheduled) {
    const cancelId = newId();
    await tx.insert(feeWaivers).values({
      id: cancelId,
      scope: payload.scope,
      kind: payload.kind,
      profileId: payload.profileId ?? null,
      businessId: payload.businessId ?? null,
      organisationId: payload.organisationId ?? null,
      fee: payload.fee,
      payer: payload.payer,
      startsAt: row.startsAt,
      endsAt: null,
      reason,
      setBy: staffUserId,
      approvedBy,
      createdAt: new Date(Math.max(now.getTime(), row.createdAt.getTime() + 1)),
    });
    await recordAudit(tx, {
      staffUserId,
      action: FEE_WAIVER_SET_ACTION,
      permission: 'fees.manage',
      subjectType: 'fee_waiver',
      subjectId: cancelId,
      reason: withAuditChange(reason, {
        key: target,
        cancels: row.id,
        from: {
          id: row.id,
          payer: row.payer,
          startsAt: iso(row.startsAt),
          endsAt: iso(row.endsAt),
        },
        to: { payer: payload.payer, startsAt: iso(row.startsAt), endsAt: null },
        approvedBy,
      }),
      now,
    });
  }
  return { id, startsAt: window.startsAt, endsAt: window.endsAt };
}
