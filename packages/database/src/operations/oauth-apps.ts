import { createHash, randomBytes } from 'node:crypto';
import {
  base62,
  OAUTH_REVIEW_NOTE_MAX,
  OAUTH_REVIEWED_FIELDS,
  OAUTH_STAFF_REASON_MAX,
  OAUTH_TOKEN_PREFIX,
  oauthAppInputSchema,
  oauthAppUpdateSchema,
  type ApiKeyMode,
  type AppReviewState,
  type OAuthAppInput,
  type OAuthAppKind,
  type OAuthAppList,
  type OAuthAppSaved,
  type OAuthAppUpdate,
  type OAuthAppView,
  type PublicApiScope,
} from '@tipme/contracts';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  auditEvents,
  collectTransfers,
  oauthAppLogos,
  oauthAppRevisions,
  oauthApps,
  oauthGrants,
  profiles,
  users,
  webhookEndpoints,
} from '../schema.js';
import {
  developerLimits,
  developerPlanOf,
  hashApiKey,
  withLiveKeyCode,
} from './api-keys.js';
import type { LiveKeyConfirm } from './developer-key-codes.js';
import type { AppFeeSetting } from '@tipme/domain';
import {
  appFeeCapInForce,
  appFeesOpen,
  feeColumnsOf,
  feeSettingOf,
} from './app-fee-settings.js';
import { recordAudit } from './audit.js';
import { refuseOwnRecord } from './own-record.js';
import { appBalanceIn } from './balance.js';
import { userOnCollect } from './collection-mode.js';
import { maskEmail } from './email-address.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { narrowAppGrantsIn, revokeGrantsIn } from './oauth-grants.js';
import {
  appWebhookEndpoints,
  failAppDeliveries,
  setAppWebhookEndpoint,
} from './webhooks.js';

/*
 * "Connect with TipMe" apps (public API step 8; spec "OAuth"). An app is owned by one account and
 * holds both modes. The client id (`app_…`) is its public id and is not a secret; a server app's
 * client secret (`tm_cs_…`) is shown once and kept only as its SHA-256 (as API keys are). After staff
 * approve an app, edits to its reviewed fields wait as a revision (decision 5) while the reviewed
 * values stay in force. Staff decisions are audited one-person actions (decision 11).
 */

export const OAUTH_SECRET_OVERLAP_MS = 24 * 3_600_000;

const newClientId = (): string => `app_${base62(randomBytes(18)).slice(-24)}`;
const newClientSecret = (): string =>
  `${OAUTH_TOKEN_PREFIX.secret}${base62(randomBytes(32))}`;

/**
 * The connected account's public id (`acct_…`): stable, opaque, never the user's UUID. A hash of
 * it, so no table is needed and nothing can be read back from it.
 */
export const accountPublicId = (userId: string): string =>
  `acct_${base62(createHash('sha256').update(`tipme-account:${userId}`).digest()).slice(0, 24)}`;

/** An app with what the token endpoint and the authorize check need (secret hashes included). */
export interface OAuthAppRecord {
  uuid: string;
  clientId: string;
  ownerUserId: string;
  name: string;
  logoUploadId: string | null;
  kind: OAuthAppKind;
  website: string;
  privacyUrl: string;
  redirectUris: string[];
  returnUrls: string[];
  scopes: PublicApiScope[];
  reviewState: AppReviewState;
  clientSecretHash: Buffer | null;
  previousSecretHash: Buffer | null;
  previousSecretUntil: Date | null;
  suspendedAt: Date | null;
  deletedAt: Date | null;
}

const recordColumns = {
  uuid: oauthApps.id,
  clientId: oauthApps.clientId,
  ownerUserId: oauthApps.ownerUserId,
  name: oauthApps.name,
  logoUploadId: oauthApps.logoUploadId,
  kind: oauthApps.kind,
  website: oauthApps.website,
  privacyUrl: oauthApps.privacyUrl,
  redirectUris: oauthApps.redirectUris,
  returnUrls: oauthApps.returnUrls,
  scopes: oauthApps.scopes,
  reviewState: oauthApps.reviewState,
  clientSecretHash: oauthApps.clientSecretHash,
  previousSecretHash: oauthApps.previousSecretHash,
  previousSecretUntil: oauthApps.previousSecretUntil,
  suspendedAt: oauthApps.suspendedAt,
  deletedAt: oauthApps.deletedAt,
};

const asRecord = (row: Record<keyof typeof recordColumns, unknown>) =>
  row as unknown as OAuthAppRecord;

/** An app by its client id, deleted ones included (the caller decides); null when unknown. */
export async function findAppByClientId(
  db: Database | Tx,
  clientId: string,
): Promise<OAuthAppRecord | null> {
  const [row] = await db
    .select(recordColumns)
    .from(oauthApps)
    .where(eq(oauthApps.clientId, clientId));
  return row ? asRecord(row) : null;
}

const viewColumns = {
  ...recordColumns,
  description: oauthApps.description,
  reviewNote: oauthApps.reviewNote,
  reviewSentAt: oauthApps.reviewSentAt,
  reviewReason: oauthApps.reviewReason,
  reviewedAt: oauthApps.reviewedAt,
  clientSecretLast4: oauthApps.clientSecretLast4,
  clientSecretMadeAt: oauthApps.clientSecretMadeAt,
  createdAt: oauthApps.createdAt,
  feeKind: oauthApps.feeKind,
  feeBps: oauthApps.feeBps,
  feeAmountMinor: oauthApps.feeAmountMinor,
};
type ViewRow = OAuthAppRecord & {
  description: string;
  reviewNote: string | null;
  reviewSentAt: Date | null;
  reviewReason: string | null;
  reviewedAt: Date | null;
  clientSecretLast4: string | null;
  clientSecretMadeAt: Date | null;
  createdAt: Date;
  feeKind: string;
  feeBps: number | null;
  feeAmountMinor: bigint | null;
};

const iso = (value: Date | null) => (value ? value.toISOString() : null);

