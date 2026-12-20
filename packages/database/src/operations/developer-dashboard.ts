import type {
  ApiKeyKind,
  ApiKeyMode,
  DeveloperOverview,
  RequestLogPage,
  RequestLogStatusClass,
  RequestLogSummary,
  RequestLogWindow,
} from '@tipme/contracts';
import { and, desc, eq, gte, isNull, lt, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  apiCheckouts,
  apiKeys,
  apiRequestLog,
  oauthApps,
  oauthGrants,
  webhookEndpoints,
} from '../schema.js';
import { liveKeysHeld } from './api-keys.js';
import { hasLiveApiKey } from './api-reads.js';
import { hasPaidTestCheckout } from './developer-test.js';

/*
 * The developer dashboard's reads (public API step 6a; boards D1, D4 and D5 in artifact
 * WuaZC9HXBo6ezBisVDKGG3). Every read is the signed-in account's own rows, in the mode asked.
 */

const DAY_MS = 86_400_000;
/** The request log keeps 30 days (request-log.service.ts). */
const LOG_DAYS = 30;

const any = async (query: Promise<unknown[]>): Promise<boolean> =>
  (await query).length > 0;

/** Board D1: which modes are open (passed in) and the five getting-started steps from real data. */
export async function developerOverview(
  db: Database,
  userId: string,
  modes: Record<ApiKeyMode, boolean>,
  now = new Date(),
): Promise<Omit<DeveloperOverview, 'oauthApps'>> {
  const testKeys = and(eq(apiKeys.userId, userId), eq(apiKeys.mode, 'test'));
  const [testKey, testCall, testCheckoutPaid, testEndpoint, liveKey] =
    await Promise.all([
      any(db.select({ id: apiKeys.id }).from(apiKeys).where(testKeys).limit(1)),
      // Last use outlives the 30-day log, so the step never unticks itself.
      any(
        db
          .select({ id: apiKeys.id })
          .from(apiKeys)
          .where(and(testKeys, sql`${apiKeys.lastUsedAt} IS NOT NULL`))
          .limit(1),
      ),
      hasPaidTestCheckout(db, userId),
      any(
        db
          .select({ id: webhookEndpoints.id })
          .from(webhookEndpoints)
          .where(
            and(
              eq(webhookEndpoints.userId, userId),
              eq(webhookEndpoints.mode, 'test'),
              isNull(webhookEndpoints.deletedAt),
              // An app's own endpoint (step 8) isn't one of the account's.
              isNull(webhookEndpoints.appId),
            ),
          )
          .limit(1),
      ),
      hasLiveApiKey(db, userId, now),
    ]);
  return {
    modes,
    steps: { testKey, testCall, testCheckoutPaid, testEndpoint, liveKey },
  };
}

/**
 * Where a window starts: `today` at the start of the UTC day (1:00 am Lagos), the day the daily limit
 * and board D5 count (review of #542, M1); or 7 or 30 days back.
 */
export function requestLogWindowStart(
  window: RequestLogWindow,
  now = new Date(),
): Date {
  if (window === '7d') return new Date(now.getTime() - 7 * DAY_MS);
  if (window === '30d') return new Date(now.getTime() - LOG_DAYS * DAY_MS);
  return new Date(now.getTime() - (now.getTime() % DAY_MS));
}

const STATUS_RANGES: Record<RequestLogStatusClass, [number, number]> = {
  '2xx': [200, 300],
  '4xx': [400, 500],
  '5xx': [500, 600],
};

export interface ApiRequestFilters {
  mode: ApiKeyMode;
  window: RequestLogWindow;
  limit: number;
  /** A `key_…` id; a key that isn't the account's matches nothing. */
  key?: string;
  status?: RequestLogStatusClass;
  route?: string;
  requestId?: string;
  cursor?: string;
}

/** A page's last row as the next page's cursor: its time in microseconds since 1970, and its id. */
const CURSOR = /^(\d{1,17})_(\d{1,18})$/;

/**
 * Board D4: the account's calls in one mode, newest first, by pages of `limit`, ordered by (at, id)
 * as the log's index is (review of #542, I3), so a page reads only its own rows. The cursor carries
 * the last row's time to the microsecond and its id, so rows at the same moment are neither skipped
 * nor repeated.
 */
