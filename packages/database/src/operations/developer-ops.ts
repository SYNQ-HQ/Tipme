import {
  OPS_KEY_ALERT_PAGE,
  OPS_KEY_LOOKUP_MAX,
  type OpsKeyLookupQuery,
  type OpsKeyRevokeReason,
  type ApiKeyKind,
  type ApiKeyMode,
  type ApiKeyRevokedReason,
  type KeyAlertKind,
  type KeyAlertOutcome,
  type KeyLookupStart,
  type OpsDeveloperOverview,
  type OpsEndpointRow,
  type OpsKeyAlert,
  type OpsKeyAlertList,
  type OpsKeyRow,
  type OpsKeyState,
  type OpsOverviewAppRow,
  type OpsOverviewWindow,
  type PublicApiScope,
} from '@tipme/contracts';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Database, Tx } from '../client.js';
import { apiKeys, developerKeyAlerts } from '../schema.js';
import { recordAudit } from './audit.js';
import { testCheckoutCountsByKey } from './developer-test.js';
import { ownerEmail } from './key-leaks.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { withAuditChange } from './staff.js';
import { maskEmail } from './email-address.js';

/*
 * Public API step 10: what Ops → Developers reads (boards O1 and O4). Everything here is counted
 * from rows TipMe already keeps: the request log (30 days, no bodies), live checkouts (test
 * checkouts in test mode), webhook endpoints and the leak alerts. Keys are shown by how they start
 * and their last four, owners by handle: never a whole key, never an email.
 */

const WINDOW_MS: Record<OpsOverviewWindow, number> = {
  '24h': 24 * 3_600_000,
  '7d': 7 * 24 * 3_600_000,
};
const TOP_KEYS = 10;
const TOP_APPS = 10;
const FAILING_ENDPOINTS = 10;
const DAY_MS = 24 * 3_600_000;

type Run = Database | Tx;

const rows = async <T>(db: Run, query: SQL): Promise<T[]> =>
  (await db.execute(query)).rows as T[];

export const keyStart = (mode: string, kind: string): KeyLookupStart =>
  `tm_${mode}_${kind === 'secret' ? 'sk' : 'pk'}_` as KeyLookupStart;

const iso = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString();

/** A key row as the database gives it, before the counts. */
export interface StaffKeyRecord {
  uuid: string;
  public_id: string;
  name: string;
  mode: string;
  kind: string;
  last4: string;
  scopes: string[];
  handle: string | null;
  paused_until: Date | null;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  expires_at: Date | null;
  revoked_reason: string | null;
  owner_id: string;
  owner_email: string | null;
  revoked_by_email: string | null;
  issue_id: string | null;
  revoked_note: string | null;
  revoke_emailed: boolean;
}

/** The columns `toKeyRow` reads; `k` is api_keys, `p` the owner's profile. */
export const STAFF_KEY_COLUMNS = sql.raw(
  `k.id AS uuid, k.public_id, k.name, k.mode, k.kind, k.last4, k.scopes, p.handle,
   k.paused_until, k.created_at, k.last_used_at, k.revoked_at, k.expires_at, k.revoked_reason,
   k.user_id AS owner_id,
   (SELECT u.email FROM users u WHERE u.id = k.user_id AND u.deleted_at IS NULL) AS owner_email,
   CASE WHEN k.revoked_by IS NOT NULL THEN
     coalesce((SELECT s.email FROM users s WHERE s.id = k.revoked_by), '') END AS revoked_by_email,
   -- The pause's issue: api-checkouts.ts opens one per pause, keyed by the key and its end.
   CASE WHEN k.paused_until IS NOT NULL THEN (
     SELECT i.id FROM issues i
     WHERE i.dedupe_key = 'developer_key_paused.' || k.public_id || '.'
       || to_char(k.paused_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   ) END AS issue_id,
   -- A staff revoke's note (the audit reason before its change record) and its owner email.
   CASE WHEN k.revoked_by IS NOT NULL THEN (
     SELECT split_part(e.reason, ' [change: ', 1) FROM audit_events e
     WHERE e.action = 'api_key.staff_revoke' AND e.subject_id = k.public_id
     ORDER BY e.created_at DESC LIMIT 1
   ) END AS revoked_note,
   EXISTS (
     SELECT 1 FROM mail_messages m
     WHERE m.dedupe_key = 'api_key_revoked_by_staff:' || k.id::text
   ) AS revoke_emailed`,
);