/** Views for these apps, with their open revision, endpoints and connection counts. */
async function viewsOf(
  db: Database | Tx,
  rows: ViewRow[],
  now = new Date(),
): Promise<OAuthAppView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.uuid);
  // App fees (step 9, F1): whether fees are open (switch and a cap), never the cap itself.
  const feesOpen = await appFeesOpen(db, now);
  // I-3 (owner, 21 Dec 2026, option 1): whether each owner is on You collect (only they can charge
  // a fee). One account usually owns them all; each is read once.
  const owners = new Map<string, boolean>();
  for (const row of rows)
    if (!owners.has(row.ownerUserId))
      owners.set(row.ownerUserId, await userOnCollect(db, row.ownerUserId));
  const [revisions, endpoints, counts] = await Promise.all([
    db
      .select()
      .from(oauthAppRevisions)
      .where(inArray(oauthAppRevisions.appId, ids))
      .orderBy(desc(oauthAppRevisions.createdAt)),
    appWebhookEndpoints(db, ids),
    db
      .select({
        appId: oauthGrants.appId,
        mode: oauthGrants.mode,
        n: sql<number>`count(*)::int`,
      })
      .from(oauthGrants)
      .where(
        and(inArray(oauthGrants.appId, ids), isNull(oauthGrants.revokedAt)),
      )
      .groupBy(oauthGrants.appId, oauthGrants.mode),
  ]);
  return rows.map((row) => {
    const own = revisions.filter((r) => r.appId === row.uuid);
    const open = own.find((r) => r.decidedAt === null);
    const last = own.find((r) => r.decidedAt !== null);
    const count = (mode: ApiKeyMode) =>
      counts.find((c) => c.appId === row.uuid && c.mode === mode)?.n ?? 0;
    return {
      clientId: row.clientId,
      name: row.name,
      // A deleted app's logo is no longer served (round 5, N-3): its initials show.
      logoUploadId: row.deletedAt ? null : row.logoUploadId,
      kind: row.kind,
      website: row.website,
      privacyUrl: row.privacyUrl,
      redirectUris: row.redirectUris,
      returnUrls: row.returnUrls,
      scopes: row.scopes,
      description: row.description,
      fee: feeSettingOf({
        kind: row.feeKind,
        bps: row.feeBps,
        amountMinor: row.feeAmountMinor,
      }),
      feesOpen,
      ownerOnCollect: owners.get(row.ownerUserId) ?? false,
      reviewState: row.reviewState,
      reviewNote: row.reviewNote,
      reviewSentAt: iso(row.reviewSentAt),
      reviewReason: row.reviewReason,
      reviewedAt: iso(row.reviewedAt),
      suspendedAt: iso(row.suspendedAt),
      pendingRevision: open
        ? {
            name: open.name,
            logoUploadId: open.logoUploadId,
            website: open.website,
            privacyUrl: open.privacyUrl,
            redirectUris: open.redirectUris,
            returnUrls: open.returnUrls,
            scopes: open.scopes as PublicApiScope[],
            sentAt: (open.sentAt ?? open.createdAt).toISOString(),
          }
        : null,
      rejectedRevision:
        !open && last && last.decision === 'rejected' && last.decidedAt
          ? { reason: last.reason, decidedAt: last.decidedAt.toISOString() }
          : null,
      secretLast4: row.clientSecretLast4,
      secretMadeAt: iso(row.clientSecretMadeAt),
      previousSecretUntil:
        row.previousSecretHash &&
        row.previousSecretUntil &&
        row.previousSecretUntil > now
          ? row.previousSecretUntil.toISOString()
          : null,
      webhooks: endpoints.get(row.uuid) ?? { test: null, live: null },
      connections: { live: count('live'), test: count('test') },
      createdAt: row.createdAt.toISOString(),
      // Round 5 (N-3): only a deleted app still holding money is ever read (see deletedWithMoney).
      ...(row.deletedAt ? { deletedAt: row.deletedAt.toISOString() } : {}),
    };
  });
}

const ownApp = (ownerUserId: string, clientId: string) =>
  and(
    eq(oauthApps.ownerUserId, ownerUserId),
    eq(oauthApps.clientId, clientId),
    isNull(oauthApps.deletedAt),
  );

