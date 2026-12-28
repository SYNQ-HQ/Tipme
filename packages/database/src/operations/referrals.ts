import { randomInt } from 'node:crypto';
import { and, eq, gt, ne, or, sql } from 'drizzle-orm';
import {
  DAY_MS,
  normaliseReferralCode,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  REFERRAL_WINDOW_DAYS,
  type ReferralBasis,
  type ReferralFlagKind,
} from '@tipme/contracts';
import type { Database, Tx } from '../client.js';
import {
  referralAttributions,
  referralCodes,
  referralDeviceMarks,
  referralFlags,
  sessions,
} from '../schema.js';
import { guarded, safeError } from './errors.js';
import { newId } from './ids.js';
import {
  noticeReferralSignedUp,
  warnNoticeFailed,
} from './referral-notices.js';

const CODE_TRIES = 5;
/** More than this many sign-ups on one code from one device or browser hash in a day is a burst. */
const BURST_LIMIT = 5;

type Executor = Database | Tx;

function randomCode(): string {
  let code = '';
  for (let i = 0; i < REFERRAL_CODE_LENGTH; i += 1)
    code += REFERRAL_CODE_ALPHABET[randomInt(REFERRAL_CODE_ALPHABET.length)];
  return code;
}

/**
 * The account's live referral code, creating a random standard one only when the account has never
 * had a code. Null means every code the account has was switched off by staff: it is not replaced.
 * Safe to call twice at once: the second insert hits the one-live-code-per-account index, does
 * nothing, and reads the first's row.
 */
export function ensureReferralCode(
  db: Database,
  userId: string,
): Promise<{ id: string; code: string } | null> {
  return guarded(async () => {
    const own = () =>
      db
        .select({
          id: referralCodes.id,
          code: referralCodes.code,
          switchedOffAt: referralCodes.switchedOffAt,
        })
        .from(referralCodes)
        .where(eq(referralCodes.userId, userId));
    const read = async () => {
      const codes = await own();
      const live = codes.find((row) => row.switchedOffAt === null);
      return {
        live: live ? { id: live.id, code: live.code } : null,
        any: codes.length > 0,
      };
    };
    for (let attempt = 0; attempt < CODE_TRIES; attempt += 1) {
      const seen = await read();
      if (seen.live) return seen.live;
      if (seen.any) return null;
      const [inserted] = await db
        .insert(referralCodes)
        .values({ id: newId(), code: randomCode(), userId })
        .onConflictDoNothing()
        .returning({ id: referralCodes.id, code: referralCodes.code });
      if (inserted) return inserted;
    }
    const last = await read();
    if (last.live) return last.live;
    throw new Error('referral code could not be created');
  });
}