export function keyState(record: StaffKeyRecord, now: Date): OpsKeyState {
  if (record.revoked_at !== null) return 'revoked';
  if (record.expires_at !== null && new Date(record.expires_at) <= now)
    return 'expired';
  if (record.paused_until !== null && new Date(record.paused_until) > now)
    return 'paused';
  return 'working';
}

export function toKeyRow(
  record: StaffKeyRecord,
  counts: { calls: number; errors: number; checkouts: number; paid: number },
  now: Date,
): OpsKeyRow {
  const paused =
    record.paused_until !== null && new Date(record.paused_until) > now;
  return {
    keyId: record.public_id,
    name: record.name,
    start: keyStart(record.mode, record.kind),
    last4: record.last4,
    mode: record.mode as ApiKeyMode,
    kind: record.kind as ApiKeyKind,
    ownerHandle: record.handle,
    ownerUserId: record.owner_id,
    ownerEmail: record.owner_email ? maskEmail(record.owner_email) : null,
    ...counts,
    paused,
    pausedUntil: paused ? iso(record.paused_until) : null,
    state: keyState(record, now),
    scopes: record.scopes as PublicApiScope[],
    madeAt: iso(record.created_at)!,
    lastUsedAt: iso(record.last_used_at),
    revokedAt: iso(record.revoked_at),
    revokedReason: record.revoked_reason as ApiKeyRevokedReason | null,
    // Staff who signed in without an email are still named as staff.
    revokedBy:
      record.revoked_by_email === null
        ? null
        : record.revoked_by_email
          ? maskEmail(record.revoked_by_email)
          : 'Staff',
    issueId: paused ? record.issue_id : null,
    revokedNote: record.revoked_note,
    revokeEmailed: record.revoke_emailed,
  };
}

/**
 * Calls, errors, checkouts made and paid for these keys in a window ending now. Live: paid is a
 * checkout whose tip succeeded; test: a test checkout marked paid.
 */
export async function keyCounts(
  db: Run,
  uuids: string[],
  mode: ApiKeyMode,
  from: Date,
  now: Date,
  /** False when the caller already counted calls and errors (the overview, review m7). */
  withCalls = true,
): Promise<
  Map<
    string,
    { calls: number; errors: number; checkouts: number; paid: number }
  >
> {
  const out = new Map(
    uuids.map((id) => [id, { calls: 0, errors: 0, checkouts: 0, paid: 0 }]),
  );
  if (uuids.length === 0) return out;
  const ids = sql`ARRAY[${sql.join(
    uuids.map((id) => sql`${id}`),
    sql`, `,
  )}]::uuid[]`;
  const calls = withCalls
    ? await rows<{ key_id: string; calls: string; errors: string }>(
        db,
        sql`SELECT key_id, count(*) AS calls, count(*) FILTER (WHERE status >= 400) AS errors
            FROM api_request_log
            WHERE at > ${from} AND at <= ${now} AND key_id = ANY(${ids})
            GROUP BY key_id`,
      )
    : [];
  for (const row of calls) {
    const one = out.get(row.key_id)!;
    one.calls = Number(row.calls);
    one.errors = Number(row.errors);
  }
  if (mode === 'test') {
    // Test mode's table is named only in developer-test.ts (the test-isolation rule).
    for (const row of await testCheckoutCountsByKey(db, uuids, from, now)) {
      const one = row.keyId ? out.get(row.keyId) : undefined;
      if (!one) continue;
      one.checkouts = Number(row.made);
      one.paid = Number(row.paid);
    }
    return out;
  }
  const checkouts = await rows<{ key_id: string; made: string; paid: string }>(
    db,
    sql`SELECT c.key_id, count(*) AS made, count(t.id) FILTER (WHERE t.status = 'SUCCEEDED') AS paid
        FROM api_checkouts c
        LEFT JOIN payment_intents i ON i.quote_id = c.quote_id
        LEFT JOIN tips t ON t.intent_id = i.id
        WHERE c.created_at > ${from} AND c.created_at <= ${now} AND c.key_id = ANY(${ids})
        GROUP BY c.key_id`,
  );
  for (const row of checkouts) {
    const one = out.get(row.key_id)!;
    one.checkouts = Number(row.made);
    one.paid = Number(row.paid);
  }
  return out;
}

