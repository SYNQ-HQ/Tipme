import { createHash, randomBytes } from 'node:crypto';
import {
  API_KEY_ROLL_OVERLAP_MS,
  apiKeyPrefix,
  base62,
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_NAMES,
  formatApiKey,
  isPublicApiScope,
  PUBLISHABLE_SCOPES,
  RETURN_URLS_PER_KEY,
  returnUrlProblem,
  type ApiKeyKind,
  type ApiKeyMode,
  type ApiKeyRollOld,
  type ApiKeyView,
  type DeveloperLimitName,
  type DeveloperLimits,
  type DeveloperPlan,
  type PublicApiScope,
} from '@tipme/contracts';
import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiKeys,
  apiRequestLog,
  businesses,
  businessManagers,
  developerLimits as developerLimitsTable,
  profiles,
  users,
} from '../schema.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';

/*
 * Public developer API keys (spec 2026-12-16-public-api-design, "Keys"). A key is shown once, when
 * made, and kept only as the SHA-256 of the whole key: keys carry 256 random bits, so a fast hash is
 * enough, and the lookup is by that hash (an indexed equality, so no comparison of secrets in code).
 * The dashboard's routes (step 6a) make, list, roll and revoke them.
 */

export const hashApiKey = (key: string): Buffer =>
  createHash('sha256').update(key, 'utf8').digest();

/** `key_` and 24 base62 characters (about 143 random bits): the only id the API shows. */
const newPublicKeyId = (): string =>
  `key_${base62(randomBytes(18)).slice(-24)}`;

const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

export interface CreateApiKeyInput {
  userId: string;
  name: string;
  mode: ApiKeyMode;
  kind: ApiKeyKind;
  scopes: PublicApiScope[];
  /** Publishable keys: the exact origins they may be used from. */
  allowedOrigins?: string[];
  /** Where checkouts made with this key may send the supporter back to (exact match). */
  returnUrls?: string[];
}

/** Makes a key and returns it once, with its public id. */
/**
 * Throws `INVALID_INPUT` (with the field) when a key can't be made from this input. The dashboard
 * checks it before spending a live key's emailed code, so a typo never costs a code.
 */
export function checkApiKeyInput(
  input: Omit<CreateApiKeyInput, 'userId'>,
): void {
  normalisedKeyInput(input);
}

function normalisedKeyInput(input: Omit<CreateApiKeyInput, 'userId'>) {
  const name = input.name.trim();
  const scopes = [...new Set(input.scopes)];
  const origins = [...new Set(input.allowedOrigins ?? [])];
  const returnUrls = [...new Set(input.returnUrls ?? [])];
  if (name.length < 1 || name.length > 60)
    throw new OperationError('INVALID_INPUT', 'name');
  if (scopes.length === 0 || !scopes.every(isPublicApiScope))
    throw new OperationError('INVALID_INPUT', 'scopes');
  if (
    input.kind === 'publishable' &&
    !scopes.every((s) => (PUBLISHABLE_SCOPES as readonly string[]).includes(s))
  )
    throw new OperationError('INVALID_INPUT', 'scopes');
  if (input.kind === 'secret' && origins.length > 0)
    throw new OperationError('INVALID_INPUT', 'allowedOrigins');
  if (!origins.every((origin) => ORIGIN.test(origin)))
    throw new OperationError('INVALID_INPUT', 'allowedOrigins');
  if (
    returnUrls.length > RETURN_URLS_PER_KEY ||
    !returnUrls.every((url) => returnUrlProblem(url, input.mode) === null)
  )
    throw new OperationError('INVALID_INPUT', 'returnUrls');
  return { name, scopes, origins, returnUrls };
}

export async function createApiKey(
  db: Database,
  input: CreateApiKeyInput,
): Promise<{ key: string; id: string }> {
  const { name, scopes, origins, returnUrls } = normalisedKeyInput(input);
  const key = formatApiKey(input.mode, input.kind, base62(randomBytes(32)));
  const id = newPublicKeyId();
  await db.transaction(async (tx) => {
    // Live secret keys per account, by plan (spec "Limits by plan"; owner, 17 Dec 2026), so making
    // new keys never dodges a key's card-testing pause. Counted under a lock on the account until
    // the transaction ends, with the limit read in it, so two keys made at once can't both take the
    // last slot. Revoked, test and publishable keys don't count.
    if (input.mode === 'live' && input.kind === 'secret') {
      await lockLiveSecretKeys(tx, input.userId);
      if (!(await liveSecretKeyRoom(tx, input.userId)))
        throw new OperationError('KEY_LIMIT_REACHED');
    }
    await insertKey(tx);
  });
  return { key, id };

  async function insertKey(tx: Tx) {
    await tx.insert(apiKeys).values({
      id: newId(),
      publicId: id,
      userId: input.userId,
      name,
      mode: input.mode,
      kind: input.kind,
      secretHash: hashApiKey(key),
      last4: key.slice(-4),
      scopes,
      allowedOrigins: origins,
      returnUrls,
    });
  }
}

