import {
  WEBHOOK_LOG_DAYS,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_VERSION,
  WEBHOOK_VERSION_HEADER,
  type ApiKeyMode,
} from '@tipme/contracts';
import {
  claimDueWebhookDeliveries,
  failAppDeliveries,
  fanOutWebhookEvents,
  purgeWebhookDeliveries,
  recordWebhookAttempt,
  WEBHOOK_LEASE_MS,
  type ClaimedWebhookDelivery,
  type Database,
  type MailSealing,
  type WebhookAttemptOutcome,
} from '@tipme/database';
import { ensureSchedule } from '../ensure-schedule.js';
import { signWebhookBody } from '../webhooks/signing.js';
import type { WebhookRequest } from '../webhooks/transport.js';

/**
 * Outgoing webhooks (public API step 5; spec "Webhooks (outgoing, new)"): the `developer.webhooks`
 * job. Each run fans new events out to deliveries, sends what is due, records each try and trims the
 * 30-day log. Deliveries live in Postgres, never as queued jobs, so the only thing in Redis is this one
 * schedule (with SCHEDULED_RUN_RETENTION) and its lock.
 */
export const DEVELOPER_WEBHOOKS_JOB = 'developer.webhooks';
export const DEVELOPER_WEBHOOKS_INTERVAL_MS = 30_000;
/** Over a run (its time budget plus one batch of 10-second tries) and under the interval. */
export const DEVELOPER_WEBHOOKS_LOCK_TTL_MS = 25_000;
/** Stop claiming more once a run has gone this long. */
const RUN_BUDGET_MS = 10_000;
/** Claimed and sent together: each try is capped at 10 seconds, so a batch is too. */
const BATCH = 10;
/** A claim holds a delivery this long, so two workers never send it at once (Resend honours it too). */
const LEASE_MS = WEBHOOK_LEASE_MS;
const DAY_MS = 24 * 3_600_000;

interface Scheduler {
  upsertJobScheduler: Parameters<
    typeof ensureSchedule
  >[0]['queue']['upsertJobScheduler'];
  removeJobScheduler(id: string): Promise<unknown>;
}

/**
 * Every `intervalMs`, with SCHEDULED_RUN_RETENTION. `0` turns delivery off: the schedule is removed
 * from Redis, so a schedule left by an earlier start stops firing.
 */
export function ensureDeveloperWebhooksSchedule(deps: {
  queue: Scheduler;
  logger: { warn(fields: object): void };
  intervalMs: number;
}): { ready: Promise<void>; stop(): Promise<void> } {
  if (deps.intervalMs > 0)
    return ensureSchedule({
      queue: deps.queue,
      logger: deps.logger,
      id: DEVELOPER_WEBHOOKS_JOB,
      every: deps.intervalMs,
    });
  const ready = deps.queue.removeJobScheduler(DEVELOPER_WEBHOOKS_JOB).then(
    () => undefined,
    () =>
      deps.logger.warn({ event: 'developer_webhooks.schedule_cleanup_failed' }),
  );
  return { ready, stop: async () => undefined };
}

export interface DeveloperWebhooksResult {
  fannedOut: number;
  queued: number;
  sent: number;
  succeeded: number;
  failed: number;
  disabled: number;
  purged: number;
}

const OPS = {
  fanOut: fanOutWebhookEvents,
  claim: claimDueWebhookDeliveries,
  record: recordWebhookAttempt,
  purge: purgeWebhookDeliveries,
  failApps: (db: Database) => failAppDeliveries(db),
};

