import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  base62,
  OAUTH_CODE_TTL_MS,
  OAUTH_ACCESS_TTL_SECONDS,
  OAUTH_REFRESH_TTL_MS,
  OAUTH_TOKEN_PREFIX,
  type ApiKeyMode,
  type AppReviewState,
  type ConnectedAppView,
  type OAuthError,
  type OAuthGrantRevokeReason,
  type PublicApiScope,
} from '@tipme/contracts';
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  apiCheckouts,
  apiEvents,
  oauthApps,
  oauthCodes,
  oauthGrants,
  oauthTokens,
  profiles,
  users,
} from '../schema.js';
import { hashApiKey } from './api-keys.js';
import { expireGrantTestCheckouts } from './developer-test.js';
import { newId } from './ids.js';
import { accountPublicId, type OAuthAppRecord } from './oauth-apps.js';
import { queueAppDelivery } from './webhooks.js';

/*
 * OAuth grants, codes and tokens (public API step 8, decision 14). A grant is one account's
 * permission for one app in one mode; one active grant per (app, user, mode). Codes last 10 minutes
 * and work once (a second use revokes every token issued from it); access tokens last 1 hour; refresh
 * tokens 90 days, rotated on every use, and an already-used refresh token revokes the whole grant.
 * Codes and tokens are kept only as SHA-256 hashes and found by them (an indexed equality); the PKCE
 * verifier is compared in constant time.
 */

/** An RFC 6749 refusal from the token endpoint (`invalid_grant` and friends). */
export class OAuthGrantError extends Error {
  constructor(readonly code: OAuthError) {
    super(code);
    this.name = 'OAuthGrantError';
  }
}

const newGrantPublicId = (): string =>
  `grant_${base62(randomBytes(18)).slice(-24)}`;
const newCode = (): string => base62(randomBytes(32));
const newToken = (kind: 'access' | 'refresh'): string =>
  `${OAUTH_TOKEN_PREFIX[kind]}${base62(randomBytes(32))}`;

/** RFC 7636 S256: BASE64URL(SHA256(verifier)) equals the challenge, compared in constant time. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  const made = Buffer.from(
    createHash('sha256').update(verifier, 'ascii').digest('base64url'),
  );
  const given = Buffer.from(challenge);
  return made.length === given.length && timingSafeEqual(made, given);
}

export interface GrantRecord {
  uuid: string;
  publicId: string;
  scopes: PublicApiScope[];
  /** Made now (false: an active grant was reused, widened or not). */
  created: boolean;
}

/**
 * The active grant for (app, user, mode), made if there is none. Scopes asked beyond it widen it to
 * exactly what was asked (decision 7: Allow replaces the grant's scopes); the same or fewer change
 * nothing. Who may connect is decided before (the authorize check).
 */
