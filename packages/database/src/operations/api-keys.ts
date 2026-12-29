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
import {
  and,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  sql,
} from 'drizzle-orm';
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
import {
  liveKeysHeldUntil,
  spendLiveKeyCodeIn,
  type LiveKeyConfirm,
} from './developer-key-codes.js';
import type { EmailCodeCheck } from './email-sign-in.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';

export type { LiveKeyConfirm } from './developer-key-codes.js';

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
  /**
   * The dashboard's live key: the emailed code, spent in the key's own transaction, with the hold after
   * an email change and the notice of a new key (step 6a). Left out by internal callers and tests.
   */
  confirm?: LiveKeyConfirm;
  now?: Date;
}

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

/**
 * Makes a key and returns it once, with its public id. Under the account's key lock until the
 * transaction ends, live keys are counted against the plan's limit for their kind (spec "Limits by
 * plan"; owner, 17 Dec 2026; review of #542 for publishable keys), so new keys can't dodge a key's
 * card-testing pause and two keys made at once can't both take the last slot. With `confirm`, a live
 * key is refused for 72 hours after an email change (`LIVE_KEY_HELD`, until when in `detail`), then
 * the limit is checked before the code is spent (a full account keeps its code), and the code, the key
 * and the notice of a new key are one transaction. A wrong code is counted and committed, then
 * `CODE_INVALID` (or `CODE_EXPIRED`, `CODE_LOCKED`, `EMAIL_VERIFICATION_REQUIRED`).
 */
export async function createApiKey(
  db: Database,
  input: CreateApiKeyInput,
): Promise<{ key: string; id: string }> {
  const { name, scopes, origins, returnUrls } = normalisedKeyInput(input);
  const now = input.now ?? new Date();
  const key = formatApiKey(input.mode, input.kind, base62(randomBytes(32)));
  const id = newPublicKeyId();
  const confirm = input.mode === 'live' ? input.confirm : undefined;
  const refused = await db.transaction(async (tx) => {
    await lockAccountKeys(tx, input.userId);
    if (confirm) await refuseWhileHeld(tx, input.userId, now);
    if (
      input.mode === 'live' &&
      !(await liveKeyRoom(tx, input.userId, input.kind))
    )
      throw new OperationError('KEY_LIMIT_REACHED');
    const spent = confirm
      ? await spendLiveKeyCodeIn(tx, { userId: input.userId, now, ...confirm })
      : null;
    if (spent && 'refused' in spent) return spent.refused;
    const uuid = newId();
    const pausedUntil =
      input.mode === 'live'
        ? await accountPausedUntil(tx, input.userId, now)
        : null;
    await tx.insert(apiKeys).values({
      id: uuid,
      publicId: id,
      pausedUntil,
      userId: input.userId,
      name,
      mode: input.mode,
      kind: input.kind,
      secretHash: hashApiKey(key),
      last4: key.slice(-4),
      scopes,
      allowedOrigins: origins,
      returnUrls,
      createdAt: now,
    });
    if (spent && confirm)
      await queueLiveKeyNotice(tx, confirm.sealing, {
        userId: input.userId,
        email: spent.email,
        keyUuid: uuid,
        name,
        last4: key.slice(-4),
        how: 'made',
        now,
      });
    return null;
  });
  if (refused) throw codeRefusal(refused);
  return { key, id };
}

/**
 * The account's card-testing pause still running, if any: the latest `paused_until` in the future on
 * any of its live keys, revoked ones included (re-review 2 of #542). A live key made or rolled while it
 * runs starts paused until then, so a new key never dodges the pause.
 */
async function accountPausedUntil(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<Date | null> {
  const [row] = await tx
    .select({
      until: sql<Date | null>`max(${apiKeys.pausedUntil})`.mapWith(
        (value: string | Date | null) =>
          value === null ? null : new Date(value),
      ),
    })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.userId, userId),
        eq(apiKeys.mode, 'live'),
        gt(apiKeys.pausedUntil, now),
      ),
    );
  return row?.until ?? null;
}

