import { hkdfSync, randomBytes } from 'node:crypto';
import {
  base62,
  TEST_MODE_WEBHOOK_ENDPOINTS,
  WEBHOOK_ALL_EVENTS,
  WEBHOOK_DISABLE_AFTER_MS,
  WEBHOOK_LOG_DAYS,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_RESPONSE_KEEP_BYTES,
  WEBHOOK_RETRY_DELAYS_MS,
  WEBHOOK_SECRET_OVERLAP_MS,
  WEBHOOK_SECRET_PREFIX,
  WEBHOOK_TEST_EVENT_TYPE,
  WEBHOOK_TEST_EVENTS_PER_DAY,
  webhookUrlShapeProblem,
  type ApiKeyMode,
  type PublicApiScope,
  type WebhookDeliveryError,
  type WebhookDeliveryStatus,
  type WebhookDeliveryView,
  type WebhookEndpointView,
} from '@tipme/contracts';
import { and, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiCheckouts,
  apiEvents,
  devTestEvents,
  oauthApps,
  oauthGrants,
  users,
  webhookDeliveries,
  webhookEndpoints,
  webhookTestSends,
} from '../schema.js';
import {
  renderLiveEvents,
  renderTestEvents,
  webhookPingEvent,
} from './api-event-views.js';
import {
  developerLimits,
  developerPlanOf,
  withLiveKeyCode,
  type LiveKeyConfirm,
} from './api-keys.js';
import { OperationError } from './errors.js';
import { testCheckoutGrants } from './developer-test.js';
import { newId } from './ids.js';
import { accountPublicId } from './oauth-apps.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { openSecret, sealSecret } from './secret-box.js';
import { webhookHostProblem } from './webhook-address.js';

/*
 * Outgoing webhooks (public API step 5; spec 2026-12-16-public-api-design, "Webhooks (outgoing,
 * new)"). The event tables are the outbox: each event row is written in the same transaction as the
 * change it describes (`dev_test_events` for test mode, `api_events` for live). The webhook job fans
 * each new event out to one delivery per matching endpoint, its body the event with its object (the
 * shared view in api-event-views.ts), then sends due deliveries. A type a later step records is
 * delivered with no change here, as long as its object is a tip, payout or checkout. Test endpoints read only the test table and live endpoints only the
 * live one: the mode picks the table, and every delivery carries its endpoint's mode.
 */

const DAY_MS = 24 * 3_600_000;
/** After this long since it was made or resent, a delivery is not tried again (a stalled worker). */
const DELIVERY_MAX_AGE_MS =
  WEBHOOK_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0) + DAY_MS;

const EVENT_TABLES = { test: devTestEvents, live: apiEvents } as const;

/** How long a claim holds a delivery; the worker claims with this lease, and Resend honours it. */
export const WEBHOOK_LEASE_MS = 5 * 60_000;

/** Failures further apart than the longest retry delay (plus slack) are separate failing spells. */
const FAILING_SPELL_GAP_MS = Math.max(...WEBHOOK_RETRY_DELAYS_MS) + 3_600_000;

const publicIdOf = (prefix: 'we' | 'whd'): string =>
  `${prefix}_${base62(randomBytes(18)).slice(-24)}`;

const newSecret = (): string =>
  `${WEBHOOK_SECRET_PREFIX}${base62(randomBytes(32))}`;

/** Its own key, derived from the sealing key, as bank names have theirs. */
const secretKey = (sealing: MailSealing) =>
  Buffer.from(
    hkdfSync('sha256', sealing.key, '', 'webhook-signing-secret', 32),
  );

const endpointColumns = {
  uuid: webhookEndpoints.id,
  publicId: webhookEndpoints.publicId,
  mode: webhookEndpoints.mode,
  url: webhookEndpoints.url,
  events: webhookEndpoints.events,
  description: webhookEndpoints.description,
  enabled: webhookEndpoints.enabled,
  disabledReason: webhookEndpoints.disabledReason,
  disabledAt: webhookEndpoints.disabledAt,
  secretLast4: webhookEndpoints.secretLast4,
  previousSecretUntil: webhookEndpoints.previousSecretUntil,
  createdAt: webhookEndpoints.createdAt,
};
interface EndpointRow {
  uuid: string;
  publicId: string;
  mode: string;
  url: string;
  events: string[];
  description: string | null;
  enabled: boolean;
  disabledReason: string | null;
  disabledAt: Date | null;
  secretLast4: string | null;
  previousSecretUntil: Date | null;
  createdAt: Date;
}