/** The code's row when it exists and is not switched off; matched without regard to case. */
export async function findLiveCode(
  db: Executor,
  code: string,
): Promise<{ id: string; userId: string } | null> {
  const normal = normaliseReferralCode(code);
  if (!normal) return null;
  const [row] = await db
    .select({ id: referralCodes.id, userId: referralCodes.userId })
    .from(referralCodes)
    .where(
      and(
        sql`upper(${referralCodes.code}) = ${normal}`,
        sql`${referralCodes.switchedOffAt} IS NULL`,
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Remembers that this device saw this code. First code wins for 30 days: with the signed cookie
 * (same browser) a live mark for another code is kept as it is; without it the second code is
 * marked too, so the device then names two codes and matches neither (look-alike phones).
 * `firstSeenAt` is when the browser's cookie first saw the code (a mark for the cookie's code
 * written on a later visit): the mark then ends 30 days from then, like the cookie, and none is
 * written once that has passed. Without it the window starts now.
 */
export function recordDeviceMark(
  db: Database,
  input: {
    deviceHash: string;
    codeId: string;
    hadValidCookie: boolean;
    firstSeenAt?: Date;
    now: Date;
  },
): Promise<'recorded' | 'kept' | 'expired'> {
  const { deviceHash, codeId, hadValidCookie, now } = input;
  // Never later than now: a cookie may be read up to a few minutes in the future (clock skew).
  const firstSeenAt =
    input.firstSeenAt && input.firstSeenAt < now ? input.firstSeenAt : now;
  const expiresAt = new Date(
    firstSeenAt.getTime() + REFERRAL_WINDOW_DAYS * DAY_MS,
  );
  if (expiresAt <= now) return Promise.resolve('expired');
  return guarded(() =>
    db.transaction(async (tx) => {
      // One writer per device hash, so two visits at once cannot both decide to insert.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${'referral_mark:' + deviceHash}))`,
      );
      await tx
        .delete(referralDeviceMarks)
        .where(
          and(
            eq(referralDeviceMarks.deviceHash, deviceHash),
            sql`${referralDeviceMarks.expiresAt} <= ${now}`,
          ),
        );
      const live = await tx
        .select({ codeId: referralDeviceMarks.codeId })
        .from(referralDeviceMarks)
        .where(eq(referralDeviceMarks.deviceHash, deviceHash));
      if (live.some((mark) => mark.codeId === codeId)) return 'kept';
      if (live.length > 0 && hadValidCookie) return 'kept';
      await tx.insert(referralDeviceMarks).values({
        id: newId(),
        deviceHash,
        codeId,
        firstSeenAt,
        expiresAt,
      });
      return 'recorded';
    }),
  );
}

/** Deletes every mark this device holds: the person asked for it to be forgotten. */
export function forgetDeviceMarks(
  db: Database,
  deviceHash: string,
): Promise<void> {
  return guarded(async () => {
    await db
      .delete(referralDeviceMarks)
      .where(eq(referralDeviceMarks.deviceHash, deviceHash));
  });
}

/** The distinct codes this device hash holds live marks for, with whether each is switched on. */
async function liveMarkCodes(
  db: Executor,
  deviceHash: string,
  now: Date,
): Promise<
  { id: string; userId: string; code: string; switchedOff: boolean }[]
> {
  const rows = await db
    .selectDistinct({
      id: referralCodes.id,
      userId: referralCodes.userId,
      code: referralCodes.code,
      switchedOffAt: referralCodes.switchedOffAt,
    })
    .from(referralDeviceMarks)
    .innerJoin(referralCodes, eq(referralCodes.id, referralDeviceMarks.codeId))
    .where(
      and(
        eq(referralDeviceMarks.deviceHash, deviceHash),
        gt(referralDeviceMarks.expiresAt, now),
      ),
    );
  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    code: row.code,
    switchedOff: row.switchedOffAt !== null,
  }));
}

/**
 * The one place that decides which remembered code a visitor has: the signed cookie's code when it
 * is live, else the device's single live mark. A device whose live marks name two different codes
 * gives nothing. Used by pendingCodeFor and by attachReferral, so the form and the sign-up agree.
 */
async function rememberedCode(
  db: Executor,
  input: { cookieCode: string | null; deviceHash: string | null; now: Date },
): Promise<{
  id: string;
  userId: string;
  code: string;
  basis: 'cookie' | 'device';
} | null> {
  if (input.cookieCode) {
    const normal = normaliseReferralCode(input.cookieCode);
    const live = normal ? await findLiveCode(db, normal) : null;
    if (live) {
      const [row] = await db
        .select({ code: referralCodes.code })
        .from(referralCodes)
        .where(eq(referralCodes.id, live.id));
      if (row) return { ...live, code: row.code, basis: 'cookie' };
    }
  }
  if (!input.deviceHash) return null;
  const codes = await liveMarkCodes(db, input.deviceHash, input.now);
  const only = codes.length === 1 ? codes[0] : undefined;
  if (!only || only.switchedOff) return null;
  return { ...only, basis: 'device' };
}

/** The code waiting for this visitor (see rememberedCode); null leaves the typed-code field open. */
export function pendingCodeFor(
  db: Database,
  input: {
    cookieCode: string | null;
    deviceHash: string | null;
    now: Date;
  },
): Promise<{ code: string; basis: 'cookie' | 'device' } | null> {
  return guarded(async () => {
    const found = await rememberedCode(db, input);
    return found ? { code: found.code, basis: found.basis } : null;
  });
}

export type ReferralAtCreation = {
  cookieCode: string | null;
  deviceHash: string | null;
  typedCode: string | null;
  browserHash: string | null;
};

/**
 * Fixes the referral for an account created in `tx`: cookie, then device mark, then typed code
 * (a typed code is never trusted when a cookie or a single device mark exists). Flags never block.
 * Runs in a savepoint and never throws: any error is logged without personal data and gives
 * 'none', so a referral problem cannot fail a sign-up.
 */