const windowFilter = (from: Date, now: Date, mode: ApiKeyMode) =>
  sql`l.at > ${from} AND l.at <= ${now} AND l.mode = ${mode}`;

const totalsSql = (inWindow: SQL) =>
  sql`SELECT count(*) AS calls, count(*) FILTER (WHERE status >= 400) AS errors
      FROM api_request_log l WHERE ${inWindow}`;

/** The overview's totals statement as sent, so a test can read its plan (review m8). */
export function overviewTotalsQuery(input: {
  window: OpsOverviewWindow;
  mode: ApiKeyMode;
  now: Date;
}): { text: string; values: unknown[] } {
  const from = new Date(input.now.getTime() - WINDOW_MS[input.window]);
  const query = new PgDialect().sqlToQuery(
    totalsSql(windowFilter(from, input.now, input.mode)),
  );
  return { text: query.sql, values: query.params };
}

/** Board O1: one mode, one window ending now. `open` (the mode's switch) is the caller's to add. */
export async function opsDeveloperOverview(
  db: Run,
  input: { window: OpsOverviewWindow; mode: ApiKeyMode; now?: Date },
): Promise<Omit<OpsDeveloperOverview, 'open'>> {
  const now = input.now ?? new Date();
  const { mode, window } = input;
  const from = new Date(now.getTime() - WINDOW_MS[window]);
  // The window scan (api_request_log_at): at once, everything; then by key and by app.
  const inWindow = windowFilter(from, now, mode);
  const [totals] = await rows<{ calls: string; errors: string }>(
    db,
    totalsSql(inWindow),
  );
  const calls = Number(totals?.calls ?? 0);
  const errors = Number(totals?.errors ?? 0);

  const top = await rows<StaffKeyRecord & { calls: string; errors: string }>(
    db,
    sql`WITH c AS (
          SELECT key_id, count(*) AS calls, count(*) FILTER (WHERE status >= 400) AS errors
          FROM api_request_log l
          WHERE ${inWindow} AND l.key_id IS NOT NULL
          GROUP BY key_id
          ORDER BY calls DESC, key_id
          LIMIT ${TOP_KEYS})
        SELECT ${STAFF_KEY_COLUMNS}, c.calls, c.errors
        FROM c JOIN api_keys k ON k.id = c.key_id
        LEFT JOIN profiles p ON p.user_id = k.user_id
        ORDER BY c.calls DESC, k.created_at DESC`,
  );
  const counts = await keyCounts(
    db,
    top.map((k) => k.uuid),
    mode,
    from,
    now,
    false,
  );
  const topKeys = top.map((record) =>
    toKeyRow(
      record,
      {
        ...counts.get(record.uuid)!,
        calls: Number(record.calls),
        errors: Number(record.errors),
      },
      now,
    ),
  );

  const apps = await rows<{
    client_id: string;
    name: string;
    handle: string | null;
    review_state: string;
    calls: string;
    errors: string;
  }>(
    db,
    sql`WITH c AS (
          SELECT g.app_id, count(*) AS calls, count(*) FILTER (WHERE l.status >= 400) AS errors
          FROM api_request_log l JOIN oauth_grants g ON g.id = l.grant_id
          WHERE ${inWindow} AND l.grant_id IS NOT NULL
          GROUP BY g.app_id
          ORDER BY calls DESC, g.app_id
          LIMIT ${TOP_APPS})
        SELECT a.client_id, a.name, p.handle, a.review_state, c.calls, c.errors
        FROM c JOIN oauth_apps a ON a.id = c.app_id
        LEFT JOIN profiles p ON p.user_id = a.owner_user_id
        ORDER BY c.calls DESC, a.client_id`,
  );
  const topApps: OpsOverviewAppRow[] = apps.map((a) => ({
    clientId: a.client_id,
    name: a.name,
    ownerHandle: a.handle,
    reviewed: a.review_state === 'reviewed',
    calls: Number(a.calls),
    errors: Number(a.errors),
  }));

  // Failing (no success since the first failure) or turned off by TipMe; an owner's own off is quiet.
  const hooks = await rows<{
    url: string;
    handle: string | null;
    mode: string;
    failing_since: Date | null;
    disabled_at: Date | null;
    disabled_reason: string | null;
    last_status_code: number | null;
    last_error: string | null;
  }>(
    db,
    sql`SELECT e.url, p.handle, e.mode, e.failing_since, e.disabled_at, e.disabled_reason,
               d.last_status_code, d.last_error
        FROM webhook_endpoints e
        LEFT JOIN profiles p ON p.user_id = e.user_id
        LEFT JOIN LATERAL (
          SELECT last_status_code, last_error FROM webhook_deliveries
          WHERE endpoint_id = e.id AND last_attempt_at IS NOT NULL
          ORDER BY last_attempt_at DESC LIMIT 1) d ON true
        WHERE e.deleted_at IS NULL AND e.mode = ${mode}
          AND (e.failing_since IS NOT NULL OR e.disabled_reason = 'failing')
        ORDER BY GREATEST(COALESCE(e.disabled_at, '-infinity'), COALESCE(e.failing_since, '-infinity')) DESC, e.id
        LIMIT ${FAILING_ENDPOINTS}`,
  );
  const failingEndpoints: OpsEndpointRow[] = hooks.map((h) => ({
    url: h.url,
    ownerHandle: h.handle,
    mode: h.mode as ApiKeyMode,
    failingSince: iso(h.failing_since),
    disabledAt: h.disabled_reason === 'failing' ? iso(h.disabled_at) : null,
    disabledReason: h.disabled_reason,
    lastStatusCode: h.last_status_code,
    lastError: h.last_error,
  }));

  const [working] = await rows<{ n: string }>(
    db,
    sql`SELECT count(*) AS n FROM api_keys
        WHERE mode = ${mode} AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > ${now})
          AND (paused_until IS NULL OR paused_until <= ${now})`,
  );

  return {
    window,
    mode,
    calls,
    errors,
    errorRateBps: calls === 0 ? 0 : Math.floor((errors * 10_000) / calls),
    liveKeysWorking: Number(working?.n ?? 0),
    topKeys,
    topApps,
    failingEndpoints,
    alerts: await alertCounts(db, now),
    countedAt: now.toISOString(),
  };
}