function endpointView(row: EndpointRow, now = new Date()): WebhookEndpointView {
  return {
    id: row.publicId,
    mode: row.mode as ApiKeyMode,
    url: row.url,
    events: row.events,
    description: row.description,
    enabled: row.enabled,
    disabledReason: row.disabledReason as WebhookEndpointView['disabledReason'],
    // Only while off: the release before migration 0172 turns an endpoint on without clearing it.
    disabledAt:
      !row.enabled && row.disabledAt ? row.disabledAt.toISOString() : null,
    secretLast4: row.secretLast4,
    previousSecretUntil:
      row.previousSecretUntil && row.previousSecretUntil > now
        ? row.previousSecretUntil.toISOString()
        : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The store's own check of a URL: https and no local host or private literal (no DNS here). */
function assertStorableUrl(url: string): void {
  if (webhookUrlShapeProblem(url) || webhookHostProblem(new URL(url).hostname))
    throw new OperationError('INVALID_INPUT', 'url');
}

function assertEvents(events: string[]): void {
  if (events.length < 1 || events.length > 20)
    throw new OperationError('INVALID_INPUT', 'events');
}

// An OAuth app's endpoint (step 8) belongs to the app: never listed, counted or changed as the
// owner's own (its app_id is set).
const ownEndpoint = (userId: string, publicId: string) =>
  and(
    eq(webhookEndpoints.userId, userId),
    eq(webhookEndpoints.publicId, publicId),
    isNull(webhookEndpoints.deletedAt),
    isNull(webhookEndpoints.appId),
  );

/** How many endpoints the account may have in this mode. */
async function endpointLimit(
  tx: Tx,
  userId: string,
  mode: ApiKeyMode,
): Promise<number> {
  if (mode === 'test') return TEST_MODE_WEBHOOK_ENDPOINTS;
  const limits = await developerLimits(tx, await developerPlanOf(tx, userId));
  return limits.webhook_endpoints;
}

/**
 * Runs `work` with a live key's gates when `confirm` is given: the hold after an email change, the
 * emailed code, and the notice, which names the address's host only.
 */
const gatedLive = <T>(
  db: Database,
  input: {
    userId: string;
    confirm: LiveKeyConfirm | undefined;
    now?: Date;
    how: 'webhook_made' | 'webhook_moved' | 'webhook_rolled';
    url: string;
    last4: string;
  },
  work: (tx: Tx) => Promise<T>,
): Promise<T> => {
  if (!input.confirm) return db.transaction(work);
  const host = new URL(input.url).hostname;
  return withLiveKeyCode(
    db,
    {
      userId: input.userId,
      confirm: input.confirm,
      now: input.now ?? new Date(),
      notice: {
        name: host.slice(0, 60),
        host,
        last4: input.last4,
        how: input.how,
        dedupe: `${input.how}:${newId()}`,
      },
    },
    work,
  );
};

export interface CreateWebhookEndpointInput {
  userId: string;
  mode: ApiKeyMode;
  /** Checked for its address (DNS) by the caller first; the store checks its shape and host again. */
  url: string;
  events: string[];
  description?: string | null;
  /** The dashboard's emailed code, which the API asks for on a live endpoint. */
  confirm?: LiveKeyConfirm;
  now?: Date;
}

/** Makes an endpoint and returns its signing secret, this once. A full account keeps its code. */
export async function createWebhookEndpoint(
  db: Database,
  sealing: MailSealing,
  input: CreateWebhookEndpointInput,
): Promise<{ endpoint: WebhookEndpointView; secret: string }> {
  assertStorableUrl(input.url);
  assertEvents(input.events);
  // Stamped by the database clock unless a time is given (tests), so fan-out's "made before the
  // event" doesn't depend on this host's clock.
  const now = input.now ?? sql`now()`;
  const secret = newSecret();
  const gate = {
    userId: input.userId,
    confirm: input.confirm,
    now: input.now,
    how: 'webhook_made' as const,
    url: input.url,
    last4: secret.slice(-4),
  };
  const row = await gatedLive(db, gate, async (tx) => {
    // One account's creates in a mode go one at a time, so two can't both slip under the limit.
    await lockAccountWebhooks(tx, input.userId, input.mode);
    const [{ count }] = (await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.userId, input.userId),
          eq(webhookEndpoints.mode, input.mode),
          isNull(webhookEndpoints.deletedAt),
          isNull(webhookEndpoints.appId),
        ),
      )) as [{ count: number }];
    if (count >= (await endpointLimit(tx, input.userId, input.mode)))
      throw new OperationError('WEBHOOK_ENDPOINT_LIMIT');
    const [made] = await tx
      .insert(webhookEndpoints)
      .values({
        id: newId(),
        publicId: publicIdOf('we'),
        userId: input.userId,
        mode: input.mode,
        url: input.url,
        events: [...input.events],
        description: input.description ?? null,
        secretSealed: sealSecret(secretKey(sealing), secret),
        secretLast4: secret.slice(-4),
        createdAt: now,
        updatedAt: now,
      })
      .returning(endpointColumns);
    return made!;
  });
  return { endpoint: endpointView(row), secret };
}

/**
 * The account's endpoints in a mode, oldest first. Never a secret. With the sealing key, an endpoint
 * whose secret's last 4 isn't stored (made before migration 0172, or rolled by the release before
 * it) has its sealed secret opened once and its last 4 stored; only if the secret is still the one
 * opened, so a roll in between isn't overwritten.
 */
export async function listWebhookEndpoints(
  db: Database,
  userId: string,
  mode: ApiKeyMode,
  sealing?: MailSealing,
): Promise<WebhookEndpointView[]> {
  const rows = await db
    .select({ ...endpointColumns, secretSealed: webhookEndpoints.secretSealed })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.userId, userId),
        eq(webhookEndpoints.mode, mode),
        isNull(webhookEndpoints.deletedAt),
        isNull(webhookEndpoints.appId),
      ),
    )
    .orderBy(webhookEndpoints.createdAt, webhookEndpoints.id);
  const views: WebhookEndpointView[] = [];
  for (const { secretSealed, ...row } of rows) {
    if (sealing && row.secretLast4 === null && secretSealed)
      row.secretLast4 = await fillWebhookSecretLast4(
        db,
        sealing,
        row.uuid,
        secretSealed,
      );
    views.push(endpointView(row));
  }
  return views;
}

/**
 * Opens `sealed` (the secret a list read) and stores its last 4, only while the row still holds
 * that secret and no last 4: a roll in between (the release before 0172 leaves it null) is never
 * given the old secret's. Returns what was stored, or null (changed meanwhile, or a secret this key
 * can't open: the list still answers, with no last 4).
 */
export async function fillWebhookSecretLast4(
  db: Database,
  sealing: MailSealing,
  endpointUuid: string,
  sealed: string,
): Promise<string | null> {
  let last4: string;
  try {
    last4 = openSecret(secretKey(sealing), sealed).slice(-4);
  } catch {
    return null;
  }
  const written = await db
    .update(webhookEndpoints)
    .set({ secretLast4: last4 })
    .where(
      and(
        eq(webhookEndpoints.id, endpointUuid),
        eq(webhookEndpoints.secretSealed, sealed),
        isNull(webhookEndpoints.secretLast4),
      ),
    )
    .returning({ id: webhookEndpoints.id });
  return written.length ? last4 : null;
}

/** One of the account's endpoints, or null. */
export async function findWebhookEndpoint(
  db: Database,
  userId: string,
  publicId: string,
): Promise<WebhookEndpointView | null> {
  const [row] = await db
    .select(endpointColumns)
    .from(webhookEndpoints)
    .where(ownEndpoint(userId, publicId));
  return row ? endpointView(row) : null;
}