const laterOf = (a: Date | null, b: Date | null): Date | null =>
  a && b ? (a > b ? a : b) : (a ?? b);

/** One account's keys are made, rolled and counted in turn: held until the transaction ends. */
export async function lockAccountKeys(tx: Tx, userId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`api_keys:${userId}`}, 0))`,
  );
}

/** `LIVE_KEY_HELD` for 72 hours after the sign-in email moved, as for bank changes (review of #542). */
async function refuseWhileHeld(tx: Tx, userId: string, now: Date) {
  const until = await liveKeysHeldUntil(tx, userId, now);
  if (until) throw new OperationError('LIVE_KEY_HELD', until.toISOString());
}

/** `CODE_LOCKED` carries when the lock ends (ISO 8601), for the 429's wait (review of #550, m2). */
function codeRefusal(
  refused: Exclude<EmailCodeCheck, 'ok'> | 'no_email',
): OperationError {
  if (typeof refused === 'object')
    return new OperationError('CODE_LOCKED', refused.retryAt.toISOString());
  if (refused === 'no_email')
    return new OperationError('EMAIL_VERIFICATION_REQUIRED');
  if (refused === 'expired') return new OperationError('CODE_EXPIRED');
  return new OperationError('CODE_INVALID');
}

/**
 * "A new live key was made" (review of #542, I2), on every live make and roll from the dashboard, to
 * the address the code went to: the key's name and last four, never the key.
 */
async function queueLiveKeyNotice(
  tx: Tx,
  sealing: MailSealing,
  input: {
    userId: string;
    email: string;
    keyUuid: string;
    name: string;
    last4: string;
    how: 'made' | 'rolled';
    now: Date;
  },
): Promise<void> {
  await enqueueMail(tx, sealing, {
    type: 'developer_live_key_made',
    to: input.email,
    userId: input.userId,
    data: { name: input.name, last4: input.last4, how: input.how },
    dedupeKey: `developer_live_key_made:${input.keyUuid}`,
    now: input.now,
  });
}

/**
 * The live gates for anything else that gives live access (public API step 8, fix round 1, I-1: an
 * app's client secret made or rolled, your own app allowed into your live account, or a live webhook
 * added, moved or given a new secret): the 72-hour
 * hold after an email change, then the emailed live key code (the same purpose and lockout as keys),
 * then `work`, and the "made" notice, all in one transaction. A wrong code is committed towards the
 * lockout before it is refused, as for keys.
 */
export async function withLiveKeyCode<T>(
  db: Database,
  input: {
    userId: string;
    confirm: LiveKeyConfirm;
    now: Date;
    notice: {
      name: string;
      last4: string;
      how:
        | 'app_secret_made'
        | 'app_secret_rolled'
        | 'app_live_access'
        | 'app_webhook_live'
        | 'webhook_made'
        | 'webhook_moved'
        | 'webhook_rolled';
      /** A webhook's: its address's host, never its path. */
      host?: string;
      /** Unique per action, so one notice goes per action. */
      dedupe: string;
    };
  },
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  const outcome = await db.transaction(async (tx) => {
    await refuseWhileHeld(tx, input.userId, input.now);
    const spent = await spendLiveKeyCodeIn(tx, {
      userId: input.userId,
      now: input.now,
      code: input.confirm.code,
      secret: input.confirm.secret,
    });
    if ('refused' in spent)
      return { done: false as const, refused: spent.refused };
    const value = await work(tx);
    await enqueueMail(tx, input.confirm.sealing, {
      type: 'developer_live_key_made',
      to: spent.email,
      userId: input.userId,
      data: {
        name: input.notice.name,
        last4: input.notice.last4,
        how: input.notice.how,
        ...(input.notice.host ? { host: input.notice.host } : {}),
      },
      dedupeKey: `developer_live_key_made:${input.notice.dedupe}`,
      now: input.now,
    });
    return { done: true as const, value };
  });
  if (!outcome.done) throw codeRefusal(outcome.refused);
  return outcome.value;
}

const LIMIT_OF = {
  secret: 'live_secret_keys',
  publishable: 'live_publishable_keys',
} as const satisfies Record<ApiKeyKind, DeveloperLimitName>;

/**
 * Live keys of one kind the account holds against its plan's limit: not revoked, and not rolled out (a
 * key working out its last 24 hours doesn't count, so an account at its limit can still roll; only
 * one such key at a time, see rollApiKey).
 */
export async function liveKeysHeld(
  db: Database | Tx,
  userId: string,
  kind: ApiKeyKind,
): Promise<number> {
  const [held] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.userId, userId),
        eq(apiKeys.mode, 'live'),
        eq(apiKeys.kind, kind),
        isNull(apiKeys.revokedAt),
        isNull(apiKeys.expiresAt),
      ),
    );
  return held?.n ?? 0;
}

export const liveSecretKeysHeld = (db: Database | Tx, userId: string) =>
  liveKeysHeld(db, userId, 'secret');

/** Whether the account may make one more live key of this kind now (read the limit in the same tx). */
export async function liveKeyRoom(
  db: Database | Tx,
  userId: string,
  kind: ApiKeyKind,
): Promise<boolean> {
  const limits = await developerLimits(db, await developerPlanOf(db, userId));
  return (await liveKeysHeld(db, userId, kind)) < limits[LIMIT_OF[kind]];
}

/**
 * How long after a key stops it can still matter to its chain's open-checkout count: a checkout lives
 * 60 minutes, and a stopped key makes none, so after this none of its checkouts can still be open.
 */
const CHAIN_KEEP_MS = 60 * 60_000;

/**
 * A key's roll chain (step 6a; review of #542): the first key and every key rolled from it in turn,
 * first key first, sharing one open-checkouts count so a roll never resets it. A key is rolled at
 * most once (only a working, unexpiring key rolls), so a chain is a line. The walk keeps only keys
 * that worked within the last hour (re-review m3): an older key can hold no open checkout, so leaving
 * it out changes no count, and it bounds the walk however many times an account has rolled.
 */
export async function rollChainOf(
  db: Database | Tx,
  keyUuid: string,
  now = new Date(),
): Promise<string[]> {
  const since = new Date(now.getTime() - CHAIN_KEEP_MS);
  const chain = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE up(id, rolled_from) AS (
      SELECT id, rolled_from FROM ${apiKeys} WHERE id = ${keyUuid}
      UNION ALL
      SELECT k.id, k.rolled_from FROM ${apiKeys} k JOIN up ON k.id = up.rolled_from
        WHERE (k.revoked_at IS NULL OR k.revoked_at > ${since})
          AND (k.expires_at IS NULL OR k.expires_at > ${since})
    ), down(id, depth) AS (
      SELECT id, 0 FROM up
        WHERE NOT EXISTS (SELECT 1 FROM up AS parent WHERE parent.id = up.rolled_from)
      UNION ALL
      SELECT k.id, down.depth + 1 FROM ${apiKeys} k JOIN down ON k.rolled_from = down.id
        WHERE (k.revoked_at IS NULL OR k.revoked_at > ${since})
          AND (k.expires_at IS NULL OR k.expires_at > ${since})
    )
    SELECT id FROM down ORDER BY depth`);
  return chain.rows.map((row) => row.id);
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