/** One run. The modes are those whose switch is on (test: `developer_test_mode`, live: `developer_api`). */
export async function handleDeveloperWebhooks(deps: {
  db: Database;
  sealing: MailSealing;
  /** Where hosted checkouts live: a checkout's `url` in a body (WEB_ORIGIN). */
  webOrigin: string;
  openModes: () => Promise<ApiKeyMode[]>;
  /**
   * Whether `oauth_apps` is on (fix round 1, I-2). Off: apps' endpoints get nothing fanned out or
   * sent, and their queued deliveries are stopped (failed). Keys' webhooks carry on. Default on.
   */
  appsOpen?: () => Promise<boolean>;
  send: (request: WebhookRequest) => Promise<WebhookAttemptOutcome>;
  /** `WEBHOOK_DELIVERY_INTERVAL_MS`: `0` means delivery is off, so a run already queued does nothing. */
  intervalMs?: number;
  now?: () => Date;
  log?: (entry: { event: string } & Record<string, unknown>) => void;
  /** For tests: the operations have their own integration tests. */
  ops?: typeof OPS;
}): Promise<DeveloperWebhooksResult> {
  const ops = deps.ops ?? OPS;
  const now = deps.now ?? (() => new Date());
  const started = now().getTime();
  const result: DeveloperWebhooksResult = {
    fannedOut: 0,
    queued: 0,
    sent: 0,
    succeeded: 0,
    failed: 0,
    disabled: 0,
    purged: 0,
  };
  if (deps.intervalMs === 0) return result;
  const modes = await deps.openModes();
  const apps = deps.appsOpen ? await deps.appsOpen() : true;
  if (!apps) {
    const stopped = await ops.failApps(deps.db);
    if (stopped > 0)
      deps.log?.({
        event: 'developer_webhooks.app_deliveries_stopped',
        count: stopped,
      });
  }
  if (modes.length > 0) {
    const fanned = await ops.fanOut(deps.db, {
      modes,
      webOrigin: deps.webOrigin,
      now: now(),
      apps,
    });
    result.fannedOut = fanned.events;
    result.queued = fanned.deliveries;
    // Its object was gone when it was rendered (as GET /v1/events leaves it out): nothing to send.
    for (const eventId of fanned.missing)
      deps.log?.({
        event: 'developer_webhooks.object_missing',
        event_id: eventId,
      });
    for (;;) {
      if (now().getTime() - started >= RUN_BUDGET_MS) break;
      const claimed = await ops.claim(deps.db, deps.sealing, {
        modes,
        now: now(),
        limit: BATCH,
        leaseMs: LEASE_MS,
        apps,
      });
      if (claimed.length === 0) break;
      await Promise.all(claimed.map((delivery) => deliver(delivery)));
    }
  }
  result.purged = await ops.purge(
    deps.db,
    new Date(now().getTime() - WEBHOOK_LOG_DAYS * DAY_MS),
    { batch: 1_000, maxMs: 2_000 },
  );
  return result;

  async function deliver(delivery: ClaimedWebhookDelivery): Promise<void> {
    const at = now();
    let outcome: WebhookAttemptOutcome;
    try {
      outcome = await deps.send({
        url: delivery.url,
        body: delivery.body,
        headers: {
          [WEBHOOK_SIGNATURE_HEADER]: signWebhookBody(
            delivery.body,
            delivery.secrets,
            at,
          ),
          'TipMe-Event-Id': delivery.eventId,
          // Set at send time while the body is frozen at fan-out (review m1, PR #547). Fine while
          // there is one version. Before any version bump, store the version with each delivery
          // (set at fan-out) and send that, so retries and Resends of an old body keep its label.
          [WEBHOOK_VERSION_HEADER]: WEBHOOK_VERSION,
        },
      });
    } catch {
      outcome = {
        ok: false,
        statusCode: null,
        error: 'connection_failed',
        response: null,
      };
    }
    result.sent += 1;
    if (outcome.ok) result.succeeded += 1;
    else result.failed += 1;
    const recorded = await recordSafely(delivery, outcome);
    if (!recorded) return;
    if (recorded.disabled) result.disabled += 1;
    // Ids and fixed words only: never the URL, a secret or the receiver's answer.
    deps.log?.({
      event: outcome.ok
        ? 'developer_webhooks.delivered'
        : 'developer_webhooks.failed',
      delivery_id: delivery.publicId,
      event_id: delivery.eventId,
      mode: delivery.mode,
      status_code: outcome.statusCode,
      error: outcome.error,
      ...(recorded.disabled ? { endpoint_disabled: true } : {}),
    });
  }

  /**
   * Records a try without ever throwing, so one bad delivery can't stop the others or the purge. A
   * record that fails is tried once more without the receiver's answer (the likeliest cause); if that
   * fails too, the delivery stays leased and is tried again after the lease.
   */
  async function recordSafely(
    delivery: ClaimedWebhookDelivery,
    outcome: WebhookAttemptOutcome,
  ): Promise<{ disabled: boolean } | null> {
    for (const attempt of [outcome, { ...outcome, response: null }])
      try {
        return await ops.record(deps.db, deps.sealing, {
          deliveryUuid: delivery.uuid,
          outcome: attempt,
          now: now(),
        });
      } catch {
        // Tried again below, then logged.
      }
    // Ids and fixed words only.
    deps.log?.({
      event: 'developer_webhooks.record_failed',
      delivery_id: delivery.publicId,
      event_id: delivery.eventId,
      mode: delivery.mode,
    });
    return null;
  }
}