/** One account's apps take turns (the limit, edits, deletes). */
export async function lockOwner(tx: Tx, ownerUserId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`oauth_apps:${ownerUserId}`}, 0))`,
  );
}

/** The owner's app under a row lock, or OAUTH_APP_NOT_FOUND. */
async function lockOwnApp(
  tx: Tx,
  ownerUserId: string,
  clientId: string,
): Promise<ViewRow> {
  const [row] = await tx
    .select(viewColumns)
    .from(oauthApps)
    .where(ownApp(ownerUserId, clientId))
    .for('update');
  if (!row) throw new OperationError('OAUTH_APP_NOT_FOUND');
  return row as unknown as ViewRow;
}

async function readOwnView(
  db: Database | Tx,
  ownerUserId: string,
  clientId: string,
): Promise<OAuthAppView | null> {
  const [row] = await db
    .select(viewColumns)
    .from(oauthApps)
    .where(ownApp(ownerUserId, clientId));
  if (!row) return null;
  const [view] = await viewsOf(db, [row as unknown as ViewRow]);
  return view ?? null;
}

function parsedInput(input: OAuthAppInput): OAuthAppInput {
  const parsed = oauthAppInputSchema.safeParse(input);
  if (!parsed.success)
    throw new OperationError(
      'INVALID_INPUT',
      String(parsed.error.issues[0]?.path[0] ?? 'app'),
    );
  return parsed.data;
}

/**
 * A logo id must name an upload this account made (fix round 1, M-13): never another account's, never
 * one that doesn't exist. INVALID_INPUT `logoUploadId` otherwise.
 */
async function checkLogo(
  tx: Tx,
  ownerUserId: string,
  logoUploadId: string | null | undefined,
): Promise<void> {
  if (!logoUploadId) return;
  const [row] = await tx
    .select({ id: oauthAppLogos.id })
    .from(oauthAppLogos)
    .where(
      and(
        eq(oauthAppLogos.id, logoUploadId),
        eq(oauthAppLogos.ownerUserId, ownerUserId),
      ),
    );
  if (!row) throw new OperationError('INVALID_INPUT', 'logoUploadId');
}

/** Keeps an uploaded logo (already re-encoded by the API) for its owner; its id, for the app form. */
export async function saveAppLogo(
  db: Database,
  {
    ownerUserId,
    webp,
    now = new Date(),
  }: { ownerUserId: string; webp: Buffer; now?: Date },
): Promise<string> {
  const id = newId();
  await db
    .insert(oauthAppLogos)
    .values({ id, ownerUserId, bytes: webp, createdAt: now });
  return id;
}

/** A logo's bytes by its id (an unguessable UUID), or null. */
export async function appLogoFor(
  db: Database,
  id: string,
): Promise<Buffer | null> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  )
    return null;
  const [row] = await db
    .select({ bytes: oauthAppLogos.bytes })
    .from(oauthAppLogos)
    .where(eq(oauthAppLogos.id, id));
  return row?.bytes ?? null;
}

/**
 * A logo as the public route serves it (fix round 2, N-3): only while an app that works names it, as
 * its logo or in its waiting changes (Ops sees those). A suspended or deleted app's logo, an upload no
 * app names yet (the form previews its own copy and uploads on save) and a stopped owner's are null:
 * the route answers 404 and every screen shows the app's first letter instead.
 */
export async function publicAppLogo(
  db: Database,
  id: string,
): Promise<Buffer | null> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  )
    return null;
  const found = await db.execute<{ bytes: Buffer }>(sql`
    SELECT l.bytes FROM ${oauthAppLogos} l
      JOIN ${users} u ON u.id = l.owner_user_id
     WHERE l.id = ${id} AND u.status = 'active' AND u.deleted_at IS NULL
       AND EXISTS (
         SELECT 1 FROM ${oauthApps} a
          WHERE a.deleted_at IS NULL AND a.review_state <> 'suspended'
            AND (a.logo_upload_id = l.id::text OR EXISTS (
              SELECT 1 FROM ${oauthAppRevisions} r
               WHERE r.app_id = a.id AND r.decided_at IS NULL
                 AND r.logo_upload_id = l.id::text)))`);
  const bytes = found.rows[0]?.bytes;
  return bytes ? Buffer.from(bytes) : null;
}

/**
 * Makes an app under the owner's lock, counted against the plan's `oauth_apps` (deleted apps don't
 * count; APP_LIMIT_REACHED). A server app's secret and any webhook secrets are returned this once.
 */
export async function createOAuthApp(
  db: Database,
  sealing: MailSealing,
  {
    ownerUserId,
    input,
    confirm,
    now = new Date(),
  }: {
    ownerUserId: string;
    input: OAuthAppInput;
    /**
     * A server app's secret works for live connections (fix round 1, I-1): with this, the hold, the
     * emailed live key code and the notice apply, as for a live key. The dashboard always sends it.
     */
    confirm?: LiveKeyConfirm;
    now?: Date;
  },
): Promise<OAuthAppSaved> {
  const app = parsedInput(input);
  const secret = app.kind === 'server' ? newClientSecret() : null;
  const clientId = newClientId();
  const webhookSecrets: OAuthAppSaved['webhookSecrets'] = {};
  const run = async (tx: Tx) => {
    await lockOwner(tx, ownerUserId);
    await checkLogo(tx, ownerUserId, app.logoUploadId);
    if (app.fee) {
      await refuseOwnerNotCollect(tx, ownerUserId, app.fee);
      await refuseAboveCap(tx, app.fee, now);
    }
    const [{ held }] = (await tx
      .select({ held: sql<number>`count(*)::int` })
      .from(oauthApps)
      .where(
        and(
          eq(oauthApps.ownerUserId, ownerUserId),
          isNull(oauthApps.deletedAt),
        ),
      )) as [{ held: number }];
    const limits = await developerLimits(
      tx,
      await developerPlanOf(tx, ownerUserId),
    );
    if (held >= limits.oauth_apps)
      throw new OperationError('APP_LIMIT_REACHED');
    const uuid = newId();
    await tx.insert(oauthApps).values({
      id: uuid,
      clientId,
      ownerUserId,
      name: app.name,
      logoUploadId: app.logoUploadId,
      kind: app.kind,
      website: app.website,
      privacyUrl: app.privacyUrl,
      redirectUris: app.redirectUris,
      returnUrls: app.returnUrls,
      scopes: app.scopes,
      description: app.description,
      ...(app.fee ? appFeeColumnsOf(app.fee) : {}),
      clientSecretHash: secret ? hashApiKey(secret) : null,
      clientSecretLast4: secret ? secret.slice(-4) : null,
      clientSecretMadeAt: secret ? now : null,
      createdAt: now,
      updatedAt: now,
    });
    for (const [mode, url] of [
      ['test', app.webhookUrlTest],
      ['live', app.webhookUrlLive],
    ] as const) {
      if (url === null) continue;
      const made = await setAppWebhookEndpoint(tx, sealing, {
        appUuid: uuid,
        ownerUserId,
        mode,
        url,
        now,
      });
      if (made) webhookSecrets[mode] = made;
    }
  };
  // A live webhook address gets connected accounts' live events (fix round 2): gated as a secret is.
  if ((secret || app.webhookUrlLive !== null) && confirm)
    await withLiveKeyCode(
      db,
      {
        userId: ownerUserId,
        confirm,
        now,
        notice: secret
          ? {
              name: app.name,
              last4: secret.slice(-4),
              how: 'app_secret_made',
              dedupe: `app_secret:${clientId}:${now.toISOString()}`,
            }
          : {
              name: app.name,
              last4: clientId.slice(-4),
              how: 'app_webhook_live',
              host: new URL(app.webhookUrlLive!).hostname,
              dedupe: `app_webhook:${clientId}:${now.toISOString()}`,
            },
      },
      run,
    );
  else await db.transaction(run);
  const view = await readOwnView(db, ownerUserId, clientId);
  return { app: view!, clientSecret: secret, webhookSecrets };
}

/** The owner's apps (newest first), with the plan and its limit. */
export async function listOwnerApps(
  db: Database,
  ownerUserId: string,
): Promise<OAuthAppList> {
  const rows = await db
    .select(viewColumns)
    .from(oauthApps)
    .where(
      and(eq(oauthApps.ownerUserId, ownerUserId), isNull(oauthApps.deletedAt)),
    )
    .orderBy(desc(oauthApps.createdAt), desc(oauthApps.id));
  const plan = await developerPlanOf(db, ownerUserId);
  const limits = await developerLimits(db, plan);
  return {
    apps: await viewsOf(db, rows as unknown as ViewRow[]),
    deleted: await viewsOf(db, await deletedWithMoney(db, ownerUserId)),
    plan,
    limit: limits.oauth_apps,
  };
}

/**
 * Round 5 (N-3): the owner's deleted apps that still have money with them (newest first). Deletion
 * is refused while an app has money (I-4), but a payment already under way, or a lost dispute
 * after, can still land on it; its owner must still see that and withdraw it, so these stay readable
 * (App earnings only) until nothing is left. Optionally one app, by its client id.
 */
async function deletedWithMoney(
  db: Database | Tx,
  ownerUserId: string,
  clientId?: string,
): Promise<ViewRow[]> {
  const rows = (await db
    .select(viewColumns)
    .from(oauthApps)
    .where(
      and(
        eq(oauthApps.ownerUserId, ownerUserId),
        isNotNull(oauthApps.deletedAt),
        clientId === undefined ? undefined : eq(oauthApps.clientId, clientId),
      ),
    )
    .orderBy(
      desc(oauthApps.deletedAt),
      desc(oauthApps.id),
    )) as unknown as ViewRow[];
  const kept: ViewRow[] = [];
  for (const row of rows)
    if (await appHasEarnings(db, row.uuid)) kept.push(row);
  return kept;
}

/**
 * One of the owner's apps, or null (another account's reads as none). A deleted app reads only
 * while it still has money with it (round 5, N-3), marked by `deletedAt`.
 */
export async function findOwnerApp(
  db: Database,
  ownerUserId: string,
  clientId: string,
): Promise<OAuthAppView | null> {
  const live = await readOwnView(db, ownerUserId, clientId);
  if (live) return live;
  const [row] = await deletedWithMoney(db, ownerUserId, clientId);
  if (!row) return null;
  const [view] = await viewsOf(db, [row]);
  return view ?? null;
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/**
 * Edits an app. Webhook URLs and the description save at once. Reviewed fields (decision 5): on a
 * reviewed app they go into the open revision (made, or replaced), sent to staff now, while the
 * reviewed values stay in force; on an app under review they take it out of the queue (back to
 * draft); otherwise they save in place. A suspended app can't be edited.
 */
export async function updateOAuthApp(
  db: Database,
  sealing: MailSealing,
  {
    ownerUserId,
    clientId,
    patch,
    confirm,
    gateLiveWebhook = false,
    now = new Date(),
  }: {
    ownerUserId: string;
    clientId: string;
    patch: OAuthAppUpdate;
    /** The live key code, for adding or changing the live webhook address (fix round 2). */
    confirm?: LiveKeyConfirm;
    /**
     * The dashboard's edits (fix round 2): adding or changing the live webhook address takes the
     * live key gates (the hold, the code, the notice), as a client secret does. Without `confirm` such
     * an edit is refused with CODE_INVALID and nothing changes. Removing it, or setting the same
     * address again, needs nothing; nor do test webhooks.
     */
    gateLiveWebhook?: boolean;
    now?: Date;
  },
): Promise<OAuthAppSaved> {
  const parsed = oauthAppUpdateSchema.safeParse(patch);
  if (!parsed.success)
    throw new OperationError(
      'INVALID_INPUT',
      String(parsed.error.issues[0]?.path[0] ?? 'app'),
    );
  const { emailCode: _code, ...edit } = parsed.data;
  void _code;
  const webhookSecrets: OAuthAppSaved['webhookSecrets'] = {};
  const liveChange = async (executor: Database | Tx, appUuid: string) =>
    typeof edit.webhookUrlLive === 'string' &&
    edit.webhookUrlLive !== (await liveWebhookUrl(executor, appUuid));
  let gated = false;
  const run = async (tx: Tx) => {
    await lockOwner(tx, ownerUserId);
    const app = await lockOwnApp(tx, ownerUserId, clientId);
    // Checked again under the lock: a change the gate didn't see is refused.
    if (gateLiveWebhook && !gated && (await liveChange(tx, app.uuid)))
      throw new OperationError('CODE_INVALID');
    if (app.reviewState === 'suspended')
      throw new OperationError('OAUTH_APP_STATE');
    await checkLogo(tx, ownerUserId, edit.logoUploadId);
    if (edit.fee !== undefined) {
      await refuseOwnerNotCollect(tx, ownerUserId, edit.fee);
      await refuseAboveCap(tx, edit.fee, now);
    }
    const [open] = await tx
      .select()
      .from(oauthAppRevisions)
      .where(
        and(
          eq(oauthAppRevisions.appId, app.uuid),
          isNull(oauthAppRevisions.decidedAt),
        ),
      )
      .for('update');
    // What the reviewed fields would be after this edit (on top of a waiting revision, if any).
    const base = open ?? app;
    const next = {
      name: edit.name ?? base.name,
      logoUploadId:
        edit.logoUploadId !== undefined ? edit.logoUploadId : base.logoUploadId,
      website: edit.website ?? base.website,
      privacyUrl: edit.privacyUrl ?? base.privacyUrl,
      redirectUris: edit.redirectUris ?? base.redirectUris,
      returnUrls: edit.returnUrls ?? base.returnUrls,
      scopes: (edit.scopes ?? base.scopes) as string[],
    };
    const reviewedChanged = OAUTH_REVIEWED_FIELDS.some((field) => {
      const value = next[field];
      const current = (app as unknown as Record<string, unknown>)[field];
      return Array.isArray(value)
        ? !sameList(value, current as string[])
        : value !== (current ?? null);
    });
    const touched = OAUTH_REVIEWED_FIELDS.some((f) => edit[f] !== undefined);
    if (app.reviewState === 'reviewed') {
      if (touched && reviewedChanged) {
        if (open)
          await tx
            .update(oauthAppRevisions)
            .set({ ...next, sentAt: now })
            .where(eq(oauthAppRevisions.id, open.id));
        else
          await tx.insert(oauthAppRevisions).values({
            id: newId(),
            appId: app.uuid,
            ...next,
            sentAt: now,
            createdAt: now,
          });
      } else if (touched && open) {
        // Edited back to the reviewed values: nothing waits any more.
        await tx
          .update(oauthAppRevisions)
          .set({ decidedAt: now, decision: 'withdrawn' })
          .where(eq(oauthAppRevisions.id, open.id));
      }
    } else if (touched && reviewedChanged) {
      await tx
        .update(oauthApps)
        .set({
          ...next,
          ...(app.reviewState === 'under' ? { reviewState: 'draft' } : {}),
        })
        .where(eq(oauthApps.id, app.uuid));
      // Fewer scopes reach the app's connections at once (fix round 1, I-3).
      await narrowAppGrantsIn(tx, {
        appUuid: app.uuid,
        scopes: next.scopes,
        now,
      });
    }
    await tx
      .update(oauthApps)
      .set({
        ...(edit.description !== undefined
          ? { description: edit.description }
          : {}),
        // App fees (step 9, decision 3): grants keep the fee each person allowed; a raise shows
        // the consent screen again at their next connection, a cut applies at once (min).
        ...(edit.fee !== undefined ? appFeeColumnsOf(edit.fee) : {}),
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
    for (const [mode, url] of [
      ['test', edit.webhookUrlTest],
      ['live', edit.webhookUrlLive],
    ] as const) {
      if (url === undefined) continue;
      const made = await setAppWebhookEndpoint(tx, sealing, {
        appUuid: app.uuid,
        ownerUserId,
        mode,
        url,
        now,
      });
      if (made) webhookSecrets[mode] = made;
    }
  };
  const [named] = gateLiveWebhook
    ? await db
        .select({ uuid: oauthApps.id, name: oauthApps.name })
        .from(oauthApps)
        .where(ownApp(ownerUserId, clientId))
    : [];
  if (gateLiveWebhook && !named)
    throw new OperationError('OAUTH_APP_NOT_FOUND');
  if (named && (await liveChange(db, named.uuid))) {
    if (!confirm) throw new OperationError('CODE_INVALID');
    gated = true;
    await withLiveKeyCode(
      db,
      {
        userId: ownerUserId,
        confirm,
        now,
        notice: {
          name: named.name,
          last4: clientId.slice(-4),
          how: 'app_webhook_live',
          host: new URL(edit.webhookUrlLive as string).hostname,
          dedupe: `app_webhook:${clientId}:${now.toISOString()}`,
        },
      },
      run,
    );
  } else await db.transaction(run);
  const view = await readOwnView(db, ownerUserId, clientId);
  return { app: view!, clientSecret: null, webhookSecrets };
}

/** The app's live webhook address, or null (fix round 2). */
async function liveWebhookUrl(
  db: Database | Tx,
  appUuid: string,
): Promise<string | null> {
  const [row] = await db
    .select({ url: webhookEndpoints.url })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.appId, appUuid),
        eq(webhookEndpoints.mode, 'live'),
        isNull(webhookEndpoints.deletedAt),
      ),
    );
  return row?.url ?? null;
}

/**
 * A new client secret, returned this once. `keepOld`: the old one still authenticates for 24 hours;
 * otherwise it stops now. Public apps have none (OAUTH_APP_STATE).
 */
export async function rollOAuthAppSecret(
  db: Database,
  {
    ownerUserId,
    clientId,
    keepOld,
    confirm,
    now = new Date(),
  }: {
    ownerUserId: string;
    clientId: string;
    keepOld: boolean;
    /** As createOAuthApp (fix round 1, I-1): the hold, the emailed code and the notice. */
    confirm?: LiveKeyConfirm;
    now?: Date;
  },
): Promise<OAuthAppSaved> {
  const secret = newClientSecret();
  const run = async (tx: Tx) => {
    const app = await lockOwnApp(tx, ownerUserId, clientId);
    if (app.kind !== 'server') throw new OperationError('OAUTH_APP_STATE');
    if (app.reviewState === 'suspended')
      throw new OperationError('OAUTH_APP_STATE');
    await tx
      .update(oauthApps)
      .set({
        clientSecretHash: hashApiKey(secret),
        clientSecretLast4: secret.slice(-4),
        clientSecretMadeAt: now,
        previousSecretHash: keepOld ? app.clientSecretHash : null,
        previousSecretUntil: keepOld
          ? new Date(now.getTime() + OAUTH_SECRET_OVERLAP_MS)
          : null,
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
    return app.name;
  };
  if (confirm) {
    // The notice names the app; read before the code is spent so a wrong client id costs no try.
    const [named] = await db
      .select({ name: oauthApps.name })
      .from(oauthApps)
      .where(ownApp(ownerUserId, clientId));
    if (!named) throw new OperationError('OAUTH_APP_NOT_FOUND');
    await withLiveKeyCode(
      db,
      {
        userId: ownerUserId,
        confirm,
        now,
        notice: {
          name: named.name,
          last4: secret.slice(-4),
          how: 'app_secret_rolled',
          dedupe: `app_secret:${clientId}:${now.toISOString()}`,
        },
      },
      run,
    );
  } else await db.transaction(run);
  const view = await readOwnView(db, ownerUserId, clientId);
  return { app: view!, clientSecret: secret, webhookSecrets: {} };
}

/** Whether the app has any money: App earnings not ₦0, or any of its money still moving. */
async function appHasEarnings(
  tx: Database | Tx,
  oauthAppId: string,
): Promise<boolean> {
  const balance = await appBalanceIn(tx, oauthAppId);
  if (
    balance.balanceMinor !== 0n ||
    balance.heldMinor !== 0n ||
    balance.reservedMinor !== 0n
  )
    return true;
  const [moving] = await tx
    .select({ id: collectTransfers.id })
    .from(collectTransfers)
    .where(
      and(
        eq(collectTransfers.oauthAppId, oauthAppId),
        notInArray(collectTransfers.status, ['paid', 'cancelled']),
      ),
    )
    .limit(1);
  return Boolean(moving);
}

/**
 * Closing an account waits until none of the person's apps, deleted ones included, has money of
 * theirs in it or on its way. As with a page, an app that owes (a balance below zero) doesn't stop
 * it. Each app's row is locked, as its withdrawals and disputes lock it.
 */
export async function refuseWhileAppsHoldMoney(
  tx: Tx,
  ownerUserId: string,
): Promise<void> {
  const apps = await tx
    .select({ id: oauthApps.id })
    .from(oauthApps)
    .where(eq(oauthApps.ownerUserId, ownerUserId))
    .orderBy(oauthApps.id)
    .for('update');
  for (const app of apps) {
    const { balanceMinor } = await appBalanceIn(tx, app.id);
    if (balanceMinor >= 0n && (await appHasEarnings(tx, app.id)))
      throw new OperationError('OAUTH_APP_HAS_EARNINGS');
  }
}

/**
 * Deletes an app: every connection ends at once (each app gets `app.authorization.revoked` with
 * reason `deleted`), its open checkouts expire, and its client id never works again. Its endpoints
 * stay to send those last events.
 */
export async function deleteOAuthApp(
  db: Database,
  ownerUserId: string,
  clientId: string,
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockOwner(tx, ownerUserId);
    const app = await lockOwnApp(tx, ownerUserId, clientId);
    // A suspended app stays, for Ops and the audit (fix round 1, M-4): its owner can't delete it away.
    if (app.reviewState === 'suspended')
      throw new OperationError('OAUTH_APP_STATE');
    // App fees (review I-4, Ruling: refuse, the simpler way): an app whose App earnings aren't ₦0
    // stays, so its money stays readable and withdrawable and a deficit never escapes: money
    // Ready, fees still on their way to the owner, a withdrawal or a transfer back in flight, or
    // a balance below zero. Under the app row's lock, which withdrawals and disputes take too.
    if (await appHasEarnings(tx, app.uuid))
      throw new OperationError('OAUTH_APP_HAS_EARNINGS');
    await revokeGrantsIn(tx, {
      where: and(
        eq(oauthGrants.appId, app.uuid),
        isNull(oauthGrants.revokedAt),
      ),
      reason: 'deleted',
      now,
    });
    await tx
      .update(oauthApps)
      .set({
        deletedAt: now,
        clientSecretHash: null,
        previousSecretHash: null,
        previousSecretUntil: null,
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
  });
}

/** Sends a draft or rejected app to staff with the developer's note. */
export async function sendForReview(
  db: Database,
  {
    ownerUserId,
    clientId,
    note,
    now = new Date(),
  }: { ownerUserId: string; clientId: string; note: string; now?: Date },
): Promise<OAuthAppView> {
  const text = note.trim();
  if (text.length < 1 || text.length > OAUTH_REVIEW_NOTE_MAX)
    throw new OperationError('INVALID_INPUT', 'note');
  await db.transaction(async (tx) => {
    const app = await lockOwnApp(tx, ownerUserId, clientId);
    if (app.reviewState !== 'draft' && app.reviewState !== 'rejected')
      throw new OperationError('OAUTH_APP_STATE');
    await tx
      .update(oauthApps)
      .set({
        reviewState: 'under',
        reviewNote: text,
        reviewSentAt: now,
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
  });
  return (await readOwnView(db, ownerUserId, clientId))!;
}

function staffReason(reason: string | null, required: boolean): string | null {
  const text = reason?.trim() ?? '';
  if (required && text.length < 1)
    throw new OperationError('INVALID_INPUT', 'reason');
  if (text.length > OAUTH_STAFF_REASON_MAX)
    throw new OperationError('INVALID_INPUT', 'reason');
  return text || null;
}

/** What a staff decision changed, for the email to the developer. */
export interface AppDecision {
  appUuid: string;
  clientId: string;
  appName: string;
  ownerUserId: string;
  /** What was decided: the app itself, or its waiting changes. */
  subject: 'app' | 'changes';
  reason: string | null;
}

async function lockAppForStaff(tx: Tx, clientId: string): Promise<ViewRow> {
  const [row] = await tx
    .select(viewColumns)
    .from(oauthApps)
    .where(and(eq(oauthApps.clientId, clientId), isNull(oauthApps.deletedAt)))
    .for('update');
  if (!row) throw new OperationError('OAUTH_APP_NOT_FOUND');
  return row as unknown as ViewRow;
}

/**
 * Staff approve or reject an app under review, or a reviewed app's waiting changes (approving copies
 * them in). A reject needs a reason (≤ 500). Audited as `developer_app.approved` / `.rejected`.
 */
export async function decideReview(
  db: Database,
  {
    clientId,
    staffUserId,
    decision,
    reason,
    now = new Date(),
  }: {
    clientId: string;
    staffUserId: string;
    decision: 'approve' | 'reject';
    reason: string | null;
    now?: Date;
  },
): Promise<AppDecision> {
  const why = staffReason(reason, decision === 'reject');
  return db.transaction(async (tx) => {
    const app = await lockAppForStaff(tx, clientId);
    if (decision === 'approve')
      await refuseOwnRecord(tx, {
        staffUserId,
        owners: [app.ownerUserId],
        permission: 'developers.manage',
      });
    let subject: AppDecision['subject'];
    if (app.reviewState === 'under') {
      subject = 'app';
      await tx
        .update(oauthApps)
        .set(
          decision === 'approve'
            ? {
                reviewState: 'reviewed',
                reviewedAt: now,
                reviewedBy: staffUserId,
                reviewReason: null,
                updatedAt: now,
              }
            : { reviewState: 'rejected', reviewReason: why, updatedAt: now },
        )
        .where(eq(oauthApps.id, app.uuid));
    } else if (app.reviewState === 'reviewed') {
      const [open] = await tx
        .select()
        .from(oauthAppRevisions)
        .where(
          and(
            eq(oauthAppRevisions.appId, app.uuid),
            isNull(oauthAppRevisions.decidedAt),
          ),
        )
        .for('update');
      if (!open) throw new OperationError('OAUTH_APP_STATE');
      subject = 'changes';
      await tx
        .update(oauthAppRevisions)
        .set({
          decidedAt: now,
          decision: decision === 'approve' ? 'approved' : 'rejected',
          decidedBy: staffUserId,
          reason: why,
        })
        .where(eq(oauthAppRevisions.id, open.id));
      if (decision === 'approve')
        await tx
          .update(oauthApps)
          .set({
            name: open.name,
            logoUploadId: open.logoUploadId,
            website: open.website,
            privacyUrl: open.privacyUrl,
            redirectUris: open.redirectUris,
            returnUrls: open.returnUrls,
            scopes: open.scopes,
            reviewedAt: now,
            reviewedBy: staffUserId,
            updatedAt: now,
          })
          .where(eq(oauthApps.id, app.uuid));
      // Approved changes that drop scopes narrow every connection at once (fix round 1, I-3).
      if (decision === 'approve')
        await narrowAppGrantsIn(tx, {
          appUuid: app.uuid,
          scopes: open.scopes,
          now,
        });
    } else throw new OperationError('OAUTH_APP_STATE');
    await recordAudit(tx, {
      staffUserId,
      action:
        decision === 'approve'
          ? 'developer_app.approved'
          : 'developer_app.rejected',
      permission: 'developers.manage',
      subjectType: 'developer_app',
      subjectId: app.clientId,
      reason: why ?? undefined,
      now,
    });
    return {
      appUuid: app.uuid,
      clientId: app.clientId,
      appName: app.name,
      ownerUserId: app.ownerUserId,
      subject,
      reason: why,
    };
  });
}

/**
 * Suspends an app (a reason, ≤ 500): every grant ends at once with reason `suspended` (so its tokens
 * stop and its open checkouts expire), with no event to the app. Audited.
 */
export async function suspendApp(
  db: Database,
  {
    clientId,
    staffUserId,
    reason,
    now = new Date(),
  }: { clientId: string; staffUserId: string; reason: string; now?: Date },
): Promise<AppDecision> {
  const why = staffReason(reason, true);
  return db.transaction(async (tx) => {
    const app = await lockAppForStaff(tx, clientId);
    if (app.reviewState === 'suspended')
      throw new OperationError('OAUTH_APP_STATE');
    await tx
      .update(oauthApps)
      .set({
        reviewState: 'suspended',
        stateBeforeSuspension: app.reviewState,
        suspendedAt: now,
        reviewReason: why,
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
    await revokeGrantsIn(tx, {
      where: and(
        eq(oauthGrants.appId, app.uuid),
        isNull(oauthGrants.revokedAt),
      ),
      reason: 'suspended',
      now,
    });
    // Deliveries already queued to its endpoints are not sent (fix round 1, M-5).
    await failAppDeliveries(tx, { appUuid: app.uuid });
    await recordAudit(tx, {
      staffUserId,
      action: 'developer_app.suspended',
      permission: 'developers.manage',
      subjectType: 'developer_app',
      subjectId: app.clientId,
      reason: why ?? undefined,
      now,
    });
    return {
      appUuid: app.uuid,
      clientId: app.clientId,
      appName: app.name,
      ownerUserId: app.ownerUserId,
      subject: 'app',
      reason: why,
    };
  });
}

/**
 * Restores a suspended app to the state it had (a reason). Grants the suspension cut come back, unless
 * the person connected it again since; tokens that ran out meanwhile stay ended. Audited.
 */
export async function restoreApp(
  db: Database,
  {
    clientId,
    staffUserId,
    reason,
    now = new Date(),
  }: { clientId: string; staffUserId: string; reason: string; now?: Date },
): Promise<AppDecision> {
  const why = staffReason(reason, true);
  return db.transaction(async (tx) => {
    const app = await lockAppForStaff(tx, clientId);
    if (app.reviewState !== 'suspended')
      throw new OperationError('OAUTH_APP_STATE');
    await refuseOwnRecord(tx, {
      staffUserId,
      owners: [app.ownerUserId],
      permission: 'developers.manage',
    });
    const [before] = await tx
      .select({ state: oauthApps.stateBeforeSuspension })
      .from(oauthApps)
      .where(eq(oauthApps.id, app.uuid));
    await tx
      .update(oauthApps)
      .set({
        reviewState: before?.state ?? 'draft',
        stateBeforeSuspension: null,
        suspendedAt: null,
        reviewReason: null,
        updatedAt: now,
      })
      .where(eq(oauthApps.id, app.uuid));
    // The ones the suspension cut, not hidden by the person, with no newer active grant beside them.
    await tx.execute(sql`
      UPDATE ${oauthGrants} AS g SET revoked_at = NULL, revoked_reason = NULL
      WHERE g.app_id = ${app.uuid} AND g.revoked_reason = 'suspended' AND g.hidden_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM ${oauthGrants} AS o
          WHERE o.app_id = g.app_id AND o.user_id = g.user_id AND o.mode = g.mode
            AND o.revoked_at IS NULL
        )`);
    await recordAudit(tx, {
      staffUserId,
      action: 'developer_app.restored',
      permission: 'developers.manage',
      subjectType: 'developer_app',
      subjectId: app.clientId,
      reason: why ?? undefined,
      now,
    });
    return {
      appUuid: app.uuid,
      clientId: app.clientId,
      appName: app.name,
      ownerUserId: app.ownerUserId,
      subject: 'app',
      reason: why,
    };
  });
}

/** One app in the Ops queue: the owner as handle and plan, never an email. */
export interface OpsAppRow {
  clientId: string;
  name: string;
  ownerHandle: string | null;
  ownerPlan: 'free' | 'pro' | 'business_pro';
  scopes: PublicApiScope[];
  website: string;
  reviewState: AppReviewState;
  /** Changes waiting on a reviewed app. */
  changes: boolean;
  sentAt: string | null;
  suspendedAt: string | null;
}

export const OPS_APP_FILTERS = [
  'under',
  'reviewed',
  'rejected',
  'suspended',
  'all',
] as const;
export type OpsAppFilter = (typeof OPS_APP_FILTERS)[number];

/**
 * The Ops review queue, oldest first. `under` holds apps sent for review and reviewed apps with
 * changes waiting. `q` matches the app name, client id or the owner's @handle.
 */
export async function listReviewQueue(
  db: Database,
  { state, q }: { state: OpsAppFilter; q?: string },
): Promise<OpsAppRow[]> {
  const openRevision = sql<boolean>`EXISTS (SELECT 1 FROM ${oauthAppRevisions} r WHERE r.app_id = ${oauthApps.id} AND r.decided_at IS NULL)`;
  const revisionSent = sql<Date | null>`(SELECT max(r.sent_at) FROM ${oauthAppRevisions} r WHERE r.app_id = ${oauthApps.id} AND r.decided_at IS NULL)`;
  const filter =
    state === 'all'
      ? undefined
      : state === 'under'
        ? or(
            eq(oauthApps.reviewState, 'under'),
            and(eq(oauthApps.reviewState, 'reviewed'), openRevision),
          )
        : eq(oauthApps.reviewState, state);
  const term = q?.trim().replace(/^@/, '');
  const search = term
    ? or(
        ilike(oauthApps.name, `%${term.replace(/[%_\\]/g, '\\$&')}%`),
        eq(oauthApps.clientId, term),
        eq(profiles.handle, term.toLowerCase()),
      )
    : undefined;
  const rows = await db
    .select({
      clientId: oauthApps.clientId,
      name: oauthApps.name,
      ownerUserId: oauthApps.ownerUserId,
      ownerHandle: profiles.handle,
      scopes: oauthApps.scopes,
      website: oauthApps.website,
      reviewState: oauthApps.reviewState,
      changes: openRevision,
      sentAt:
        sql<Date | null>`coalesce(${revisionSent}, ${oauthApps.reviewSentAt})`.mapWith(
          (value: string | Date | null) =>
            value === null ? null : new Date(value),
        ),
      suspendedAt: oauthApps.suspendedAt,
      createdAt: oauthApps.createdAt,
    })
    .from(oauthApps)
    .leftJoin(profiles, eq(profiles.userId, oauthApps.ownerUserId))
    .where(and(isNull(oauthApps.deletedAt), filter, search))
    .orderBy(
      asc(
        sql`coalesce(${revisionSent}, ${oauthApps.reviewSentAt}, ${oauthApps.createdAt})`,
      ),
      asc(oauthApps.id),
    )
    .limit(200);
  const plans = new Map<string, OpsAppRow['ownerPlan']>();
  for (const id of new Set(rows.map((row) => row.ownerUserId)))
    plans.set(id, await developerPlanOf(db, id));
  return rows.map((row) => ({
    clientId: row.clientId,
    name: row.name,
    ownerHandle: row.ownerHandle,
    ownerPlan: plans.get(row.ownerUserId) ?? 'free',
    scopes: row.scopes as PublicApiScope[],
    website: row.website,
    reviewState: row.reviewState as AppReviewState,
    changes: Boolean(row.changes),
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    suspendedAt: iso(row.suspendedAt),
  }));
}

/** One app for Ops: its view, the owner as handle and plan, and the audited history. */
export async function findAppForOps(
  db: Database,
  clientId: string,
): Promise<{
  app: OAuthAppView;
  ownerHandle: string | null;
  ownerPlan: 'free' | 'pro' | 'business_pro';
  ownerSince: string | null;
  history: OpsAppHistoryEntry[];
  /** Step 9, board F9: the app's id (for its rate), its fee, and any custom TipMe rate. */
  appFees: {
    appId: string;
    fee: AppFeeSetting;
    customFeeBps: number | null;
    agreement: string | null;
  };
} | null> {
  const [row] = await db
    .select({
      ...viewColumns,
      ownerHandle: profiles.handle,
      ownerSince: profiles.createdAt,
      feeAppId: oauthApps.id,
      customFeeBps: oauthApps.customFeeBps,
      customFeeAgreement: oauthApps.customFeeAgreement,
    })
    .from(oauthApps)
    .leftJoin(profiles, eq(profiles.userId, oauthApps.ownerUserId))
    .where(and(eq(oauthApps.clientId, clientId), isNull(oauthApps.deletedAt)));
  if (!row) return null;
  const {
    ownerHandle,
    ownerSince,
    feeAppId,
    customFeeBps,
    customFeeAgreement,
    ...rest
  } = row;
  const [view] = await viewsOf(db, [rest as unknown as ViewRow]);
  return {
    app: view!,
    ownerHandle,
    ownerPlan: await developerPlanOf(db, row.ownerUserId),
    ownerSince: ownerSince ? ownerSince.toISOString() : null,
    history: await appHistory(db, clientId),
    appFees: {
      appId: feeAppId,
      fee: feeSettingOf({
        kind: rest.feeKind,
        bps: rest.feeBps,
        amountMinor: rest.feeAmountMinor,
      }),
      customFeeBps,
      agreement: customFeeAgreement,
    },
  };
}

/** One staff decision on an app, as Ops' history shows it (from the audit log). */
export interface OpsAppHistoryEntry {
  action: 'approved' | 'rejected' | 'suspended' | 'restored';
  at: string;
  /** Who: the staff member's email, masked. */
  staff: string | null;
  reason: string | null;
}

const HISTORY_ACTIONS = [
  'developer_app.approved',
  'developer_app.rejected',
  'developer_app.suspended',
  'developer_app.restored',
];

/** The app's past reviews, rejections, suspensions and restores, newest first (at most 50). */
async function appHistory(
  db: Database,
  clientId: string,
): Promise<OpsAppHistoryEntry[]> {
  const rows = await db
    .select({
      action: auditEvents.action,
      at: auditEvents.createdAt,
      reason: auditEvents.reason,
      email: users.email,
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.staffUserId))
    .where(
      and(
        eq(auditEvents.subjectType, 'developer_app'),
        eq(auditEvents.subjectId, clientId),
        inArray(auditEvents.action, HISTORY_ACTIONS),
      ),
    )
    .orderBy(desc(auditEvents.seq))
    .limit(50);
  return rows.map((row) => ({
    action: row.action.slice(
      'developer_app.'.length,
    ) as OpsAppHistoryEntry['action'],
    at: row.at.toISOString(),
    staff: row.email ? maskEmail(row.email) : null,
    reason: row.reason,
  }));
}

/**
 * Emails the app's owner a staff decision (Task 10): plain words and the reason word for word, to a
 * verified address only. One email per decision (deduped on the app, the action and the moment).
 */
export async function mailAppDecision(
  db: Database,
  sealing: MailSealing,
  {
    decision,
    action,
    now = new Date(),
  }: {
    decision: AppDecision;
    action: 'approve' | 'reject' | 'suspend' | 'restore';
    now?: Date;
  },
): Promise<void> {
  const [owner] = await db
    .select({ email: users.email, verifiedAt: users.emailVerifiedAt })
    .from(users)
    .where(eq(users.id, decision.ownerUserId));
  if (!owner?.email || !owner.verifiedAt) return;
  const kind =
    action === 'suspend'
      ? 'suspended'
      : action === 'restore'
        ? 'restored'
        : decision.subject === 'changes'
          ? action === 'approve'
            ? 'changes_approved'
            : 'changes_rejected'
          : action === 'approve'
            ? 'approved'
            : 'rejected';
  await enqueueMail(db, sealing, {
    type: 'developer_app_review',
    to: owner.email,
    userId: decision.ownerUserId,
    data: {
      appName: decision.appName,
      decision: kind,
      reason: decision.reason,
    },
    dedupeKey: `developer_app_review:${decision.appUuid}:${kind}:${now.toISOString()}`,
    now,
  });
}

/** The app's own fee columns for a fee setting (step 9). */
/**
 * Board F1 (round 4): a percent above the cap in force is refused (APP_FEE_TOO_HIGH, "That’s above
 * the cap TipMe sets. Lower it to the cap or under."). A fixed fee is never refused: on a small tip
 * it is cut to the cap at checkout (approved default 5). With no cap stored, fees aren't open and
 * nothing is compared.
 */
async function refuseAboveCap(
  tx: Tx,
  fee: AppFeeSetting,
  now: Date,
): Promise<void> {
  if (fee.kind !== 'percent') return;
  const cap = await appFeeCapInForce(tx, now);
  if (cap && fee.bps > cap.capBps) throw new OperationError('APP_FEE_TOO_HIGH');
}

/**
 * I-3 (owner, 21 Dec 2026, option 1): only an owner on You collect can save a fee other than none or
 * 0, since App earnings move to the owner's receive-only account, which a direct-route owner can't
 * get. Judged on the owning account's page (userOnCollect): a business owner's too.
 */
async function refuseOwnerNotCollect(
  tx: Tx,
  ownerUserId: string,
  fee: AppFeeSetting,
): Promise<void> {
  const zero =
    fee.kind === 'none' ||
    (fee.kind === 'percent' && fee.bps === 0) ||
    (fee.kind === 'fixed' && BigInt(fee.amount) === 0n);
  if (zero) return;
  if (!(await userOnCollect(tx, ownerUserId)))
    throw new OperationError('APP_FEE_OWNER_NOT_COLLECT');
}

function appFeeColumnsOf(fee: AppFeeSetting): {
  feeKind: string;
  feeBps: number | null;
  feeAmountMinor: bigint | null;
} {
  const { kind, bps, amountMinor } = feeColumnsOf(fee);
  return { feeKind: kind, feeBps: bps, feeAmountMinor: amountMinor };
}
