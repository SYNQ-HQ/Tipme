import {
  GIVING_DOCUMENT_KINDS,
  type GivingDocumentKind,
} from '@tipme/contracts';
import {
  CURRENT_FEE_POLICY,
  GIVING_DEFAULT_GRACE_DAYS,
  GIVING_DEFAULT_ROUTE,
  GIVING_ROUTES,
  type GivingRoute,
} from '@tipme/domain';
import { desc, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingSettings } from '../schema.js';
import { recordAudit } from './audit.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';

// TipMe Giving's ops settings (ruling G-R7: read here from Task 5; Task 16 adds the setter and its
// screen). Append-only like `plan_fee_rates`: the row in force is the latest whose `effective_from`
// has passed, and with none the coded defaults apply. Ruling G-R41: staff set the grace days and the
// largest gift only; the documents an organisation sends are not a setting until O1 is answered.

export interface GivingSettingsInForce {
  /** Days a lapsed Pro organisation keeps Pro (§7.1). */
  graceDays: number;
  /** The largest gift, in kobo; null means none beyond the input bound, as for tips (plan G5). */
  maxGiftMinor: bigint | null;
  /** The route a new organisation starts on while You collect is on (P2-2). */
  defaultRoute: GivingRoute;
}

export const GIVING_SETTINGS_DEFAULTS: Readonly<GivingSettingsInForce> =
  Object.freeze({
    graceDays: GIVING_DEFAULT_GRACE_DAYS,
    maxGiftMinor: null,
    defaultRoute: GIVING_DEFAULT_ROUTE,
  });

/** The bounds the table's checks hold the grace to. */
export const GIVING_GRACE_DAYS_MIN = 1;
export const GIVING_GRACE_DAYS_MAX = 60;

const DEFAULT_DOCUMENTS: readonly GivingDocumentKind[] = [
  'registration_certificate',
  'proof_of_authority',
];
const KNOWN: ReadonlySet<string> = new Set(GIVING_DOCUMENT_KINDS);

type Row = {
  id: string;
  graceDays: number;
  maxGiftMinor: bigint | null;
  requiredDocuments: string[];
  defaultRoute: string;
};

const routeOf = (value: string): GivingRoute =>
  (GIVING_ROUTES as readonly string[]).includes(value)
    ? (value as GivingRoute)
    : GIVING_DEFAULT_ROUTE;

async function rowInForce(db: Database | Tx, now: Date): Promise<Row | null> {
  const [row] = await db
    .select({
      id: givingSettings.id,
      graceDays: givingSettings.graceDays,
      maxGiftMinor: givingSettings.maxGiftMinor,
      requiredDocuments: givingSettings.requiredDocuments,
      defaultRoute: givingSettings.defaultRoute,
    })
    .from(givingSettings)
    .where(lte(givingSettings.effectiveFrom, now))
    .orderBy(desc(givingSettings.effectiveFrom), desc(givingSettings.createdAt))
    .limit(1);
  return row ?? null;
}

export function givingSettingsInForce(
  db: Database | Tx,
  now: Date = new Date(),
): Promise<GivingSettingsInForce> {
  return guarded(async () => {
    const row = await rowInForce(db, now);
    if (!row) return { ...GIVING_SETTINGS_DEFAULTS };
    return {
      graceDays: row.graceDays,
      maxGiftMinor: row.maxGiftMinor,
      defaultRoute: routeOf(row.defaultRoute),
    };
  });
}

/**
 * What an organisation sends to be verified (§6.2), as Task 5's submission checks it. Kept in the
 * settings row so a row written before ruling G-R41 still counts, and carried forward unchanged by
 * every `setGivingSettings`. TODO(O1): how verification happens (option A: the partner's business
 * checks) decides whether this becomes a staff setting on the Giving settings screen.
 */
export function givingRequiredDocuments(
  db: Database | Tx,
  now: Date = new Date(),
): Promise<GivingDocumentKind[]> {
  return guarded(async () => {
    const row = await rowInForce(db, now);
    if (!row) return [...DEFAULT_DOCUMENTS];
    // The column has no check on its values; an unknown kind could never be uploaded, so it is dropped.
    return row.requiredDocuments.filter((kind): kind is GivingDocumentKind =>
      KNOWN.has(kind),
    );
  });
}

export interface GivingSettingsHistoryRow {
  id: string;
  graceDays: number;
  maxGiftMinor: bigint | null;
  effectiveFrom: Date;
  setBy: string | null;
  reason: string;
}

/**
 * Every grace or largest-gift change, newest first (the screen's history). A row that only changed
 * the default route (P2-2) is left out: it has its own history. Reasons and staff ids, nobody's details.
 */
export function givingSettingsHistory(
  db: Database | Tx,
  limit = 50,
): Promise<GivingSettingsHistoryRow[]> {
  return guarded(async () => {
    const rows = await db
      .select({
        id: givingSettings.id,
        graceDays: givingSettings.graceDays,
        maxGiftMinor: givingSettings.maxGiftMinor,
        effectiveFrom: givingSettings.effectiveFrom,
        setBy: givingSettings.setBy,
        reason: givingSettings.reason,
        defaultRoute: givingSettings.defaultRoute,
      })
      .from(givingSettings)
      .orderBy(
        desc(givingSettings.effectiveFrom),
        desc(givingSettings.createdAt),
      );
    // Oldest to newest (the first compared with the coded defaults). A row is a default-route
    // change, and left out, when it changed the route and neither the grace nor the largest gift.
    let graceDays = GIVING_SETTINGS_DEFAULTS.graceDays;
    let maxGiftMinor = GIVING_SETTINGS_DEFAULTS.maxGiftMinor;
    let route = GIVING_DEFAULT_ROUTE as string;
    const changes: GivingSettingsHistoryRow[] = [];
    for (const { defaultRoute, ...row } of [...rows].reverse()) {
      const sameValues =
        row.graceDays === graceDays && row.maxGiftMinor === maxGiftMinor;
      if (!(sameValues && defaultRoute !== route)) changes.push(row);
      graceDays = row.graceDays;
      maxGiftMinor = row.maxGiftMinor;
      route = defaultRoute;
    }
    return changes.reverse().slice(0, limit);
  });
}