export async function lockAccountWebhooks(
  tx: Tx,
  userId: string,
  mode: ApiKeyMode,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`webhook_endpoints:${userId}:${mode}`}, 0))`,
  );
}

/** Fails an endpoint's waiting deliveries (it was turned off or deleted). */
export async function failPending(tx: Tx, endpointUuid: string): Promise<void> {
  await tx
    .update(webhookDeliveries)
    .set({
      status: 'failed',
      nextAttemptAt: null,
      lastError: sql`coalesce(${webhookDeliveries.lastError}, 'endpoint_disabled')`,
    })
    .where(
      and(
        eq(webhookDeliveries.endpointId, endpointUuid),
        eq(webhookDeliveries.status, 'pending'),
      ),
    );
}

/**
 * Fails the waiting deliveries of app endpoints (fix round 1): of one app when it is suspended (M-5),
 * or of every app while the `oauth_apps` switch is off (I-2). `stoppedOwners` (fix round 2, N-2):
 * only those of apps whose owner's account is suspended or deleted. Returns how many.
 */
export async function failAppDeliveries(
  db: Database | Tx,
  {
    appUuid,
    stoppedOwners = false,
  }: { appUuid?: string; stoppedOwners?: boolean } = {},
): Promise<number> {
  const failed = await db.execute<{ id: string }>(sql`
    UPDATE ${webhookDeliveries} AS d
       SET status = 'failed', next_attempt_at = NULL,
           last_error = coalesce(d.last_error, 'endpoint_disabled')
      FROM ${webhookEndpoints} AS e
     WHERE e.id = d.endpoint_id AND d.status = 'pending' AND e.app_id IS NOT NULL
       ${appUuid ? sql`AND e.app_id = ${appUuid}` : sql``}
       ${
         stoppedOwners
           ? sql`AND NOT EXISTS (SELECT 1 FROM ${oauthApps} a JOIN ${users} u ON u.id = a.owner_user_id
                  WHERE a.id = e.app_id AND u.status = 'active' AND u.deleted_at IS NULL)`
           : sql``
       }
    RETURNING d.id`);
  return failed.rows.length;
}

export interface WebhookEndpointPatch {
  url?: string;
  events?: string[];
  description?: string;
  enabled?: boolean;
}

/**
 * Changes an endpoint. A live one's new address comes with `confirm`. Turning it on clears TipMe's "failing" mark and its failure clock; turning it
 * off fails what waits for it (events while it is off are not queued for it).
 */
export async function updateWebhookEndpoint(
  db: Database,
  userId: string,
  publicId: string,
  patch: WebhookEndpointPatch,
  now = new Date(),
  confirm?: LiveKeyConfirm,
): Promise<WebhookEndpointView> {
  if (patch.url !== undefined) assertStorableUrl(patch.url);
  if (patch.events !== undefined) assertEvents(patch.events);
  const gate = {
    userId,
    confirm: patch.url === undefined ? undefined : confirm,
    now,
    how: 'webhook_moved' as const,
    url: patch.url ?? '',
    last4: publicId.slice(-4),
  };
  return gatedLive(db, gate, async (tx) => {
    const [row] = await tx
      .update(webhookEndpoints)
      .set({
        ...(patch.url !== undefined ? { url: patch.url } : {}),
        ...(patch.events !== undefined ? { events: [...patch.events] } : {}),
        ...(patch.description !== undefined
          ? { description: patch.description || null }
          : {}),
        ...(patch.enabled === true
          ? {
              enabled: true,
              disabledReason: null,
              failingSince: null,
              disabledAt: null,
            }
          : patch.enabled === false
            ? {
                enabled: false,
                disabledReason: null,
                // Turning off what is already off keeps the moment it went off.
                disabledAt: sql`CASE WHEN ${webhookEndpoints.enabled} OR ${webhookEndpoints.disabledAt} IS NULL THEN ${now}::timestamptz ELSE ${webhookEndpoints.disabledAt} END`,
              }
            : {}),
        updatedAt: now,
      })
      .where(ownEndpoint(userId, publicId))
      .returning(endpointColumns);
    if (!row) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
    if (patch.enabled === false) await failPending(tx, row.uuid);
    return endpointView(row, now);
  });
}

/** Deletes an endpoint: it gets nothing more, its secret is wiped, its log stays its 30 days. */
export async function deleteWebhookEndpoint(
  db: Database,
  userId: string,
  publicId: string,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(webhookEndpoints)
      .set({
        deletedAt: now,
        enabled: false,
        secretSealed: null,
        previousSecretSealed: null,
        previousSecretUntil: null,
        updatedAt: now,
      })
      .where(ownEndpoint(userId, publicId))
      .returning({ uuid: webhookEndpoints.id });
    if (!row) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
    await failPending(tx, row.uuid);
  });
}

/**
 * A new signing secret, returned this once. The old one keeps signing (a second `v1`) for 24 hours,
 * so receivers can switch without missing a delivery. Rolling again within the overlap drops the
 * oldest.
 */
export async function rollWebhookSecret(
  db: Database,
  sealing: MailSealing,
  userId: string,
  publicId: string,
  now = new Date(),
  confirm?: LiveKeyConfirm,
): Promise<{ endpoint: WebhookEndpointView; secret: string }> {
  const secret = newSecret();
  const current = await findWebhookEndpoint(db, userId, publicId);
  if (!current) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
  const gate = {
    userId,
    confirm,
    now,
    how: 'webhook_rolled' as const,
    url: current.url,
    last4: secret.slice(-4),
  };
  const [row] = await gatedLive(db, gate, (tx) =>
    tx
      .update(webhookEndpoints)
      .set({
        previousSecretSealed: sql`${webhookEndpoints.secretSealed}`,
        previousSecretUntil: new Date(
          now.getTime() + WEBHOOK_SECRET_OVERLAP_MS,
        ),
        secretSealed: sealSecret(secretKey(sealing), secret),
        secretLast4: secret.slice(-4),
        updatedAt: now,
      })
      .where(ownEndpoint(userId, publicId))
      .returning(endpointColumns),
  );
  if (!row) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
  return { endpoint: endpointView(row, now), secret };
}

/**
 * What each delivery sends, rendered once here at fan-out: the event exactly as `GET /v1/events/{id}`
 * shows it to a key without `tips.messages:read` (owner, 18 Dec 2026), its object as it stands now.
 * Stored as it is, so the bytes signed, sent, retried and resent never change: a retry days later
 * still carries the status when the event was sent. No message, email or phone is ever in it. By
 * event public id; an event whose object is gone has none.
 */
async function eventBodies(
  tx: Tx,
  mode: ApiKeyMode,
  events: {
    uuid: string;
    publicId: string;
    userId: string;
    type: string;
    objectId: string;
    createdAt: Date;
  }[],
  webOrigin: string,
): Promise<Map<string, string>> {
  const bodies = new Map<string, string>();
  if (events.length === 0) return bodies;
  // Live events link to their object; test events name it by its public id.
  const links =
    mode === 'live'
      ? new Map(
          (
            await tx
              .select({
                id: apiEvents.id,
                tipId: apiEvents.tipId,
                payoutId: apiEvents.payoutId,
                checkoutId: apiEvents.checkoutId,
              })
              .from(apiEvents)
              .where(
                inArray(
                  apiEvents.id,
                  events.map((event) => event.uuid),
                ),
              )
          ).map((link) => [link.id, link]),
        )
      : null;
  const options = { withMessages: false, webOrigin };
  for (const userId of new Set(events.map((event) => event.userId))) {
    const own = events.filter((event) => event.userId === userId);
    const views = links
      ? await renderLiveEvents(
          tx,
          userId,
          own.map((event) => ({
            ...event,
            tipId: links.get(event.uuid)?.tipId ?? null,
            payoutId: links.get(event.uuid)?.payoutId ?? null,
            checkoutId: links.get(event.uuid)?.checkoutId ?? null,
          })),
          options,
        )
      : await renderTestEvents(tx, userId, own, options);
    views.forEach((view, index) => {
      if (view) bodies.set(own[index]!.publicId, JSON.stringify(view));
    });
  }
  return bodies;
}

const wants = (events: string[], type: string) =>
  events.includes(WEBHOOK_ALL_EVENTS) || events.includes(type);

/** The scope an app's grant needs to be sent an event of this type (decision 16), or null for none. */
export function appEventScope(type: string): PublicApiScope | null {
  if (type.startsWith('tip.')) return 'tips:read';
  if (type.startsWith('payout.')) return 'payouts:read';
  if (type.startsWith('checkout.')) return 'checkouts:write';
  return null;
}

/**
 * Per event (by its internal id), the app endpoints to send it to: an active grant of the event's
 * account in this mode, made before the event, of an app that isn't deleted or suspended (and, live,
 * reviewed unless the account is its owner's), with an enabled endpoint of this mode made before the
 * event, and the scope the event needs. A checkout's events go only to the app whose grant made it.
 */
async function appTargets(
  tx: Tx,
  mode: ApiKeyMode,
  events: {
    id: string;
    userId: string;
    type: string;
    objectId: string;
    createdAt: Date;
  }[],
): Promise<Map<string, string[]>> {
  const targets = new Map<string, string[]>();
  const accounts = [...new Set(events.map((event) => event.userId))];
  if (accounts.length === 0) return targets;
  const grants = await tx
    .select({
      grantId: oauthGrants.id,
      userId: oauthGrants.userId,
      scopes: oauthGrants.scopes,
      grantMadeAt: oauthGrants.createdAt,
      ownerUserId: oauthApps.ownerUserId,
      reviewState: oauthApps.reviewState,
      endpointId: webhookEndpoints.id,
      endpointMadeAt: webhookEndpoints.createdAt,
    })
    .from(oauthGrants)
    .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .innerJoin(
      webhookEndpoints,
      and(
        eq(webhookEndpoints.appId, oauthApps.id),
        eq(webhookEndpoints.mode, mode),
        eq(webhookEndpoints.enabled, true),
        isNull(webhookEndpoints.deletedAt),
      ),
    )
    .where(
      and(
        eq(oauthGrants.mode, mode),
        isNull(oauthGrants.revokedAt),
        isNull(oauthApps.deletedAt),
        ne(oauthApps.reviewState, 'suspended'),
        // An app whose owner's account stopped stops (fix round 1, M-8).
        sql`EXISTS (SELECT 1 FROM ${users} AS app_owner WHERE app_owner.id = ${oauthApps.ownerUserId}
          AND app_owner.status = 'active' AND app_owner.deleted_at IS NULL)`,
        inArray(oauthGrants.userId, accounts),
      ),
    );
  if (grants.length === 0) return targets;
  // Which grant made each checkout an event is about (a key's checkouts: none).
  const checkoutEvents = events.filter((event) =>
    event.type.startsWith('checkout.'),
  );
  const madeBy = new Map<string, string | null>();
  if (checkoutEvents.length > 0) {
    if (mode === 'live') {
      const rows = await tx
        .select({ eventId: apiEvents.id, grantId: apiCheckouts.grantId })
        .from(apiEvents)
        .innerJoin(apiCheckouts, eq(apiCheckouts.id, apiEvents.checkoutId))
        .where(
          inArray(
            apiEvents.id,
            checkoutEvents.map((event) => event.id),
          ),
        );
      for (const row of rows) madeBy.set(row.eventId, row.grantId);
    } else {
      // Test checkouts are read by the test mode operations (developer-test.ts).
      const byCheckout = await testCheckoutGrants(
        tx,
        checkoutEvents.map((event) => event.objectId),
      );
      for (const event of checkoutEvents)
        madeBy.set(event.id, byCheckout.get(event.objectId) ?? null);
    }
  }
  for (const event of events) {
    const scope = appEventScope(event.type);
    if (!scope) continue;
    const to = grants
      .filter(
        (grant) =>
          grant.userId === event.userId &&
          grant.grantMadeAt <= event.createdAt &&
          grant.endpointMadeAt <= event.createdAt &&
          grant.scopes.includes(scope) &&
          (mode === 'test' ||
            grant.reviewState === 'reviewed' ||
            grant.userId === grant.ownerUserId) &&
          (!event.type.startsWith('checkout.') ||
            madeBy.get(event.id) === grant.grantId),
      )
      .map((grant) => grant.endpointId);
    if (to.length > 0) targets.set(event.id, to);
  }
  return targets;
}

/**
 * The outbox step: events not yet fanned out, oldest first, each becoming one pending delivery per
 * enabled endpoint of the same account and mode that was made before the event and wants its type,
 * its body rendered once (`eventBodies`). An event whose object is gone gets no delivery, as
 * `GET /v1/events` leaves it out; its id is returned in `missing` for the caller to log, and it is
 * marked fanned out all the same. Safe from several workers at once (rows are taken with SKIP LOCKED,
 * deliveries are unique per endpoint and event). Only the modes given are read; the others wait.
 */
export async function fanOutWebhookEvents(
  db: Database,
  {
    modes,
    webOrigin,
    now = new Date(),
    limit = 500,
    apps = true,
  }: {
    modes: readonly ApiKeyMode[];
    /** Where hosted checkouts live: a checkout's `url` in a body. */
    webOrigin: string;
    now?: Date;
    limit?: number;
    /**
     * Whether apps get events (the `oauth_apps` switch; fix round 1, I-2). Off: events fanned out now
     * go to no app endpoint, and are not kept for apps to get later.
     */
    apps?: boolean;
  },
): Promise<{ events: number; deliveries: number; missing: string[] }> {
  const totals = { events: 0, deliveries: 0, missing: [] as string[] };
  for (const mode of modes) {
    const table = EVENT_TABLES[mode];
    const done = await db.transaction(async (tx) => {
      const events = await tx
        .select({
          id: table.id,
          publicId: table.publicId,
          userId: table.userId,
          type: table.type,
          objectId: table.objectId,
          createdAt: table.createdAt,
        })
        .from(table)
        .where(isNull(table.fannedOutAt))
        .orderBy(table.createdAt, table.id)
        .limit(limit)
        .for('update', { skipLocked: true });
      if (events.length === 0)
        return { events: 0, deliveries: 0, missing: [] as string[] };
      const endpoints = await tx
        .select({
          id: webhookEndpoints.id,
          userId: webhookEndpoints.userId,
          events: webhookEndpoints.events,
          createdAt: webhookEndpoints.createdAt,
        })
        .from(webhookEndpoints)
        .where(
          and(
            eq(webhookEndpoints.mode, mode),
            eq(webhookEndpoints.enabled, true),
            isNull(webhookEndpoints.deletedAt),
            isNull(webhookEndpoints.appId),
            inArray(webhookEndpoints.userId, [
              ...new Set(events.map((event) => event.userId)),
            ]),
          ),
        );
      const owners = events.map((event) => ({
        event,
        to: endpoints.filter(
          (endpoint) =>
            endpoint.userId === event.userId &&
            endpoint.createdAt <= event.createdAt &&
            wants(endpoint.events, event.type),
        ),
      }));
      // Step 8: the endpoints of apps the event's account connected, each only for what its grant's
      // scopes would let its token read (decision 16, Review Focus 4). Their bodies gain `account`.
      const forApps = apps
        ? await appTargets(tx, mode, events)
        : new Map<string, string[]>();
      const matching = owners.map(({ event, to }) => ({
        event,
        to,
        apps: forApps.get(event.id) ?? [],
      }));
      // Only events some endpoint wants are rendered.
      const wanted = matching.filter(
        ({ to, apps: forApps }) => to.length > 0 || forApps.length > 0,
      );
      const bodies = await eventBodies(
        tx,
        mode,
        wanted.map(({ event }) => ({ ...event, uuid: event.id })),
        webOrigin,
      );
      const missing = wanted
        .map(({ event }) => event.publicId)
        .filter((publicId) => !bodies.has(publicId));
      const deliveries = matching.flatMap(({ event, to, apps: forApps }) => {
        const body = bodies.get(event.publicId);
        if (body === undefined) return [];
        const row = (endpointId: string, text: string) => ({
          id: newId(),
          publicId: publicIdOf('whd'),
          endpointId,
          mode,
          eventId: event.publicId,
          eventType: event.type,
          body: text,
          status: 'pending',
          windowStartedAt: now,
          nextAttemptAt: now,
          createdAt: now,
        });
        const appBody =
          forApps.length > 0
            ? JSON.stringify({
                ...(JSON.parse(body) as object),
                account: accountPublicId(event.userId),
              })
            : '';
        return [
          ...to.map((endpoint) => row(endpoint.id, body)),
          ...forApps.map((endpointId) => row(endpointId, appBody)),
        ];
      });
      const inserted =
        deliveries.length > 0
          ? await tx
              .insert(webhookDeliveries)
              .values(deliveries)
              .onConflictDoNothing()
              .returning({ id: webhookDeliveries.id })
          : [];
      await tx
        .update(table)
        .set({ fannedOutAt: now })
        .where(
          inArray(
            table.id,
            events.map((event) => event.id),
          ),
        );
      return { events: events.length, deliveries: inserted.length, missing };
    });
    totals.events += done.events;
    totals.deliveries += done.deliveries;
    totals.missing.push(...done.missing);
  }
  return totals;
}

export interface ClaimedWebhookDelivery {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  mode: ApiKeyMode;
  eventId: string;
  url: string;
  body: string;
  /** The current secret first, then the previous one while its overlap lasts. */
  secrets: string[];
  attempts: number;
}

/**
 * Due deliveries of enabled endpoints in the given modes, each held for `leaseMs` (its next try moved
 * on), so two workers never send the same one at once; a worker that dies leaves it due again after
 * the lease.
 */
export async function claimDueWebhookDeliveries(
  db: Database,
  sealing: MailSealing,
  {
    modes,
    now = new Date(),
    limit = 50,
    leaseMs = WEBHOOK_LEASE_MS,
    apps = true,
  }: {
    modes: readonly ApiKeyMode[];
    now?: Date;
    limit?: number;
    leaseMs?: number;
    /** Off (the `oauth_apps` switch; fix round 1, I-2): app endpoints' deliveries aren't sent. */
    apps?: boolean;
  },
): Promise<ClaimedWebhookDelivery[]> {
  if (modes.length === 0) return [];
  // An app whose owner's account was suspended or deleted sends nothing more, even what was queued
  // before (fix round 2, N-2), as a suspended app's queued deliveries stop (M-5).
  if (apps) await failAppDeliveries(db, { stoppedOwners: true });
  const leased = new Date(now.getTime() + leaseMs);
  const claimed = await db.execute<{
    id: string;
    public_id: string;
    mode: ApiKeyMode;
    event_id: string;
    body: string;
    attempts: number;
    url: string;
    secret_sealed: string;
    previous_secret_sealed: string | null;
    previous_secret_until: Date | string | null;
  }>(sql`
    UPDATE ${webhookDeliveries} AS d SET next_attempt_at = ${leased}
    FROM ${webhookEndpoints} AS e
    WHERE e.id = d.endpoint_id AND d.id IN (
      SELECT d2.id FROM ${webhookDeliveries} AS d2
      JOIN ${webhookEndpoints} AS e2 ON e2.id = d2.endpoint_id
      WHERE d2.status = 'pending' AND d2.next_attempt_at <= ${now}
        AND d2.mode IN (${sql.join(
          modes.map((mode) => sql`${mode}`),
          sql`, `,
        )})
        AND e2.enabled AND e2.deleted_at IS NULL
        ${apps ? sql`` : sql`AND e2.app_id IS NULL`}
      ORDER BY d2.next_attempt_at, d2.id
      LIMIT ${limit}
      FOR UPDATE OF d2 SKIP LOCKED
    )
    RETURNING d.id, d.public_id, d.mode, d.event_id, d.body, d.attempts, e.url,
      e.secret_sealed, e.previous_secret_sealed, e.previous_secret_until`);
  const key = secretKey(sealing);
  const ready: ClaimedWebhookDelivery[] = [];
  for (const row of claimed.rows) {
    const until = row.previous_secret_until
      ? new Date(row.previous_secret_until)
      : null;
    let secrets: string[];
    try {
      secrets = [
        openSecret(key, row.secret_sealed),
        ...(row.previous_secret_sealed && until && until > now
          ? [openSecret(key, row.previous_secret_sealed)]
          : []),
      ];
    } catch {
      // Never sent unsigned: a failed try of its own, so the others claimed with it still go out.
      await recordWebhookAttempt(db, sealing, {
        deliveryUuid: row.id,
        outcome: {
          ok: false,
          statusCode: null,
          error: 'connection_failed',
          response: null,
        },
        now,
      });
      continue;
    }
    ready.push({
      uuid: row.id,
      publicId: row.public_id,
      mode: row.mode,
      eventId: row.event_id,
      url: row.url,
      body: row.body,
      attempts: row.attempts,
      secrets,
    });
  }
  return ready;
}

export interface WebhookAttemptOutcome {
  /** A 2xx answer. */
  ok: boolean;
  statusCode: number | null;
  error: WebhookDeliveryError | null;
  /** Up to the first 1 KB of the answer, as text. */
  response: string | null;
}

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * At most `WEBHOOK_RESPONSE_KEEP_BYTES` of UTF-8, cut on a character boundary. A receiver's answer is
 * whatever it sent: NUL bytes (which Postgres text can't hold) are dropped and broken characters
 * become U+FFFD, so storing it can never fail the record.
 */
function keepResponse(text: string | null): string | null {
  if (text === null) return null;
  const clean = text.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD');
  const bytes = Buffer.from(clean, 'utf8');
  if (bytes.length <= WEBHOOK_RESPONSE_KEEP_BYTES) return clean;
  return bytes
    .subarray(0, WEBHOOK_RESPONSE_KEEP_BYTES)
    .toString('utf8')
    .replace(/�$/, '');
}

/**
 * Records one try. A 2xx ends the delivery and clears the endpoint's failure clock. A failure waits
 * for the next retry, or ends the delivery after the last one (or when it is too old). An endpoint
 * that has been failing for three days with no break (no success, and always a delivery still
 * retrying) is turned off, what waits for it is
 * failed, and its owner is emailed once (in this transaction). A delivery no longer pending (resent,
 * turned off or deleted meanwhile) is left as it is.
 */
export async function recordWebhookAttempt(
  db: Database,
  sealing: MailSealing,
  {
    deliveryUuid,
    outcome,
    now = new Date(),
  }: { deliveryUuid: string; outcome: WebhookAttemptOutcome; now?: Date },
): Promise<{ status: WebhookDeliveryStatus; disabled: boolean }> {
  return db.transaction(async (tx) => {
    const [delivery] = await tx
      .select({
        status: webhookDeliveries.status,
        attempts: webhookDeliveries.attempts,
        eventType: webhookDeliveries.eventType,
        windowStartedAt: webhookDeliveries.windowStartedAt,
        endpointId: webhookDeliveries.endpointId,
        lastAttemptAt: webhookDeliveries.lastAttemptAt,
        lastError: webhookDeliveries.lastError,
      })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.id, deliveryUuid))
      .for('update');
    if (!delivery) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
    if (delivery.status !== 'pending')
      return {
        status: delivery.status as WebhookDeliveryStatus,
        disabled: false,
      };
    const attempts = delivery.attempts + 1;
    const last = {
      attempts,
      lastAttemptAt: now,
      lastStatusCode: outcome.statusCode,
      lastError: outcome.ok ? null : outcome.error,
      lastResponse: keepResponse(outcome.response),
    };
    if (outcome.ok) {
      await tx
        .update(webhookDeliveries)
        .set({ ...last, status: 'succeeded', nextAttemptAt: null })
        .where(eq(webhookDeliveries.id, deliveryUuid));
      await tx
        .update(webhookEndpoints)
        .set({ failingSince: null })
        .where(eq(webhookEndpoints.id, delivery.endpointId));
      return { status: 'succeeded' as const, disabled: false };
    }
    const tooOld =
      now.getTime() - delivery.windowStartedAt.getTime() >= DELIVERY_MAX_AGE_MS;
    // A test ping is tried once, never retried (review of #542, M6).
    const final =
      attempts >= WEBHOOK_MAX_ATTEMPTS ||
      tooOld ||
      delivery.eventType === WEBHOOK_TEST_EVENT_TYPE;
    await tx
      .update(webhookDeliveries)
      .set({
        ...last,
        status: final ? 'failed' : 'pending',
        nextAttemptAt: final
          ? null
          : new Date(now.getTime() + WEBHOOK_RETRY_DELAYS_MS[attempts - 1]!),
      })
      .where(eq(webhookDeliveries.id, deliveryUuid));
    // The failing spell goes on while the endpoint failed a try (this delivery's last one, or any
    // other's) within one retry gap: retries are at most a day apart, so a spell of failures is
    // never broken by more. Otherwise this failure starts a new spell: an endpoint with weeks between
    // failures is not "failing for three days". A Resend (tries back to zero) keeps the clock, so
    // only a success clears it.
    const recentFailure = new Date(now.getTime() - FAILING_SPELL_GAP_MS);
    const continues =
      delivery.lastError !== null &&
      delivery.lastAttemptAt !== null &&
      delivery.lastAttemptAt > recentFailure
        ? sql`true`
        : sql`EXISTS (SELECT 1 FROM ${webhookDeliveries} AS other
            WHERE other.endpoint_id = ${delivery.endpointId}
              AND other.id <> ${deliveryUuid}
              AND other.created_at > ${new Date(now.getTime() - WEBHOOK_LOG_DAYS * DAY_MS)}
              AND other.last_error IS NOT NULL
              AND other.last_attempt_at > ${recentFailure})`;
    const [endpoint] = await tx
      .update(webhookEndpoints)
      .set({
        failingSince: sql`CASE WHEN ${webhookEndpoints.failingSince} IS NOT NULL AND ${continues}
          THEN ${webhookEndpoints.failingSince} ELSE ${now}::timestamptz END`,
      })
      .where(eq(webhookEndpoints.id, delivery.endpointId))
      .returning({
        uuid: webhookEndpoints.id,
        userId: webhookEndpoints.userId,
        mode: webhookEndpoints.mode,
        url: webhookEndpoints.url,
        enabled: webhookEndpoints.enabled,
        failingSince: webhookEndpoints.failingSince,
      });
    const status = final ? ('failed' as const) : ('pending' as const);
    if (
      !endpoint?.enabled ||
      !endpoint.failingSince ||
      now.getTime() - endpoint.failingSince.getTime() < WEBHOOK_DISABLE_AFTER_MS
    )
      return { status, disabled: false };
    await tx
      .update(webhookEndpoints)
      .set({
        enabled: false,
        disabledReason: 'failing',
        disabledAt: now,
        updatedAt: now,
      })
      .where(eq(webhookEndpoints.id, endpoint.uuid));
    await failPending(tx, endpoint.uuid);
    const [owner] = await tx
      .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, endpoint.userId));
    if (owner?.email && owner.verifiedAt)
      await enqueueMail(tx, sealing, {
        type: 'webhook_endpoint_disabled',
        to: owner.email,
        userId: endpoint.userId,
        data: { host: new URL(endpoint.url).hostname, mode: endpoint.mode },
        dedupeKey: `webhook_endpoint_disabled:${endpoint.uuid}:${endpoint.failingSince.toISOString()}`,
        now,
      });
    return { status: 'failed' as const, disabled: true };
  });
}

const deliveryColumns = {
  publicId: webhookDeliveries.publicId,
  eventId: webhookDeliveries.eventId,
  eventType: webhookDeliveries.eventType,
  status: webhookDeliveries.status,
  attempts: webhookDeliveries.attempts,
  lastAttemptAt: webhookDeliveries.lastAttemptAt,
  lastStatusCode: webhookDeliveries.lastStatusCode,
  lastError: webhookDeliveries.lastError,
  lastResponse: webhookDeliveries.lastResponse,
  nextAttemptAt: webhookDeliveries.nextAttemptAt,
  createdAt: webhookDeliveries.createdAt,
};
interface DeliveryRow {
  publicId: string;
  eventId: string;
  eventType: string;
  status: string;
  attempts: number;
  lastAttemptAt: Date | null;
  lastStatusCode: number | null;
  lastError: string | null;
  lastResponse: string | null;
  nextAttemptAt: Date | null;
  createdAt: Date;
}

const deliveryView = (row: DeliveryRow): WebhookDeliveryView => ({
  id: row.publicId,
  eventId: row.eventId,
  eventType: row.eventType,
  status: row.status as WebhookDeliveryStatus,
  attempts: row.attempts,
  lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
  lastStatusCode: row.lastStatusCode,
  lastError: row.lastError as WebhookDeliveryError | null,
  lastResponse: row.lastResponse,
  nextAttemptAt: row.nextAttemptAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** An endpoint's log: its last 30 days of deliveries, newest first, at most 100. */
export async function listWebhookDeliveries(
  db: Database,
  userId: string,
  endpointPublicId: string,
  { now = new Date(), limit = 100 }: { now?: Date; limit?: number } = {},
): Promise<WebhookDeliveryView[]> {
  const [endpoint] = await db
    .select({ uuid: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(ownEndpoint(userId, endpointPublicId));
  if (!endpoint) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
  const rows = await db
    .select(deliveryColumns)
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.endpointId, endpoint.uuid),
        gt(
          webhookDeliveries.createdAt,
          new Date(now.getTime() - WEBHOOK_LOG_DAYS * DAY_MS),
        ),
      ),
    )
    .orderBy(desc(webhookDeliveries.createdAt), desc(webhookDeliveries.id))
    .limit(limit);
  return rows.map(deliveryView);
}

/**
 * Resend (spec "Log and replay"): a logged delivery goes back in the queue, due now, its tries and
 * retry window starting again. Only the account's own, and only while its endpoint is on. A pending
 * delivery that is due, or may be claimed and being sent right now (its next try within one lease),
 * is left as it is, so it is never sent twice at once (plan decision 12).
 */
export async function resendWebhookDelivery(
  db: Database,
  userId: string,
  deliveryPublicId: string,
  now = new Date(),
  /** When given, the delivery must be this endpoint's. */
  endpointPublicId?: string,
  leaseMs = WEBHOOK_LEASE_MS,
): Promise<WebhookDeliveryView> {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({
        uuid: webhookDeliveries.id,
        status: webhookDeliveries.status,
        nextAttemptAt: webhookDeliveries.nextAttemptAt,
        eventType: webhookDeliveries.eventType,
        enabled: webhookEndpoints.enabled,
        deletedAt: webhookEndpoints.deletedAt,
      })
      .from(webhookDeliveries)
      .innerJoin(
        webhookEndpoints,
        eq(webhookEndpoints.id, webhookDeliveries.endpointId),
      )
      .where(
        and(
          eq(webhookDeliveries.publicId, deliveryPublicId),
          eq(webhookEndpoints.userId, userId),
          ...(endpointPublicId
            ? [eq(webhookEndpoints.publicId, endpointPublicId)]
            : []),
          gt(
            webhookDeliveries.createdAt,
            new Date(now.getTime() - WEBHOOK_LOG_DAYS * DAY_MS),
          ),
        ),
      )
      .for('update', { of: webhookDeliveries });
    if (!found) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
    if (!found.enabled || found.deletedAt)
      throw new OperationError('WEBHOOK_ENDPOINT_DISABLED');
    // A claim sets the next try to (claim time + lease), so anything within a lease of now may be in
    // flight; anything earlier is due. Both are left alone.
    if (
      found.status === 'pending' &&
      found.nextAttemptAt &&
      found.nextAttemptAt.getTime() <= now.getTime() + leaseMs
    ) {
      const [row] = await tx
        .select(deliveryColumns)
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.id, found.uuid));
      return deliveryView(row!);
    }
    // A test ping sent again counts towards the day's test sends (re-review of #542).
    if (found.eventType === WEBHOOK_TEST_EVENT_TYPE)
      await countTestSend(tx, userId, now);
    const [row] = await tx
      .update(webhookDeliveries)
      .set({
        status: 'pending',
        attempts: 0,
        windowStartedAt: now,
        nextAttemptAt: now,
      })
      .where(eq(webhookDeliveries.id, found.uuid))
      .returning(deliveryColumns);
    return deliveryView(row!);
  });
}

/**
 * "Send a test event" (owner, 18 Dec 2026; step 6a): one `ping` delivery to this test endpoint alone,
 * due now, whatever events it chose, signed and logged like any other but tried once, never retried.
 * Its body is every event's envelope with no object (`data.object` null). Never written to
 * `dev_test_events`, so `GET /v1/events` never lists it. A live endpoint: `WEBHOOK_TEST_ONLY`; a
 * turned-off or deleted one: `WEBHOOK_ENDPOINT_DISABLED`; anyone else's: `WEBHOOK_ENDPOINT_NOT_FOUND`;
 * past the account's 200 test sends a UTC day (Resends of a ping count too): `WEBHOOK_TEST_LIMIT`.
 */
export async function sendWebhookTestEvent(
  db: Database,
  userId: string,
  endpointPublicId: string,
  now = new Date(),
): Promise<WebhookDeliveryView> {
  return db.transaction(async (tx) => {
    const [endpoint] = await tx
      .select({
        uuid: webhookEndpoints.id,
        mode: webhookEndpoints.mode,
        enabled: webhookEndpoints.enabled,
      })
      .from(webhookEndpoints)
      .where(ownEndpoint(userId, endpointPublicId));
    if (!endpoint) throw new OperationError('WEBHOOK_ENDPOINT_NOT_FOUND');
    if (endpoint.mode !== 'test') throw new OperationError('WEBHOOK_TEST_ONLY');
    if (!endpoint.enabled)
      throw new OperationError('WEBHOOK_ENDPOINT_DISABLED');
    await countTestSend(tx, userId, now);
    const event = webhookPingEvent({
      publicId: `evt_${base62(randomBytes(18)).slice(-24)}`,
      createdAt: now,
    });
    const [row] = await tx
      .insert(webhookDeliveries)
      .values({
        id: newId(),
        publicId: publicIdOf('whd'),
        endpointId: endpoint.uuid,
        mode: 'test',
        eventId: event.id,
        eventType: event.type,
        body: JSON.stringify(event),
        status: 'pending',
        windowStartedAt: now,
        nextAttemptAt: now,
        createdAt: now,
      })
      .returning(deliveryColumns);
    return deliveryView(row!);
  });
}

/**
 * Counts one test send (a new ping, or Resend of one) against the account's UTC day, refusing past
 * WEBHOOK_TEST_EVENTS_PER_DAY with `WEBHOOK_TEST_LIMIT`. One row per account and day, raised in place,
 * so two sends at once can't both take the last one.
 */
async function countTestSend(tx: Tx, userId: string, now: Date) {
  const [counted] = await tx
    .insert(webhookTestSends)
    .values({ userId, day: now.toISOString().slice(0, 10), sends: 1 })
    .onConflictDoUpdate({
      target: [webhookTestSends.userId, webhookTestSends.day],
      set: { sends: sql`${webhookTestSends.sends} + 1` },
      setWhere: sql`${webhookTestSends.sends} < ${WEBHOOK_TEST_EVENTS_PER_DAY}`,
    })
    .returning({ sends: webhookTestSends.sends });
  if (!counted) throw new OperationError('WEBHOOK_TEST_LIMIT');
}

/**
 * Deletes deliveries made before `before`, in batches, for at most `maxMs`, and test-send counts older
 * than two days.
 */
export async function purgeWebhookDeliveries(
  db: Database,
  before: Date,
  {
    batch = 1_000,
    maxMs = 10_000,
    now = new Date(),
  }: { batch?: number; maxMs?: number; now?: Date } = {},
): Promise<number> {
  // Test-send counts matter only for their own UTC day: older than two days, they go (re-review 2).
  await db
    .delete(webhookTestSends)
    .where(
      lt(
        webhookTestSends.day,
        new Date(now.getTime() - 2 * DAY_MS).toISOString().slice(0, 10),
      ),
    );
  const started = Date.now();
  let total = 0;
  for (;;) {
    const deleted = await db.execute<{ id: string }>(sql`
      DELETE FROM ${webhookDeliveries} WHERE id IN (
        SELECT id FROM ${webhookDeliveries} WHERE created_at < ${before}
        ORDER BY created_at LIMIT ${batch}
      ) RETURNING id`);
    total += deleted.rows.length;
    if (deleted.rows.length < batch || Date.now() - started >= maxMs)
      return total;
  }
}

/*
 * OAuth app endpoints (public API step 8, decision 16): one per app and mode, owned by the app's
 * owner (user_id) with app_id set, so the owner's Webhooks tab, limit and fan-out never see it. Its
 * own sealed secret, shown once when made; signed and sent like any endpoint.
 */

/**
 * Sets the app's endpoint for a mode to `url` (null removes it). Returns the new secret when an
 * endpoint is made, undefined otherwise (a changed URL keeps its secret). Caller holds the app's lock.
 */
export async function setAppWebhookEndpoint(
  tx: Tx,
  sealing: MailSealing,
  input: {
    appUuid: string;
    ownerUserId: string;
    mode: ApiKeyMode;
    url: string | null;
    now: Date;
  },
): Promise<string | undefined> {
  if (input.url !== null) assertStorableUrl(input.url);
  const [current] = await tx
    .select({ id: webhookEndpoints.id, url: webhookEndpoints.url })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.appId, input.appUuid),
        eq(webhookEndpoints.mode, input.mode),
        isNull(webhookEndpoints.deletedAt),
      ),
    );
  if (input.url === null) {
    if (!current) return undefined;
    await tx
      .update(webhookEndpoints)
      .set({
        deletedAt: input.now,
        enabled: false,
        secretSealed: null,
        previousSecretSealed: null,
        previousSecretUntil: null,
        updatedAt: input.now,
      })
      .where(eq(webhookEndpoints.id, current.id));
    await failPending(tx, current.id);
    return undefined;
  }
  if (current) {
    if (current.url !== input.url)
      await tx
        .update(webhookEndpoints)
        .set({ url: input.url, updatedAt: input.now })
        .where(eq(webhookEndpoints.id, current.id));
    return undefined;
  }
  const secret = newSecret();
  await tx.insert(webhookEndpoints).values({
    id: newId(),
    publicId: publicIdOf('we'),
    userId: input.ownerUserId,
    appId: input.appUuid,
    mode: input.mode,
    url: input.url,
    events: [WEBHOOK_ALL_EVENTS],
    description: null,
    secretSealed: sealSecret(secretKey(sealing), secret),
    secretLast4: secret.slice(-4),
    createdAt: input.now,
    updatedAt: input.now,
  });
  return secret;
}

/** The app's working endpoints, by mode: URL and last 4 only. */
export async function appWebhookEndpoints(
  db: Database | Tx,
  appUuids: string[],
): Promise<
  Map<
    string,
    Record<ApiKeyMode, { url: string; secretLast4: string | null } | null>
  >
> {
  const out = new Map<
    string,
    Record<ApiKeyMode, { url: string; secretLast4: string | null } | null>
  >();
  for (const id of appUuids) out.set(id, { test: null, live: null });
  if (appUuids.length === 0) return out;
  const rows = await db
    .select({
      appId: webhookEndpoints.appId,
      mode: webhookEndpoints.mode,
      url: webhookEndpoints.url,
      secretLast4: webhookEndpoints.secretLast4,
    })
    .from(webhookEndpoints)
    .where(
      and(
        inArray(webhookEndpoints.appId, appUuids),
        isNull(webhookEndpoints.deletedAt),
      ),
    );
  for (const row of rows)
    if (row.appId)
      out.get(row.appId)![row.mode as ApiKeyMode] = {
        url: row.url,
        secretLast4: row.secretLast4,
      };
  return out;
}

/**
 * Queues one delivery of `body` to the app's endpoint of `mode`, if it has a working one. For events
 * sent to the app alone and never written to the events tables (`app.authorization.revoked`).
 */
export async function queueAppDelivery(
  tx: Tx,
  input: {
    appUuid: string;
    mode: ApiKeyMode;
    eventId: string;
    eventType: string;
    body: string;
    now: Date;
  },
): Promise<boolean> {
  const [endpoint] = await tx
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.appId, input.appUuid),
        eq(webhookEndpoints.mode, input.mode),
        eq(webhookEndpoints.enabled, true),
        isNull(webhookEndpoints.deletedAt),
      ),
    );
  if (!endpoint) return false;
  const inserted = await tx
    .insert(webhookDeliveries)
    .values({
      id: newId(),
      publicId: publicIdOf('whd'),
      endpointId: endpoint.id,
      mode: input.mode,
      eventId: input.eventId,
      eventType: input.eventType,
      body: input.body,
      status: 'pending',
      windowStartedAt: input.now,
      nextAttemptAt: input.now,
      createdAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: webhookDeliveries.id });
  return inserted.length > 0;
}