export async function attachReferral(
  tx: Tx,
  input: { userId: string; referral: ReferralAtCreation; now: Date },
): Promise<'attached' | 'none'> {
  try {
    return await tx.transaction((sp) => attachIn(sp, input));
  } catch (error) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        event: 'referral.attach_failed',
        ...safeError(error),
      }),
    );
    return 'none';
  }
}

async function attachIn(
  tx: Tx,
  input: { userId: string; referral: ReferralAtCreation; now: Date },
): Promise<'attached' | 'none'> {
  const { userId, referral, now } = input;
  const deviceHash = referral.deviceHash;
  const browserHash = referral.browserHash;
  let chosen: { id: string; userId: string; basis: ReferralBasis } | null =
    null;
  const remembered = await rememberedCode(tx, {
    cookieCode: referral.cookieCode,
    deviceHash,
    now,
  });
  if (remembered) {
    if (remembered.userId !== userId)
      chosen = {
        id: remembered.id,
        userId: remembered.userId,
        basis: remembered.basis,
      };
  } else if (referral.typedCode) {
    // Nothing usable is remembered (the form left the field open), so the typed code may attach.
    const live = await findLiveCode(tx, referral.typedCode);
    if (live && live.userId !== userId) chosen = { ...live, basis: 'typed' };
  }
  // Two codes on one device, whichever layer decided: worth a flag for staff.
  const collision = deviceHash
    ? (await liveMarkCodes(tx, deviceHash, now)).length > 1
    : false;
  if (!chosen) return 'none';

  // Other sign-ups on the same code wait here until this sign-up's transaction commits, so each
  // sees the earlier ones' rows and parallel sign-ups cannot dodge the burst count or the
  // mark_reused lookup. A single lock, so it cannot deadlock with recordDeviceMark's referral_mark.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'referral_attach:' + chosen.id}))`,
  );

  const attributionId = newId();
  await tx.insert(referralAttributions).values({
    id: attributionId,
    userId,
    codeId: chosen.id,
    referrerUserId: chosen.userId,
    basis: chosen.basis,
    browserHash,
    deviceHash,
    createdAt: now,
  });

  const flags: ReferralFlagKind[] = [];
  if (browserHash) {
    const [same] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, chosen.userId),
          eq(sessions.deviceHash, browserHash),
        ),
      )
      .limit(1);
    if (same) flags.push('same_browser');
  }
  if (deviceHash) {
    const [same] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, chosen.userId),
          eq(sessions.deviceFingerprint, deviceHash),
        ),
      )
      .limit(1);
    if (same) flags.push('same_device');
  }
  const hashes = [
    deviceHash ? eq(referralAttributions.deviceHash, deviceHash) : null,
    browserHash ? eq(referralAttributions.browserHash, browserHash) : null,
  ].filter((clause) => clause !== null);
  if (hashes.length > 0) {
    // No upper bound on created_at: under the per-code lock every committed row was attached before
    // this one, whatever `now` its caller read before waiting for the lock.
    const [counted] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(referralAttributions)
      .where(
        and(
          eq(referralAttributions.codeId, chosen.id),
          gt(referralAttributions.createdAt, new Date(now.getTime() - DAY_MS)),
          or(...hashes),
        ),
      );
    if ((counted?.n ?? 0) > BURST_LIMIT) flags.push('burst');
  }
  if (collision) flags.push('device_collision');
  if (chosen.basis === 'device' && deviceHash) {
    const [reused] = await tx
      .select({ id: referralAttributions.id })
      .from(referralAttributions)
      .where(
        and(
          eq(referralAttributions.basis, 'device'),
          eq(referralAttributions.deviceHash, deviceHash),
          eq(referralAttributions.codeId, chosen.id),
          ne(referralAttributions.userId, userId),
        ),
      )
      .limit(1);
    if (reused) flags.push('mark_reused');
  }
  if (flags.length > 0)
    await tx
      .insert(referralFlags)
      .values(flags.map((kind) => ({ id: newId(), attributionId, kind })))
      .onConflictDoNothing();
  // Telling the referrer is best effort, in its own savepoint: a failed notice never loses the referral.
  const referrerUserId = chosen.userId;
  try {
    await tx.transaction((sp) =>
      noticeReferralSignedUp(sp, {
        attributionId,
        referrerUserId,
        now,
      }),
    );
  } catch (error) {
    warnNoticeFailed(error);
  }
  return 'attached';
}