export async function startGrant(
  db: Database | Tx,
  {
    app,
    userId,
    mode,
    scopes,
    now = new Date(),
  }: {
    app: Pick<OAuthAppRecord, 'uuid'>;
    userId: string;
    mode: ApiKeyMode;
    scopes: PublicApiScope[];
    now?: Date;
  },
): Promise<GrantRecord> {
  const run = async (tx: Tx): Promise<GrantRecord> => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`oauth_grant:${app.uuid}:${userId}:${mode}`}, 0))`,
    );
    const [active] = await tx
      .select({
        uuid: oauthGrants.id,
        publicId: oauthGrants.publicId,
        scopes: oauthGrants.scopes,
      })
      .from(oauthGrants)
      .where(
        and(
          eq(oauthGrants.appId, app.uuid),
          eq(oauthGrants.userId, userId),
          eq(oauthGrants.mode, mode),
          isNull(oauthGrants.revokedAt),
        ),
      );
    if (active) {
      const widens = scopes.some((scope) => !active.scopes.includes(scope));
      if (widens)
        await tx
          .update(oauthGrants)
          .set({ scopes: [...scopes], allowedAt: now })
          .where(eq(oauthGrants.id, active.uuid));
      return {
        uuid: active.uuid,
        publicId: active.publicId,
        scopes: (widens ? scopes : active.scopes) as PublicApiScope[],
        created: false,
      };
    }
    const uuid = newId();
    const publicId = newGrantPublicId();
    await tx.insert(oauthGrants).values({
      id: uuid,
      publicId,
      appId: app.uuid,
      userId,
      mode,
      scopes: [...scopes],
      allowedAt: now,
      createdAt: now,
    });
    return { uuid, publicId, scopes: [...scopes], created: true };
  };
  return (db as Database).transaction(run);
}

/** A new authorization code for the grant, bound to the redirect URI and the PKCE challenge. */
export async function issueCode(
  db: Database | Tx,
  {
    grantUuid,
    redirectUri,
    codeChallenge,
    scopes,
    now = new Date(),
  }: {
    grantUuid: string;
    redirectUri: string;
    codeChallenge: string;
    scopes: PublicApiScope[];
    now?: Date;
  },
): Promise<string> {
  const code = newCode();
  await db.insert(oauthCodes).values({
    id: newId(),
    codeHash: hashApiKey(code),
    grantId: grantUuid,
    redirectUri,
    codeChallenge,
    scopes: [...scopes],
    expiresAt: new Date(now.getTime() + OAUTH_CODE_TTL_MS),
    createdAt: now,
  });
  return code;
}

/** What the token endpoint answers with. */
export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  scopes: PublicApiScope[];
  mode: ApiKeyMode;
  account: string;
  grantPublicId: string;
}

async function issuePair(
  tx: Tx,
  grant: {
    uuid: string;
    publicId: string;
    userId: string;
    mode: string;
    scopes: string[];
  },
  codeId: string | null,
  now: Date,
): Promise<{ tokens: IssuedTokens; refreshId: string }> {
  const accessToken = newToken('access');
  const refreshToken = newToken('refresh');
  const refreshId = newId();
  await tx.insert(oauthTokens).values([
    {
      id: newId(),
      grantId: grant.uuid,
      codeId,
      kind: 'access',
      tokenHash: hashApiKey(accessToken),
      expiresAt: new Date(now.getTime() + OAUTH_ACCESS_TTL_SECONDS * 1000),
      createdAt: now,
    },
    {
      id: refreshId,
      grantId: grant.uuid,
      codeId,
      kind: 'refresh',
      tokenHash: hashApiKey(refreshToken),
      expiresAt: new Date(now.getTime() + OAUTH_REFRESH_TTL_MS),
      createdAt: now,
    },
  ]);
  return {
    refreshId,
    tokens: {
      accessToken,
      refreshToken,
      scopes: grant.scopes as PublicApiScope[],
      mode: grant.mode as ApiKeyMode,
      account: accountPublicId(grant.userId),
      grantPublicId: grant.publicId,
    },
  };
}

/** Whether the app can still get tokens: not deleted, not suspended. */
const appWorks = (app: { reviewState: string; deletedAt: Date | null }) =>
  app.deletedAt === null && app.reviewState !== 'suspended';

/**
 * Swaps a code for tokens (RFC 6749 4.1.3, RFC 7636). A wrong client, redirect URI or verifier fails
 * without using the code; a used code fails AND revokes every token issued from it; an expired code,
 * a revoked grant or a stopped app fail. Every failure is `invalid_grant`.
 */
export async function redeemCode(
  db: Database,
  {
    code,
    redirectUri,
    verifier,
    clientId,
    now = new Date(),
  }: {
    code: string;
    redirectUri: string;
    verifier: string;
    clientId: string;
    now?: Date;
  },
): Promise<IssuedTokens> {
  const outcome = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({
        codeId: oauthCodes.id,
        redirectUri: oauthCodes.redirectUri,
        challenge: oauthCodes.codeChallenge,
        expiresAt: oauthCodes.expiresAt,
        usedAt: oauthCodes.usedAt,
        grantUuid: oauthGrants.id,
        grantPublicId: oauthGrants.publicId,
        userId: oauthGrants.userId,
        mode: oauthGrants.mode,
        scopes: oauthGrants.scopes,
        revokedAt: oauthGrants.revokedAt,
        clientId: oauthApps.clientId,
        reviewState: oauthApps.reviewState,
        deletedAt: oauthApps.deletedAt,
      })
      .from(oauthCodes)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthCodes.grantId))
      .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
      .where(eq(oauthCodes.codeHash, hashApiKey(code)))
      .for('update', { of: oauthCodes });
    if (!found || found.clientId !== clientId) return null;
    if (found.usedAt) {
      // Replayed: whoever holds it, nothing it gave may keep working.
      await tx
        .update(oauthTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(oauthTokens.codeId, found.codeId),
            isNull(oauthTokens.revokedAt),
          ),
        );
      return null;
    }
    if (
      found.expiresAt <= now ||
      found.redirectUri !== redirectUri ||
      !pkceMatches(verifier, found.challenge) ||
      found.revokedAt ||
      !appWorks(found)
    )
      return null;
    await tx
      .update(oauthCodes)
      .set({ usedAt: now })
      .where(eq(oauthCodes.id, found.codeId));
    const { tokens } = await issuePair(
      tx,
      {
        uuid: found.grantUuid,
        publicId: found.grantPublicId,
        userId: found.userId,
        mode: found.mode,
        scopes: found.scopes,
      },
      found.codeId,
      now,
    );
    return tokens;
  });
  if (!outcome) throw new OAuthGrantError('invalid_grant');
  return outcome;
}

/**
 * Swaps a refresh token for a new pair (RFC 6749 6), the old one marked used. A used one again revokes
 * the whole grant (reason `reuse`, and the app is told); anything else wrong is `invalid_grant`.
 */
export async function refreshTokens(
  db: Database,
  {
    refreshToken,
    clientId,
    now = new Date(),
  }: { refreshToken: string; clientId: string; now?: Date },
): Promise<IssuedTokens> {
  const outcome = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({
        tokenId: oauthTokens.id,
        kind: oauthTokens.kind,
        codeId: oauthTokens.codeId,
        expiresAt: oauthTokens.expiresAt,
        usedAt: oauthTokens.usedAt,
        tokenRevokedAt: oauthTokens.revokedAt,
        grantUuid: oauthGrants.id,
        grantPublicId: oauthGrants.publicId,
        userId: oauthGrants.userId,
        mode: oauthGrants.mode,
        scopes: oauthGrants.scopes,
        revokedAt: oauthGrants.revokedAt,
        clientId: oauthApps.clientId,
        reviewState: oauthApps.reviewState,
        deletedAt: oauthApps.deletedAt,
      })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
      .where(eq(oauthTokens.tokenHash, hashApiKey(refreshToken)))
      .for('update', { of: oauthTokens });
    if (!found || found.kind !== 'refresh' || found.clientId !== clientId)
      return null;
    if (found.usedAt) {
      if (!found.revokedAt)
        await revokeGrantsIn(tx, {
          where: eq(oauthGrants.id, found.grantUuid),
          reason: 'reuse',
          now,
        });
      return null;
    }
    if (
      found.tokenRevokedAt ||
      found.expiresAt <= now ||
      found.revokedAt ||
      !appWorks(found)
    )
      return null;
    const { tokens, refreshId } = await issuePair(
      tx,
      {
        uuid: found.grantUuid,
        publicId: found.grantPublicId,
        userId: found.userId,
        mode: found.mode,
        scopes: found.scopes,
      },
      found.codeId,
      now,
    );
    await tx
      .update(oauthTokens)
      .set({ usedAt: now, replacedBy: refreshId })
      .where(eq(oauthTokens.id, found.tokenId));
    return tokens;
  });
  if (!outcome) throw new OAuthGrantError('invalid_grant');
  return outcome;
}

/** Why a working access token is still refused (the guard's public codes), or null. */
export type AccessRefusal =
  'GRANT_REVOKED' | 'APP_SUSPENDED' | 'APP_NOT_REVIEWED';

/** What an access token's call runs as. */
export interface AccessTokenRecord {
  grantUuid: string;
  grantPublicId: string;
  userId: string;
  mode: ApiKeyMode;
  scopes: PublicApiScope[];
  appUuid: string;
  clientId: string;
  appName: string;
  reviewState: AppReviewState;
  returnUrls: string[];
  ownerActive: boolean;
  refusal: AccessRefusal | null;
}

/**
 * An unexpired, unrevoked access token by its hash, with its grant and app; null when unknown (or
 * its app deleted). `refusal` says why a found token still can't call: its app suspended, its grant
 * revoked, or an unreviewed app on someone else's live account.
 */
export async function findAccessToken(
  db: Database | Tx,
  hash: Buffer,
  now = new Date(),
): Promise<AccessTokenRecord | null> {
  const [found] = await db
    .select({
      kind: oauthTokens.kind,
      expiresAt: oauthTokens.expiresAt,
      tokenRevokedAt: oauthTokens.revokedAt,
      grantUuid: oauthGrants.id,
      grantPublicId: oauthGrants.publicId,
      userId: oauthGrants.userId,
      mode: oauthGrants.mode,
      scopes: oauthGrants.scopes,
      revokedAt: oauthGrants.revokedAt,
      appUuid: oauthApps.id,
      clientId: oauthApps.clientId,
      appName: oauthApps.name,
      ownerUserId: oauthApps.ownerUserId,
      reviewState: oauthApps.reviewState,
      returnUrls: oauthApps.returnUrls,
      deletedAt: oauthApps.deletedAt,
      // The connected account as an API key's owner is checked: active, not deleted, page not
      // suspended (its tokens stop with it, as its keys do).
      ownerActive: sql<boolean>`(${users.status} = 'active' AND ${users.deletedAt} IS NULL
        AND NOT EXISTS (SELECT 1 FROM ${profiles} WHERE ${profiles.userId} = ${users.id}
                        AND ${profiles.status} = 'suspended'))`,
    })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .innerJoin(users, eq(users.id, oauthGrants.userId))
    .where(eq(oauthTokens.tokenHash, hash));
  if (
    !found ||
    found.kind !== 'access' ||
    // A token revoked with its grant answers GRANT_REVOKED below; one revoked alone (its code was
    // replayed) is simply unknown.
    (found.tokenRevokedAt && !found.revokedAt) ||
    found.expiresAt <= now ||
    found.deletedAt
  )
    return null;
  const refusal: AccessRefusal | null =
    found.reviewState === 'suspended'
      ? 'APP_SUSPENDED'
      : found.revokedAt
        ? 'GRANT_REVOKED'
        : found.mode === 'live' &&
            found.reviewState !== 'reviewed' &&
            found.userId !== found.ownerUserId
          ? 'APP_NOT_REVIEWED'
          : null;
  return {
    grantUuid: found.grantUuid,
    grantPublicId: found.grantPublicId,
    userId: found.userId,
    mode: found.mode as ApiKeyMode,
    scopes: found.scopes as PublicApiScope[],
    appUuid: found.appUuid,
    clientId: found.clientId,
    appName: found.appName,
    reviewState: found.reviewState as AppReviewState,
    returnUrls: found.returnUrls,
    ownerActive: Boolean(found.ownerActive),
    refusal,
  };
}

/** Marks the grant used, at most once a minute (a busy app doesn't write on every call). */
export async function touchGrant(
  db: Database,
  grantUuid: string,
  now = new Date(),
): Promise<void> {
  await db
    .update(oauthGrants)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(oauthGrants.id, grantUuid),
        or(
          isNull(oauthGrants.lastUsedAt),
          lt(oauthGrants.lastUsedAt, new Date(now.getTime() - 60_000)),
        ),
      ),
    );
}

/** The `app.authorization.revoked` body (decision 17), as `GET /v1/events/{id}` would show it. */
function revokedEventBody(input: {
  eventId: string;
  mode: string;
  grantPublicId: string;
  account: string;
  reason: Exclude<OAuthGrantRevokeReason, 'suspended'>;
  now: Date;
}): string {
  return JSON.stringify({
    object: 'event',
    id: input.eventId,
    mode: input.mode,
    type: 'app.authorization.revoked',
    created_at: input.now.toISOString(),
    data: {
      object: {
        object: 'authorization',
        grant: input.grantPublicId,
        account: input.account,
        reason: input.reason,
      },
    },
    account: input.account,
  });
}

/**
 * Ends the matching active grants at once, in the caller's transaction: the grants and all their
 * tokens are revoked, their open checkouts expire (`checkout.expired` as the sweep records it), and,
 * unless the app was suspended, the app is sent `app.authorization.revoked` for each, to its endpoint
 * of that grant's mode. Returns how many grants ended.
 */
export async function revokeGrantsIn(
  tx: Tx,
  {
    where,
    reason,
    now,
  }: { where: SQL | undefined; reason: OAuthGrantRevokeReason; now: Date },
): Promise<number> {
  const ended = await tx
    .update(oauthGrants)
    .set({ revokedAt: now, revokedReason: reason })
    .where(and(where, isNull(oauthGrants.revokedAt)))
    .returning({
      uuid: oauthGrants.id,
      publicId: oauthGrants.publicId,
      appId: oauthGrants.appId,
      userId: oauthGrants.userId,
      mode: oauthGrants.mode,
    });
  if (ended.length === 0) return 0;
  const ids = ended.map((grant) => grant.uuid);
  // A suspension's grants may come back on restore; their tokens are refused by the grant meanwhile.
  if (reason !== 'suspended')
    await tx
      .update(oauthTokens)
      .set({ revokedAt: now })
      .where(
        and(inArray(oauthTokens.grantId, ids), isNull(oauthTokens.revokedAt)),
      );
  await expireGrantCheckouts(tx, ids, now);
  if (reason !== 'suspended')
    for (const grant of ended) {
      const eventId = `evt_${base62(randomBytes(18)).slice(-24)}`;
      await queueAppDelivery(tx, {
        appUuid: grant.appId,
        mode: grant.mode as ApiKeyMode,
        eventId,
        eventType: 'app.authorization.revoked',
        body: revokedEventBody({
          eventId,
          mode: grant.mode,
          grantPublicId: grant.publicId,
          account: accountPublicId(grant.userId),
          reason,
          now,
        }),
        now,
      });
    }
  return ended.length;
}

/** Open (pending) checkouts these grants made expire now, each with its `checkout.expired`. */
async function expireGrantCheckouts(
  tx: Tx,
  grantIds: string[],
  now: Date,
): Promise<void> {
  const live = await tx
    .update(apiCheckouts)
    .set({ status: 'expired', decidedAt: now })
    .where(
      and(
        inArray(apiCheckouts.grantId, grantIds),
        eq(apiCheckouts.status, 'pending'),
      ),
    )
    .returning({
      id: apiCheckouts.id,
      publicId: apiCheckouts.publicId,
      userId: apiCheckouts.userId,
    });
  if (live.length > 0)
    await tx
      .insert(apiEvents)
      .values(
        live.map((row) => ({
          id: newId(),
          publicId: `evt_${base62(randomBytes(18)).slice(-24)}`,
          userId: row.userId,
          checkoutId: row.id,
          type: 'checkout.expired',
          objectId: row.publicId,
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
  // Test mode's tables stay with the test mode operations (developer-test.ts).
  await expireGrantTestCheckouts(tx, grantIds, now);
}

/** Ends one grant (any reason). Revoking an ended grant does nothing. */
export async function revokeGrant(
  db: Database,
  {
    grantUuid,
    reason,
    now = new Date(),
  }: { grantUuid: string; reason: OAuthGrantRevokeReason; now?: Date },
): Promise<boolean> {
  return db.transaction(
    async (tx) =>
      (await revokeGrantsIn(tx, {
        where: eq(oauthGrants.id, grantUuid),
        reason,
        now,
      })) > 0,
  );
}

/**
 * `POST /oauth/revoke` (RFC 7009): an access or refresh token of this client's app ends its whole
 * grant (reason `app`). Unknown tokens, and another app's, change nothing (false); the endpoint
 * answers 200 either way.
 */
export async function revokeToken(
  db: Database,
  {
    token,
    clientId,
    now = new Date(),
  }: { token: string; clientId: string; now?: Date },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ grantUuid: oauthGrants.id, clientId: oauthApps.clientId })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
      .where(eq(oauthTokens.tokenHash, hashApiKey(token)));
    if (!found || found.clientId !== clientId) return false;
    return (
      (await revokeGrantsIn(tx, {
        where: eq(oauthGrants.id, found.grantUuid),
        reason: 'app',
        now,
      })) > 0
    );
  });
}

/**
 * Settings → Connected apps (board A5): the person's active connections, newest first, and those a
 * suspension cut (shown as suspended, with Remove) until removed. Deleted apps' never show.
 */
export async function listUserGrants(
  db: Database,
  userId: string,
): Promise<ConnectedAppView[]> {
  const rows = await db
    .select({
      grant: oauthGrants.publicId,
      appName: oauthApps.name,
      website: oauthApps.website,
      mode: oauthGrants.mode,
      reviewState: oauthApps.reviewState,
      scopes: oauthGrants.scopes,
      allowedAt: oauthGrants.allowedAt,
      lastUsedAt: oauthGrants.lastUsedAt,
      revokedReason: oauthGrants.revokedReason,
    })
    .from(oauthGrants)
    .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .where(
      and(
        eq(oauthGrants.userId, userId),
        isNull(oauthApps.deletedAt),
        isNull(oauthGrants.hiddenAt),
        or(
          isNull(oauthGrants.revokedAt),
          and(
            eq(oauthGrants.revokedReason, 'suspended'),
            eq(oauthApps.reviewState, 'suspended'),
          ),
        ),
      ),
    )
    .orderBy(desc(oauthGrants.allowedAt), desc(oauthGrants.id));
  return rows.map((row) => ({
    grant: row.grant,
    appName: row.appName,
    website: row.website,
    mode: row.mode as ApiKeyMode,
    reviewed: row.reviewState === 'reviewed',
    suspended: row.reviewState === 'suspended',
    scopes: row.scopes as PublicApiScope[],
    allowedAt: row.allowedAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  }));
}

/** The person revokes one of their connections (reason `user`). False when it isn't theirs or live. */
export async function revokeUserGrant(
  db: Database,
  {
    userId,
    grant,
    now = new Date(),
  }: { userId: string; grant: string; now?: Date },
): Promise<boolean> {
  return db.transaction(
    async (tx) =>
      (await revokeGrantsIn(tx, {
        where: and(
          eq(oauthGrants.publicId, grant),
          eq(oauthGrants.userId, userId),
        ),
        reason: 'user',
        now,
      })) > 0,
  );
}

/**
 * Remove (board A5): a connection a suspension cut leaves the person's list for good, and won't come
 * back if the app is restored. False when it isn't theirs or wasn't cut by a suspension.
 */
export async function hideUserGrant(
  db: Database,
  {
    userId,
    grant,
    now = new Date(),
  }: { userId: string; grant: string; now?: Date },
): Promise<boolean> {
  const hidden = await db
    .update(oauthGrants)
    .set({ hiddenAt: now })
    .where(
      and(
        eq(oauthGrants.publicId, grant),
        eq(oauthGrants.userId, userId),
        eq(oauthGrants.revokedReason, 'suspended'),
        isNull(oauthGrants.hiddenAt),
      ),
    )
    .returning({ id: oauthGrants.id });
  return hidden.length > 0;
}

/** Whether an OAuth grant's checkout may still take Pay: its grant working and its app not stopped. */
export async function apiCheckoutGrantStopped(
  db: Database | Tx,
  grantUuid: string,
): Promise<boolean> {
  const [row] = await db
    .select({
      revokedAt: oauthGrants.revokedAt,
      reviewState: oauthApps.reviewState,
      deletedAt: oauthApps.deletedAt,
    })
    .from(oauthGrants)
    .innerJoin(oauthApps, eq(oauthApps.id, oauthGrants.appId))
    .where(eq(oauthGrants.id, grantUuid));
  return (
    !row ||
    row.revokedAt !== null ||
    row.deletedAt !== null ||
    row.reviewState === 'suspended'
  );
}

/** How many accounts each app is connected to now, by mode (for Ops and the owner). */
export async function appConnectionCounts(
  db: Database,
  appUuid: string,
): Promise<{ live: number; test: number }> {
  const rows = await db
    .select({ mode: oauthGrants.mode, n: sql<number>`count(*)::int` })
    .from(oauthGrants)
    .where(and(eq(oauthGrants.appId, appUuid), isNull(oauthGrants.revokedAt)))
    .groupBy(oauthGrants.mode);
  return {
    live: rows.find((r) => r.mode === 'live')?.n ?? 0,
    test: rows.find((r) => r.mode === 'test')?.n ?? 0,
  };
}

/** The scopes of the account's active grant for this app and mode, or null when none (decision 7). */
export async function activeGrantScopes(
  db: Database | Tx,
  {
    appUuid,
    userId,
    mode,
  }: { appUuid: string; userId: string; mode: ApiKeyMode },
): Promise<PublicApiScope[] | null> {
  const [row] = await db
    .select({ scopes: oauthGrants.scopes })
    .from(oauthGrants)
    .where(
      and(
        eq(oauthGrants.appId, appUuid),
        eq(oauthGrants.userId, userId),
        eq(oauthGrants.mode, mode),
        isNull(oauthGrants.revokedAt),
      ),
    );
  return row ? (row.scopes as PublicApiScope[]) : null;
}