async function alertCounts(
  db: Run,
  now: Date,
): Promise<OpsDeveloperOverview['alerts']> {
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const [row] = await rows<Record<string, string>>(
    db,
    sql`SELECT
          (SELECT count(*) FROM developer_key_alerts WHERE handled_at IS NULL) AS not_handled,
          count(*) AS last30,
          count(*) FILTER (WHERE kind = 'github' AND outcome <> 'already_revoked') AS github,
          count(*) FILTER (WHERE kind = 'browser') AS browser,
          count(*) FILTER (WHERE outcome = 'already_revoked') AS already
        FROM developer_key_alerts WHERE found_at > ${since}`,
  );
  return {
    notHandled: Number(row?.not_handled ?? 0),
    last30Days: Number(row?.last30 ?? 0),
    github: Number(row?.github ?? 0),
    browser: Number(row?.browser ?? 0),
    alreadyRevoked: Number(row?.already ?? 0),
  };
}

/** Board O4: newest first, 50 a page; `before` is the last page's `nextBefore`. */
export async function listKeyAlerts(
  db: Run,
  input: { show: 'all' | 'not_handled'; before?: string; limit?: number },
): Promise<OpsKeyAlertList> {
  const limit = input.limit ?? OPS_KEY_ALERT_PAGE;
  const filters: SQL[] = [];
  if (input.show === 'not_handled') filters.push(sql`a.handled_at IS NULL`);
  if (input.before) {
    const cut = input.before.lastIndexOf('_');
    const at = input.before.slice(0, cut);
    const id = input.before.slice(cut + 1);
    filters.push(sql`(a.found_at, a.id) < (${at}::timestamptz, ${id}::uuid)`);
  }
  const where = filters.length
    ? sql`WHERE ${sql.join(filters, sql` AND `)}`
    : sql``;
  const found = await rows<{
    id: string;
    kind: string;
    outcome: string;
    source: string | null;
    url: string | null;
    owner_emailed: boolean;
    found_at: Date;
    cursor_at: string;
    handled_at: Date | null;
    staff_email: string | null;
    handled_note: string | null;
    public_id: string;
    name: string;
    mode: string;
    key_kind: string;
    last4: string;
    handle: string | null;
    owner_id: string;
    owner_email: string | null;
  }>(
    db,
    sql`SELECT a.id, a.kind, a.outcome, a.source, a.url, a.owner_emailed, a.found_at,
               to_char(a.found_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at,
               a.handled_at, s.email AS staff_email, a.handled_note,
               k.public_id, k.name, k.mode, k.kind AS key_kind, k.last4, p.handle,
               k.user_id AS owner_id, o.email AS owner_email
        FROM developer_key_alerts a
        JOIN api_keys k ON k.id = a.key_id
        LEFT JOIN profiles p ON p.user_id = k.user_id
        LEFT JOIN users o ON o.id = k.user_id AND o.deleted_at IS NULL
        LEFT JOIN users s ON s.id = a.handled_by
        ${where}
        ORDER BY a.found_at DESC, a.id DESC
        LIMIT ${limit + 1}`,
  );
  const page = found.slice(0, limit);
  const last = page.at(-1);
  const [counted] = await rows<{ n: string }>(
    db,
    sql`SELECT count(*) AS n FROM developer_key_alerts WHERE handled_at IS NULL`,
  );
  return {
    alerts: page.map((a): OpsKeyAlert => ({
      id: a.id,
      kind: a.kind as KeyAlertKind,
      outcome: a.outcome as KeyAlertOutcome,
      source: a.source,
      url: a.url,
      key: {
        keyId: a.public_id,
        name: a.name,
        start: keyStart(a.mode, a.key_kind),
        last4: a.last4,
        mode: a.mode as ApiKeyMode,
        kind: a.key_kind as ApiKeyKind,
        ownerHandle: a.handle,
        ownerUserId: a.owner_id,
        ownerEmail: a.owner_email ? maskEmail(a.owner_email) : null,
      },
      ownerEmailed: a.owner_emailed,
      foundAt: iso(a.found_at)!,
      handledAt: iso(a.handled_at),
      // Who: the staff member's email, masked (as step 8's app history shows staff).
      handledBy: a.staff_email ? maskEmail(a.staff_email) : null,
      handledNote: a.handled_note,
    })),
    notHandled: Number(counted?.n ?? 0),
    nextBefore:
      found.length > limit && last ? `${last.cursor_at}_${last.id}` : null,
  };
}