export async function listApiRequests(
  db: Database,
  userId: string,
  filters: ApiRequestFilters,
  now = new Date(),
): Promise<RequestLogPage> {
  const conditions: (SQL | undefined)[] = [
    eq(apiRequestLog.userId, userId),
    eq(apiRequestLog.mode, filters.mode),
    gte(apiRequestLog.at, requestLogWindowStart(filters.window, now)),
  ];
  if (filters.key) conditions.push(eq(apiKeys.publicId, filters.key));
  if (filters.status) {
    const [from, to] = STATUS_RANGES[filters.status];
    conditions.push(
      gte(apiRequestLog.status, from),
      lt(apiRequestLog.status, to),
    );
  }
  if (filters.route) conditions.push(eq(apiRequestLog.route, filters.route));
  if (filters.requestId)
    conditions.push(eq(apiRequestLog.requestId, filters.requestId));
  const cursor = filters.cursor ? CURSOR.exec(filters.cursor) : null;
  if (cursor)
    conditions.push(
      sql`(${apiRequestLog.at}, ${apiRequestLog.id}) <
        (timestamptz 'epoch' + ${cursor[1]}::bigint * interval '1 microsecond', ${cursor[2]}::bigint)`,
    );
  const rows = await db
    .select({
      id: apiRequestLog.id,
      atMicros: sql<string>`(extract(epoch from ${apiRequestLog.at}) * 1000000)::bigint::text`,
      at: apiRequestLog.at,
      method: apiRequestLog.method,
      route: apiRequestLog.route,
      status: apiRequestLog.status,
      requestId: apiRequestLog.requestId,
      durationMs: apiRequestLog.durationMs,
      keyId: apiKeys.publicId,
      keyName: apiKeys.name,
      keyKind: apiKeys.kind,
      keyLast4: apiKeys.last4,
      appClientId: oauthApps.clientId,
      appName: oauthApps.name,
    })
    .from(apiRequestLog)
    // A key's call, or (step 8) an OAuth app's: its client id and name where the key would show.
    .leftJoin(apiKeys, eq(apiKeys.id, apiRequestLog.keyId))
    .leftJoin(oauthGrants, eq(oauthGrants.id, apiRequestLog.grantId))
    .leftJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .where(and(...conditions))
    .orderBy(desc(apiRequestLog.at), desc(apiRequestLog.id))
    .limit(filters.limit + 1);
  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];
  return {
    requests: page.map((row) => ({
      at: row.at.toISOString(),
      method: row.method,
      route: row.route,
      status: row.status,
      requestId: row.requestId,
      durationMs: row.durationMs,
      key:
        row.keyId !== null
          ? {
              id: row.keyId,
              name: row.keyName!,
              kind: row.keyKind as ApiKeyKind,
              last4: row.keyLast4!,
            }
          : null,
      app:
        row.appClientId !== null
          ? { id: row.appClientId, name: row.appName! }
          : null,
    })),
    nextCursor:
      rows.length > filters.limit && last
        ? `${last.atMicros}_${last.id}`
        : null,
  };
}

/** Board D4's stamps: the last 30 days' calls, refusals (4xx) and TipMe errors (5xx) in one mode. */
export async function apiRequestSummary(
  db: Database,
  userId: string,
  mode: ApiKeyMode,
  now = new Date(),
): Promise<RequestLogSummary> {
  const [row] = await db
    .select({
      calls: sql<number>`count(*)::int`,
      refused: sql<number>`count(*) FILTER (WHERE ${apiRequestLog.status} BETWEEN 400 AND 499)::int`,
      errors: sql<number>`count(*) FILTER (WHERE ${apiRequestLog.status} >= 500)::int`,
    })
    .from(apiRequestLog)
    .where(
      and(
        eq(apiRequestLog.userId, userId),
        eq(apiRequestLog.mode, mode),
        gte(apiRequestLog.at, new Date(now.getTime() - LOG_DAYS * DAY_MS)),
      ),
    );
  return {
    calls: row?.calls ?? 0,
    refused: row?.refused ?? 0,
    errors: row?.errors ?? 0,
  };
}

export interface DeveloperUsageCounts {
  liveSecretKeys: number;
  livePublishableKeys: number;
  webhookEndpoints: number;
  checkoutsThisHour: number;
  monthCalls: number;
}

/** Board D5's counts kept in Postgres (the per-minute and per-day calls are in Redis). */
export async function developerUsageCounts(
  db: Database,
  userId: string,
  mode: ApiKeyMode,
  now = new Date(),
): Promise<DeveloperUsageCounts> {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const [liveSecretKeys, livePublishableKeys, endpoints, hour, month] =
    await Promise.all([
      liveKeysHeld(db, userId, 'secret'),
      liveKeysHeld(db, userId, 'publishable'),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(webhookEndpoints)
        .where(
          and(
            eq(webhookEndpoints.userId, userId),
            eq(webhookEndpoints.mode, mode),
            isNull(webhookEndpoints.deletedAt),
            isNull(webhookEndpoints.appId),
          ),
        ),
      // The account's live checkouts this hour, as the checkouts_per_hour limit counts them.
      mode === 'live'
        ? db
            .select({ n: sql<number>`count(*)::int` })
            .from(apiCheckouts)
            .where(
              and(
                eq(apiCheckouts.userId, userId),
                gte(
                  apiCheckouts.createdAt,
                  new Date(now.getTime() - 3_600_000),
                ),
              ),
            )
        : Promise.resolve([]),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(apiRequestLog)
        .where(
          and(
            eq(apiRequestLog.userId, userId),
            eq(apiRequestLog.mode, mode),
            gte(apiRequestLog.at, monthStart),
          ),
        ),
    ]);
  return {
    liveSecretKeys,
    livePublishableKeys,
    webhookEndpoints: endpoints[0]?.n ?? 0,
    checkoutsThisHour: hour[0]?.n ?? 0,
    monthCalls: month[0]?.n ?? 0,
  };
}