/** Held until the transaction ends: one account's live secret keys are counted and made in turn. */
async function lockLiveSecretKeys(tx: Tx, userId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_live_secret_keys:${userId}`}, 0))`,
  );
}

/**
 * Live secret keys the account holds against its plan's limit: not revoked, and not rolled out (a
 * key working out its last 24 hours doesn't count, so an account at its limit can still roll).
 */
export async function liveSecretKeysHeld(
  db: Database | Tx,
  userId: string,
): Promise<number> {
  const [held] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.userId, userId),
        eq(apiKeys.mode, 'live'),
        eq(apiKeys.kind, 'secret'),
        isNull(apiKeys.revokedAt),
        isNull(apiKeys.expiresAt),
      ),
    );
  return held?.n ?? 0;
}

/** Whether the account may make one more live secret key now (read the limit in the same tx). */
export async function liveSecretKeyRoom(
  db: Database | Tx,
  userId: string,
): Promise<boolean> {
  const { live_secret_keys: allowed } = await developerLimits(
    db,
    await developerPlanOf(db, userId),
  );
  return (await liveSecretKeysHeld(db, userId)) < allowed;
}

/** A key that still works at `now`: not revoked and, if rolled out, not past its end. */
const workingAt = (now: Date) =>
  and(
    isNull(apiKeys.revokedAt),
    or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now)),
  );

const viewColumns = {
  publicId: apiKeys.publicId,
  name: apiKeys.name,
  mode: apiKeys.mode,
  kind: apiKeys.kind,
  last4: apiKeys.last4,
  scopes: apiKeys.scopes,
  allowedOrigins: apiKeys.allowedOrigins,
  returnUrls: apiKeys.returnUrls,
  createdAt: apiKeys.createdAt,
  lastUsedAt: apiKeys.lastUsedAt,
  pausedUntil: apiKeys.pausedUntil,
  expiresAt: apiKeys.expiresAt,
  revokedAt: apiKeys.revokedAt,
};
type ViewRow = {
  [
    K in keyof typeof viewColumns
  ]: (typeof viewColumns)[K]['_']['data'] extends infer T
    ? (typeof viewColumns)[K]['_']['notNull'] extends true
      ? T
      : T | null
    : never;
};

function keyView(row: ViewRow, now: Date): ApiKeyView {
  const mode = row.mode as ApiKeyMode;
  const kind = row.kind as ApiKeyKind;
  const ended =
    row.revokedAt ??
    (row.expiresAt && row.expiresAt <= now ? row.expiresAt : null);
  return {
    id: row.publicId,
    name: row.name,
    mode,
    kind,
    prefix: apiKeyPrefix(mode, kind),
    last4: row.last4,
    scopes: row.scopes,
    allowedOrigins: row.allowedOrigins,
    returnUrls: row.returnUrls,
    status: ended ? 'revoked' : row.expiresAt ? 'expiring' : 'active',
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    pausedUntil:
      row.pausedUntil && row.pausedUntil > now
        ? row.pausedUntil.toISOString()
        : null,
    expiresAt: !ended && row.expiresAt ? row.expiresAt.toISOString() : null,
    revokedAt: ended?.toISOString() ?? null,
  };
}

/** The account's keys in one mode, newest first, revoked ones included (the dashboard's list). */
export async function listApiKeys(
  db: Database,
  userId: string,
  mode: ApiKeyMode,
  { now = new Date(), limit = 100 }: { now?: Date; limit?: number } = {},
): Promise<ApiKeyView[]> {
  const rows = await db
    .select(viewColumns)
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.mode, mode)))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
    .limit(limit);
  return rows.map((row) => keyView(row, now));
}

/** The account's own key by its public id, working or not; null when it isn't theirs. */
export async function findOwnApiKey(
  db: Database,
  userId: string,
  publicId: string,
  now = new Date(),
): Promise<ApiKeyView | null> {
  const [row] = await db
    .select(viewColumns)
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.publicId, publicId)));
  return row ? keyView(row, now) : null;
}

/**
 * Rolls a working key (owner, 18 Dec 2026): a new key with the old one's name, mode, kind, scopes,
 * websites, return URLs and card-testing pause (a roll never lifts a pause), answered once; the old
 * key then works for 24 more hours, or stops now. One transaction under the account's key lock. A
 * revoked, ended, already expiring or other account's key is `API_KEY_NOT_FOUND`.
 */