/** Decision 9: staff mark an alert handled once, with an optional note; audited. */
export async function markKeyAlertHandled(
  db: Database,
  input: { id: string; staffUserId: string; note?: string; now?: Date },
): Promise<'handled' | 'already' | 'not_found'> {
  const now = input.now ?? new Date();
  const note = input.note?.trim() ? input.note.trim() : null;
  return db.transaction(async (tx) => {
    const [done] = await tx
      .update(developerKeyAlerts)
      .set({ handledAt: now, handledBy: input.staffUserId, handledNote: note })
      .where(
        and(
          eq(developerKeyAlerts.id, input.id),
          isNull(developerKeyAlerts.handledAt),
        ),
      )
      .returning({ id: developerKeyAlerts.id });
    if (!done) {
      const [exists] = await tx
        .select({ id: developerKeyAlerts.id })
        .from(developerKeyAlerts)
        .where(eq(developerKeyAlerts.id, input.id));
      return exists ? 'already' : 'not_found';
    }
    await recordAudit(tx, {
      staffUserId: input.staffUserId,
      action: 'api_key_alert.handled',
      permission: 'developers.manage',
      subjectType: 'developer_key_alert',
      subjectId: input.id,
      ...(note ? { reason: note } : {}),
      now,
    });
    return 'handled';
  });
}