/**
 * Staff change the grace days and the largest gift (`fees.manage`, a fresh code and a reason at the
 * route). In force from `now`; audited as `giving_settings.change` in the same transaction. Not a
 * serious action: neither moves money (plan Task 16). The largest gift is a whole-naira amount at
 * least the platform minimum, or null for none.
 */
export function setGivingSettings(
  db: Database,
  input: {
    graceDays: number;
    maxGiftMinor: bigint | null;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<void> {
  return guarded(async () => {
    const reason = input.reason.trim();
    if (
      !Number.isInteger(input.graceDays) ||
      input.graceDays < GIVING_GRACE_DAYS_MIN ||
      input.graceDays > GIVING_GRACE_DAYS_MAX ||
      reason.length === 0
    )
      throw new OperationError('INVALID_INPUT');
    if (
      input.maxGiftMinor !== null &&
      (input.maxGiftMinor < CURRENT_FEE_POLICY.minTipMinor ||
        input.maxGiftMinor % 100n !== 0n)
    )
      throw new OperationError('GIVING_MAX_GIFT_INVALID');
    const now = input.now ?? new Date();
    await db.transaction(async (tx) => {
      // TODO(O1): the documents aren't a staff setting yet (G-R41); keep what is in force.
      const documents = await givingRequiredDocuments(tx, now);
      const inForce = await rowInForce(tx, now);
      const id = newId();
      await tx.insert(givingSettings).values({
        id,
        graceDays: input.graceDays,
        maxGiftMinor: input.maxGiftMinor,
        requiredDocuments: documents,
        defaultRoute: routeOf(inForce?.defaultRoute ?? GIVING_DEFAULT_ROUTE),
        effectiveFrom: now,
        setBy: input.staffUserId,
        reason,
        createdAt: now,
      });
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving_settings.change',
        permission: 'fees.manage',
        subjectType: 'giving_settings',
        subjectId: id,
        reason,
        now,
      });
    });
  });
}

/**
 * Staff set the route a new organisation starts on (P2-2; `giving.route`, a fresh code and a reason
 * at the route). A new append-only row that carries the grace days, the largest gift and the
 * documents forward; audited as `giving_settings.default_route` in the same transaction. Not a
 * serious action (S13): it moves no money and changes no existing organisation.
 */
export function setGivingDefaultRoute(
  db: Database,
  input: {
    route: GivingRoute;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<void> {
  return guarded(async () => {
    const reason = input.reason.trim();
    if (!(GIVING_ROUTES as readonly string[]).includes(input.route) || !reason)
      throw new OperationError('INVALID_INPUT');
    const now = input.now ?? new Date();
    await db.transaction(async (tx) => {
      const inForce = await givingSettingsInForce(tx, now);
      const documents = await givingRequiredDocuments(tx, now);
      const id = newId();
      await tx.insert(givingSettings).values({
        id,
        graceDays: inForce.graceDays,
        maxGiftMinor: inForce.maxGiftMinor,
        requiredDocuments: documents,
        defaultRoute: input.route,
        effectiveFrom: now,
        setBy: input.staffUserId,
        reason,
        createdAt: now,
      });
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving_settings.default_route',
        permission: 'giving.route',
        subjectType: 'giving_settings',
        subjectId: id,
        reason,
        now,
      });
    });
  });
}

/**
 * The default route's changes, newest first: only the rows that changed the route (a grace or
 * largest-gift change that left it alone is not shown here).
 */
export function givingDefaultRouteHistory(
  db: Database | Tx,
  limit = 50,
): Promise<
  {
    route: GivingRoute;
    effectiveFrom: Date;
    reason: string;
    setBy: string | null;
  }[]
> {
  return guarded(async () => {
    const rows = await db
      .select({
        defaultRoute: givingSettings.defaultRoute,
        effectiveFrom: givingSettings.effectiveFrom,
        setBy: givingSettings.setBy,
        reason: givingSettings.reason,
      })
      .from(givingSettings)
      .orderBy(
        desc(givingSettings.effectiveFrom),
        desc(givingSettings.createdAt),
      );
    // Oldest to newest, a row counts when its route differs from the one before (the first, from the
    // coded default).
    const changes: {
      route: GivingRoute;
      effectiveFrom: Date;
      reason: string;
      setBy: string | null;
    }[] = [];
    let before: GivingRoute = GIVING_DEFAULT_ROUTE;
    for (const row of [...rows].reverse()) {
      const route = routeOf(row.defaultRoute);
      if (route !== before)
        changes.push({
          route,
          effectiveFrom: row.effectiveFrom,
          reason: row.reason,
          setBy: row.setBy,
        });
      before = route;
    }
    return changes.reverse().slice(0, limit);
  });
}