export async function rollApiKey(
  db: Database,
  input: { userId: string; publicId: string; old: ApiKeyRollOld; now?: Date },
): Promise<{ key: string; created: ApiKeyView; previous: ApiKeyView }> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    await lockLiveSecretKeys(tx, input.userId);
    const [old] = await tx
      .select({ uuid: apiKeys.id, ...viewColumns })
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.userId, input.userId),
          eq(apiKeys.publicId, input.publicId),
          isNull(apiKeys.revokedAt),
          isNull(apiKeys.expiresAt),
        ),
      )
      .for('update');
    if (!old) throw new OperationError('API_KEY_NOT_FOUND');
    const mode = old.mode as ApiKeyMode;
    const kind = old.kind as ApiKeyKind;
    const key = formatApiKey(mode, kind, base62(randomBytes(32)));
    const [previous] = await tx
      .update(apiKeys)
      .set(
        input.old === 'stop_now'
          ? { revokedAt: now }
          : { expiresAt: new Date(now.getTime() + API_KEY_ROLL_OVERLAP_MS) },
      )
      .where(eq(apiKeys.id, old.uuid))
      .returning(viewColumns);
    const [created] = await tx
      .insert(apiKeys)
      .values({
        id: newId(),
        publicId: newPublicKeyId(),
        userId: input.userId,
        name: old.name,
        mode,
        kind,
        secretHash: hashApiKey(key),
        last4: key.slice(-4),
        scopes: old.scopes,
        allowedOrigins: old.allowedOrigins,
        returnUrls: old.returnUrls,
        pausedUntil: old.pausedUntil,
        createdAt: now,
      })
      .returning(viewColumns);
    return {
      key,
      created: keyView(created!, now),
      previous: keyView(previous!, now),
    };
  });
}

/**
 * Secret key used from a browser (spec "Keys"; owner, 18 Dec 2026): one email to the key's owner per
 * key and UTC day (the dedupe key), to their verified address only. It names the key by its name,
 * mode and last four; never the key, nor where the call came from.
 */
export async function queueSecretKeyInBrowserMail(
  db: Database,
  sealing: MailSealing,
  input: { keyUuid: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        userId: apiKeys.userId,
        name: apiKeys.name,
        mode: apiKeys.mode,
        last4: apiKeys.last4,
        email: users.email,
      })
      .from(apiKeys)
      .innerJoin(users, eq(users.id, apiKeys.userId))
      .where(
        and(
          eq(apiKeys.id, input.keyUuid),
          eq(apiKeys.kind, 'secret'),
          isNotNull(users.emailVerifiedAt),
          isNull(users.deletedAt),
        ),
      );
    if (!row?.email) return false;
    await enqueueMail(tx, sealing, {
      type: 'api_key_used_in_browser',
      to: row.email,
      userId: row.userId,
      data: { name: row.name, mode: row.mode, last4: row.last4 },
      dedupeKey: `api_key_used_in_browser:${input.keyUuid}:${now.toISOString().slice(0, 10)}`,
      now,
    });
    return true;
  });
}

export interface ApiKeyRecord {
  /** Internal; never shown. */
  uuid: string;
  publicId: string;
  userId: string;
  name: string;
  mode: ApiKeyMode;
  kind: ApiKeyKind;
  scopes: PublicApiScope[];
  allowedOrigins: string[];
  returnUrls: string[];
  last4: string;
  revokedAt: Date | null;
  /** A rolled-out key's end (step 6a): from then on it answers as revoked. */
  expiresAt: Date | null;
  /** Card testing (step 3): until when the key may make no live checkout. */
  pausedUntil: Date | null;
  /** The owner's account is active and not deleted, and their page is not suspended. */
  ownerActive: boolean;
}

export async function findApiKeyByHash(
  db: Database,
  hash: Buffer,
): Promise<ApiKeyRecord | null> {
  const [row] = await db
    .select({
      uuid: apiKeys.id,
      publicId: apiKeys.publicId,
      userId: apiKeys.userId,
      name: apiKeys.name,
      mode: apiKeys.mode,
      kind: apiKeys.kind,
      scopes: apiKeys.scopes,
      allowedOrigins: apiKeys.allowedOrigins,
      returnUrls: apiKeys.returnUrls,
      last4: apiKeys.last4,
      revokedAt: apiKeys.revokedAt,
      expiresAt: apiKeys.expiresAt,
      pausedUntil: apiKeys.pausedUntil,
      // A suspended page is TipMe's stop on the account (profiles.status, set by staff): its keys
      // stop with it.
      ownerActive: sql<boolean>`(${users.status} = 'active' AND ${users.deletedAt} IS NULL
        AND NOT EXISTS (SELECT 1 FROM ${profiles} WHERE ${profiles.userId} = ${users.id}
                        AND ${profiles.status} = 'suspended'))`,
    })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(eq(apiKeys.secretHash, hash))
    .limit(1);
  if (!row) return null;
  return {
    ...row,
    mode: row.mode as ApiKeyMode,
    kind: row.kind as ApiKeyKind,
    scopes: row.scopes.filter(isPublicApiScope),
  };
}