/** Board O2: keys by how they start and their last four (case-sensitive), or by key id. */
export async function findKeysForStaff(
  db: Run,
  query: OpsKeyLookupQuery,
  now: Date = new Date(),
): Promise<OpsKeyRow[]> {
  let where: SQL;
  if ('keyId' in query) where = sql`k.public_id = ${query.keyId}`;
  else {
    const [, mode, kind] = /^tm_(test|live)_(sk|pk)_$/.exec(query.start)!;
    where = sql`k.mode = ${mode} AND k.kind = ${kind === 'sk' ? 'secret' : 'publishable'}
                AND k.last4 = ${query.last4} COLLATE "C"`;
  }
  const found = await rows<StaffKeyRecord>(
    db,
    sql`SELECT ${STAFF_KEY_COLUMNS}
        FROM api_keys k LEFT JOIN profiles p ON p.user_id = k.user_id
        WHERE ${where}
        ORDER BY k.created_at DESC, k.id DESC
        LIMIT ${OPS_KEY_LOOKUP_MAX}`,
  );
  // Each key's last 24 hours, in its own mode.
  const from = new Date(now.getTime() - DAY_MS);
  const out: OpsKeyRow[] = [];
  for (const mode of ['live', 'test'] as const) {
    const mine = found.filter((k) => k.mode === mode);
    const counts = await keyCounts(
      db,
      mine.map((k) => k.uuid),
      mode,
      from,
      now,
    );
    for (const record of mine)
      out.push(toKeyRow(record, counts.get(record.uuid)!, now));
  }
  const order = new Map(found.map((k, i) => [k.public_id, i]));
  return out.sort((a, b) => order.get(a.keyId)! - order.get(b.keyId)!);
}

/**
 * Decision 3: one person with `developers.manage`, a reason and a fresh code revokes a key at once.
 * Audited with the note; the owner is always emailed (to a verified address), the note word for word.
 * A key already revoked, or rolled out and past its overlap, is left as it is.
 */
export async function staffRevokeApiKey(
  db: Database,
  sealing: MailSealing,
  input: {
    keyId: string;
    staffUserId: string;
    reason: OpsKeyRevokeReason;
    note: string;
    now?: Date;
  },
): Promise<'revoked' | 'already' | 'not_found'> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const [key] = await tx
      .select({
        id: apiKeys.id,
        userId: apiKeys.userId,
        name: apiKeys.name,
        mode: apiKeys.mode,
        last4: apiKeys.last4,
        revokedAt: apiKeys.revokedAt,
        expiresAt: apiKeys.expiresAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.publicId, input.keyId))
      .for('update');
    if (!key) return 'not_found';
    if (key.revokedAt || (key.expiresAt && key.expiresAt <= now))
      return 'already';
    await tx
      .update(apiKeys)
      .set({
        revokedAt: now,
        revokedBy: input.staffUserId,
        revokedReason: input.reason,
      })
      .where(eq(apiKeys.id, key.id));
    await recordAudit(tx, {
      staffUserId: input.staffUserId,
      action: 'api_key.staff_revoke',
      permission: 'developers.manage',
      subjectType: 'api_key',
      subjectId: input.keyId,
      reason: withAuditChange(input.note, { reason: input.reason }),
      now,
    });
    const email = await ownerEmail(tx, key.userId);
    if (email)
      await enqueueMail(tx, sealing, {
        type: 'api_key_revoked_by_staff',
        to: email,
        userId: key.userId,
        data: {
          name: key.name,
          mode: key.mode,
          last4: key.last4,
          reason: input.note,
        },
        dedupeKey: `api_key_revoked_by_staff:${key.id}`,
        now,
      });
    return 'revoked';
  });
}
