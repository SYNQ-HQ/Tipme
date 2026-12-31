import {
  BROWSER_LOCK_AFTER_MS,
  type BrowserLockView,
  type FeatureSwitch,
} from '@tipme/contracts';
import { and, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { featureSwitches, profiles, sessions, users } from '../schema.js';
import { maskEmail } from './email-address.js';
import {
  checkEmailCode,
  issueEmailCode,
  type EmailCodeLocked,
  type IssuedEmailCode,
} from './email-sign-in.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { isLocked } from './sessions.js';
import { assertPinIsRight, pinOpens } from './withdrawal-pin.js';

/*
 * The website's lock (owner, 31 Dec 2026; ADR-0026). `sessions.open_until` is the whole of it: null
 * while a browser hasn't turned it on, and otherwise the moment from which it is locked. Using the
 * site moves it on; only the PIN, an emailed code or signing in again does once it has passed.
 */

const SWITCH: FeatureSwitch = 'browser_lock';

const openFrom = (now: Date) => new Date(now.getTime() + BROWSER_LOCK_AFTER_MS);

/** Read here every time, never through `featureOn`, as the lock itself is (sessions.ts). */
async function offered(db: Pick<Database, 'select'>): Promise<boolean> {
  const [row] = await db
    .select({ enabled: featureSwitches.enabled })
    .from(featureSwitches)
    .where(eq(featureSwitches.key, SWITCH));
  return row?.enabled ?? false;
}

/** The person's confirmed address, or null: with none, no code could ever open a browser. */
async function addressOf(
  tx: Database | Tx,
  userId: string,
): Promise<string | null> {
  const [user] = await tx
    .select({
      email: users.email,
      verifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, userId));
  return user?.email && user.verifiedAt && !user.deletedAt
    ? user.email.toLowerCase()
    : null;
}

/** Turns this browser's lock on or off. The caller has checked that it is not locked now. */
export function setBrowserLock(
  db: Database,
  input: { userId: string; sessionId: string; on: boolean; now?: Date },
): Promise<{ status: 'ok' | 'off' | 'no_email' }> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    if (!(await offered(db))) return { status: 'off' };
    if (input.on && !(await addressOf(db, input.userId)))
      return { status: 'no_email' };
    await db
      .update(sessions)
      .set({ openUntil: input.on ? openFrom(now) : null })
      .where(
        and(
          eq(sessions.id, input.sessionId),
          eq(sessions.userId, input.userId),
          isNull(sessions.revokedAt),
        ),
      );
    return { status: 'ok' };
  });
}

/**
 * The person is here: 15 more minutes. One statement, so a browser whose time has just passed stays
 * locked. `off`: this browser has no lock, and none is begun.
 */
export function stayOpen(
  db: Database,
  input: { sessionId: string; now?: Date },
): Promise<'open' | 'locked' | 'off'> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    if (!(await offered(db))) return 'off';
    const moved = await db
      .update(sessions)
      .set({ openUntil: openFrom(now) })
      .where(and(eq(sessions.id, input.sessionId), gt(sessions.openUntil, now)))
      .returning({ id: sessions.id });
    if (moved.length > 0) return 'open';
    const [row] = await db
      .select({ openUntil: sessions.openUntil })
      .from(sessions)
      .where(eq(sessions.id, input.sessionId));
    return row?.openUntil ? 'locked' : 'off';
  });
}

/** What Settings and the locked page need, or null while the switch is off. */
export function browserLockView(
  db: Database,
  input: { userId: string; sessionId: string; now?: Date },
): Promise<BrowserLockView | null> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    if (!(await offered(db))) return null;
    const [row] = await db
      .select({
        openUntil: sessions.openUntil,
        handle: profiles.handle,
        email: users.email,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(profiles, eq(profiles.userId, sessions.userId))
      .where(
        and(
          eq(sessions.id, input.sessionId),
          eq(sessions.userId, input.userId),
        ),
      );
    if (!row) return null;
    return {
      on: row.openUntil !== null,
      locked: await isLocked(db, row.openUntil, now),
      who: row.handle
        ? `@${row.handle}`
        : row.email
          ? maskEmail(row.email)
          : '',
      pin: await pinOpens(db, input.userId),
    };
  });
}

/** Emails the code that opens a locked browser, to the account's own confirmed address. */
export function requestBrowserUnlockCode(
  db: Database,
  sealing: MailSealing,
  input: { userId: string; secret: string; now?: Date },
): Promise<IssuedEmailCode | { status: 'off' | 'no_email' }> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!(await offered(tx))) return { status: 'off' };
      const email = await addressOf(tx, input.userId);
      if (!email) return { status: 'no_email' };
      return issueEmailCode(tx, sealing, {
        email,
        purpose: 'browser_unlock',
        mailType: 'browser_unlock_code',
        secret: input.secret,
        userId: input.userId,
        now,
      });
    }),
  );
}

export type OpenBrowserLock =
  'open' | 'invalid' | 'expired' | 'no_email' | 'signed_out' | EmailCodeLocked;

/**
 * Opens a locked browser with the PIN or the emailed code. One that isn't locked is open already, and
 * nothing is judged: no answer here says whether a PIN is right except to a browser that is locked.
 * A wrong PIN throws, as a withdrawal's does; a refused code is answered, so its wrong try is kept.
 */
export async function openBrowserLock(
  db: Database,
  sealing: MailSealing,
  input: {
    userId: string;
    sessionId: string;
    pin?: string;
    emailCode?: string;
    secret: string;
    now?: Date;
  },
): Promise<OpenBrowserLock> {
  const now = input.now ?? new Date();
  const { userId, sessionId, secret, emailCode } = input;
  const own = and(
    eq(sessions.id, sessionId),
    eq(sessions.userId, userId),
    isNull(sessions.revokedAt),
  );
  const found = await guarded(async () => {
    const [row] = await db
      .select({ openUntil: sessions.openUntil })
      .from(sessions)
      .where(own);
    return row && { locked: await isLocked(db, row.openUntil, now) };
  });
  if (!found) return 'signed_out';
  if (!found.locked) return 'open';

  /** Only where the lock is still on: one turned off meanwhile stays off. */
  const unlock = async (tx: Database | Tx): Promise<OpenBrowserLock> => {
    await tx
      .update(sessions)
      .set({ openUntil: openFrom(now) })
      .where(and(own, isNotNull(sessions.openUntil)));
    const [row] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(own);
    return row ? 'open' : 'signed_out';
  };
  if (emailCode === undefined) {
    await assertPinIsRight(db, {
      userId,
      pin: { entered: input.pin, secret, sealing },
      now,
    });
    return guarded(() => unlock(db));
  }
  return guarded(() =>
    db.transaction(async (tx): Promise<OpenBrowserLock> => {
      const email = await addressOf(tx, userId);
      if (!email) return 'no_email';
      const checked = await checkEmailCode(tx, {
        email,
        purpose: 'browser_unlock',
        code: emailCode,
        secret,
        now,
      });
      return checked === 'ok' ? unlock(tx) : checked;
    }),
  );
}