/**
 * The account's keys in one mode for the dashboard's list: its working keys (active or in their last
 * 24 hours), newest first, up to `workingLimit` (500: live keys are capped far below it, test keys are
 * not; re-review m2), then the newest `revokedLimit` that no longer work, so a working key never drops
 * off the list behind ended ones (review of #542, M2).
 */
export async function listApiKeys(
  db: Database,
  userId: string,
  mode: ApiKeyMode,
  {
    now = new Date(),
    workingLimit = 500,
    revokedLimit = 50,
  }: { now?: Date; workingLimit?: number; revokedLimit?: number } = {},
): Promise<ApiKeyView[]> {
  const own = and(eq(apiKeys.userId, userId), eq(apiKeys.mode, mode));
  const [working, ended] = await Promise.all([
    db
      .select(viewColumns)
      .from(apiKeys)
      .where(and(own, workingAt(now)))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
      .limit(workingLimit),
    db
      .select(viewColumns)
      .from(apiKeys)
      .where(and(own, not(workingAt(now)!)))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
      .limit(revokedLimit),
  ]);
  return [...working, ...ended].map((row) => keyView(row, now));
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
 * websites, return URLs and card-testing pause (a roll never lifts a pause), answered once, and
 * recording the key it was rolled from, so the chain keeps its counts. The old key then works for 24
 * more hours, or stops now. A 24-hour roll while another key of the account's in that mode and kind is
 * still in its 24 hours is `API_KEY_ROLL_RUNNING` (review of #542: rolls never multiply keys). One
 * transaction under the account's key lock. A revoked, ended, already expiring or other account's key
 * is `API_KEY_NOT_FOUND`. With `confirm` (a live key, from the dashboard): as createApiKey, the hold,
 * the code spent with the roll and the notice of a new key.
 */
export async function rollApiKey(
  db: Database,
  input: {
    userId: string;
    publicId: string;
    old: ApiKeyRollOld;
    now?: Date;
    confirm?: LiveKeyConfirm;
  },
): Promise<{ key: string; created: ApiKeyView; previous: ApiKeyView }> {
  const now = input.now ?? new Date();
  type Rolled = { key: string; created: ApiKeyView; previous: ApiKeyView };
  type Refused = { refused: Exclude<EmailCodeCheck, 'ok'> | 'no_email' };
  const result = await db.transaction(async (tx): Promise<Rolled | Refused> => {
    await lockAccountKeys(tx, input.userId);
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
    const confirm = mode === 'live' ? input.confirm : undefined;
    if (confirm) await refuseWhileHeld(tx, input.userId, now);
    if (input.old === 'keep_24h') {
      const [running] = await tx
        .select({ id: apiKeys.id })
        .from(apiKeys)
        .where(
          and(
            eq(apiKeys.userId, input.userId),
            eq(apiKeys.mode, mode),
            eq(apiKeys.kind, kind),
            isNull(apiKeys.revokedAt),
            gt(apiKeys.expiresAt, now),
          ),
        )
        .limit(1);
      if (running) throw new OperationError('API_KEY_ROLL_RUNNING');
    }
    const spent = confirm
      ? await spendLiveKeyCodeIn(tx, { userId: input.userId, now, ...confirm })
      : null;
    if (spent && 'refused' in spent) return { refused: spent.refused };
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
    const uuid = newId();
    const [created] = await tx
      .insert(apiKeys)
      .values({
        id: uuid,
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
        pausedUntil: laterOf(
          old.pausedUntil,
          mode === 'live'
            ? await accountPausedUntil(tx, input.userId, now)
            : null,
        ),
        rolledFrom: old.uuid,
        createdAt: now,
      })
      .returning(viewColumns);
    if (spent && confirm)
      await queueLiveKeyNotice(tx, confirm.sealing, {
        userId: input.userId,
        email: spent.email,
        keyUuid: uuid,
        name: old.name,
        last4: key.slice(-4),
        how: 'rolled',
        now,
      });
    return {
      key,
      created: keyView(created!, now),
      previous: keyView(previous!, now),
    };
  });
  if ('refused' in result) throw codeRefusal(result.refused);
  return result;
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
  return db.transaction((tx) =>
    queueSecretKeyInBrowserMailIn(tx, sealing, input),
  );
}

/** The same, inside the caller's transaction (step 10 records the leak alert with it). */
export async function queueSecretKeyInBrowserMailIn(
  tx: Tx,
  sealing: MailSealing,
  input: { keyUuid: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  {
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
  }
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
  /** The key that called, or null for an OAuth app's call (then `grantId`, step 8). */
  keyId: string | null;
  grantId?: string | null;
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
