import { createHash, randomBytes } from 'node:crypto';
import { BROWSER_LOCK_AFTER_MS } from '@tipme/contracts';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { featureSwitches, sessions, users } from '../schema.js';
import { recordAudit } from './audit.js';
import { guarded } from './errors.js';
import { isActiveStaff } from './staff.js';
import { newId } from './ids.js';

/** A session ends this long after sign-in, however often it is used (the cookie's own life). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** A new session. The token goes into the cookie; only its SHA-256 is stored. */
export function createSession(
  db: Database,
  input: {
    userId: string;
    deviceLabel: string;
    deviceHash?: string | null;
    /** Keyed hash of the device signals; passed only while referrals and device matching are both on. */
    deviceFingerprint?: string | null;
    now?: Date;
  },
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const token = randomBytes(32).toString('base64url');
  const sessionId = newId();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  return guarded(async () => {
    // "Lock this browser" is the browser's (ADR-0026): signing in again there keeps it, open to begin with.
    const [last] = input.deviceHash
      ? await db
          .select({ openUntil: sessions.openUntil })
          .from(sessions)
          .where(
            and(
              eq(sessions.userId, input.userId),
              eq(sessions.deviceHash, input.deviceHash),
            ),
          )
          .orderBy(desc(sessions.createdAt))
          .limit(1)
      : [];
    await db.insert(sessions).values({
      id: sessionId,
      userId: input.userId,
      tokenSha256: hashToken(token),
      deviceLabel: input.deviceLabel.slice(0, 80),
      deviceHash: input.deviceHash ?? null,
      deviceFingerprint: input.deviceFingerprint ?? null,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      openUntil: last?.openUntil
        ? new Date(now.getTime() + BROWSER_LOCK_AFTER_MS)
        : null,
    });
    return { token, sessionId, expiresAt };
  });
}

export interface LiveSession {
  sessionId: string;
  userId: string;
  expiresAt: Date;
}

/**
 * The live session for a cookie token, locked or not, or null. Only the session guard asks this: it
 * must tell a locked browser so. Everything else asks `resolveSession`. Use is recorded but never
 * extends it, nor keeps a browser open (`stayOpen` does).
 */
export function resolveSessionOrLocked(
  db: Database,
  token: string,
  now: Date,
): Promise<(LiveSession & { locked: boolean }) | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return Promise.resolve(null);
  return guarded(async () => {
    const [row] = await db
      .update(sessions)
      .set({ lastSeenAt: now })
      .where(
        and(
          eq(sessions.tokenSha256, hashToken(token)),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      )
      .returning({
        sessionId: sessions.id,
        userId: sessions.userId,
        // A live stream closes at this instant (additive; no extra query).
        expiresAt: sessions.expiresAt,
        openUntil: sessions.openUntil,
      });
    if (!row) return null;
    const [user] = await db
      .select({ deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, row.userId));
    if (!user || user.deletedAt) return null;
    const { openUntil, ...session } = row;
    return { ...session, locked: await isLocked(db, openUntil, now) };
  });
}

/** The live session for a cookie token, or null. A locked browser has none (ADR-0026). */
export async function resolveSession(
  db: Database,
  token: string,
  now: Date,
): Promise<LiveSession | null> {
  const found = await resolveSessionOrLocked(db, token, now);
  if (!found || found.locked) return null;
  const { sessionId, userId, expiresAt } = found;
  return { sessionId, userId, expiresAt };
}

/**
 * Whether a browser is locked (ADR-0026). The switch is asked only about one left too long, and from
 * the database, never `featureOn`: that answers "off" when it can't read, which would open it. A lost
 * row counts as on: a lock can only be turned on while the switch is.
 */
export async function isLocked(
  db: Pick<Database, 'select'>,
  openUntil: Date | null,
  now: Date,
): Promise<boolean> {
  if (!openUntil || openUntil > now) return false;
  const [row] = await db
    .select({ enabled: featureSwitches.enabled })
    .from(featureSwitches)
    .where(eq(featureSwitches.key, 'browser_lock'));
  return row?.enabled ?? true;
}

export function listSessions(
  db: Database,
  userId: string,
  now: Date = new Date(),
): Promise<
  {
    id: string;
    deviceLabel: string;
    createdAt: Date;
    lastSeenAt: Date;
    expiresAt: Date;
  }[]
> {
  return guarded(() =>
    db
      .select({
        id: sessions.id,
        deviceLabel: sessions.deviceLabel,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, userId),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      )
      .orderBy(desc(sessions.lastSeenAt)),
  );
}

/** Revokes one of the user's own sessions; another user's session is never touched. */
export function revokeSession(
  db: Database,
  input: { userId: string; sessionId: string; now?: Date },
): Promise<void> {
  return guarded(async () => {
    await db
      .update(sessions)
      .set({ revokedAt: input.now ?? new Date() })
      .where(
        and(
          eq(sessions.id, input.sessionId),
          eq(sessions.userId, input.userId),
          isNull(sessions.revokedAt),
        ),
      );
  });
}

export function revokeAllSessions(
  db: Database | Tx,
  input: { userId: string; exceptSessionId?: string; now?: Date },
): Promise<void> {
  return guarded(async () => {
    await db
      .update(sessions)
      .set({ revokedAt: input.now ?? new Date() })
      .where(
        and(
          eq(sessions.userId, input.userId),
          isNull(sessions.revokedAt),
          ...(input.exceptSessionId
            ? [ne(sessions.id, input.exceptSessionId)]
            : []),
        ),
      );
  });
}

/**
 * Staff end every session of an account, for a reported takeover: audited with the written reason.
 * Not a staff account, whose access is handled through grants. Tells the caller why not.
 */
export function endAccountSessions(
  db: Database,
  input: { staffUserId: string; userId: string; reason: string; now?: Date },
): Promise<'ended' | 'not_found' | 'staff_account'> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.userId));
    if (!user) return 'not_found';
    if (await isActiveStaff(db, input.userId)) return 'staff_account';
    await db.transaction(async (tx) => {
      await revokeAllSessions(tx, { userId: input.userId, now });
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'account.sessions_ended',
        permission: 'recoveries.manage',
        subjectType: 'user',
        subjectId: input.userId,
        reason: input.reason,
        now,
      });
    });
    return 'ended';
  });
}