/**
 * Revokes the owner's key at once, a rolled-out key in its last 24 hours too; false when it is not
 * theirs or no longer works.
 */
export async function revokeApiKey(
  db: Database,
  publicId: string,
  userId: string,
  now = new Date(),
): Promise<boolean> {
  const revoked = await db
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(
      and(
        eq(apiKeys.publicId, publicId),
        eq(apiKeys.userId, userId),
        workingAt(now),
      ),
    )
    .returning({ id: apiKeys.id });
  return revoked.length > 0;
}

/** Last use, written at most once a minute per key so busy keys don't write on every call. */
export async function touchApiKey(
  db: Database,
  uuid: string,
  now: Date,
): Promise<void> {
  await db
    .update(apiKeys)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(apiKeys.id, uuid),
        or(
          isNull(apiKeys.lastUsedAt),
          lt(apiKeys.lastUsedAt, new Date(now.getTime() - 60_000)),
        ),
      ),
    );
}

export interface ApiRequestRow {
  at: Date;
  keyId: string;
  userId: string;
  mode: ApiKeyMode;
  method: string;
  /** The route pattern, never the URL. */
  route: string;
  status: number;
  requestId: string;
  durationMs: number;
}

export async function recordApiRequest(
  db: Database,
  row: ApiRequestRow,
): Promise<void> {
  await db.insert(apiRequestLog).values(row);
}

/**
 * Deletes log rows older than `before` in batches of `batch` (short statements, short locks) until a
 * batch comes back short or `maxMs` has passed; the rest waits for the next run. Returns how many.
 */
export async function purgeApiRequestLog(
  db: Database,
  before: Date,
  { batch = 5_000, maxMs = 30_000 }: { batch?: number; maxMs?: number } = {},
): Promise<number> {
  const started = Date.now();
  let total = 0;
  for (;;) {
    const deleted = await db.execute<{ id: number }>(sql`
      DELETE FROM ${apiRequestLog} WHERE id IN (
        SELECT id FROM ${apiRequestLog} WHERE at < ${before} ORDER BY at LIMIT ${batch}
      ) RETURNING id`);
    total += deleted.rows.length;
    if (deleted.rows.length < batch || Date.now() - started >= maxMs)
      return total;
  }
}

/** The plan's limits: a stored row wins over the default. */
export async function developerLimits(
  db: Database | Tx,
  plan: DeveloperPlan,
): Promise<DeveloperLimits> {
  const stored = await db
    .select({
      name: developerLimitsTable.name,
      value: developerLimitsTable.value,
    })
    .from(developerLimitsTable)
    .where(eq(developerLimitsTable.plan, plan));
  const limits = { ...DEVELOPER_LIMIT_DEFAULTS[plan] };
  for (const { name, value } of stored)
    if ((DEVELOPER_LIMIT_NAMES as readonly string[]).includes(name))
      limits[name as DeveloperLimitName] = value;
  return limits;
}

/**
 * The account's plan for API limits: Business Pro when it owns a business on Business Pro, else its
 * own page's plan.
 */
export async function developerPlanOf(
  db: Database | Tx,
  userId: string,
): Promise<DeveloperPlan> {
  const [business] = await db
    .select({ id: businesses.id })
    .from(businessManagers)
    .innerJoin(businesses, eq(businesses.id, businessManagers.businessId))
    .where(
      and(
        eq(businessManagers.userId, userId),
        eq(businessManagers.role, 'owner'),
        isNull(businessManagers.removedAt),
        eq(businesses.plan, 'pro'),
        // A suspended business keeps its plan row but gives no Business Pro limits.
        eq(businesses.status, 'verified'),
      ),
    )
    .limit(1);
  if (business) return 'business_pro';
  const [page] = await db
    .select({ plan: profiles.plan })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  return page?.plan === 'pro' ? 'pro' : 'free';
}

/** The account's own creator page, if any. */
export async function ownPageOf(
  db: Database,
  userId: string,
): Promise<{ handle: string; handleLower: string } | null> {
  const [page] = await db
    .select({ handle: profiles.handle, handleLower: profiles.handleLower })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .limit(1);
  return page ?? null;
}

/**
 * Whether a live, active page has this handle now (lower case). A page that is not live, deleted or
 * suspended answers as if the handle were free, so the API never tells such pages apart.
 */
export async function pageHandleExists(
  db: Database | Tx,
  handleLower: string,
): Promise<boolean> {
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.handleLower, handleLower),
        eq(profiles.pageState, 'live'),
        eq(profiles.status, 'active'),
      ),
    )
    .limit(1);
  return page !== undefined;
}
