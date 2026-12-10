import { REFERRAL_NOTICE_COPY } from '@tipme/contracts';
import { lagosDateOf, lagosDateWords } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { notifications } from '../schema.js';
import { mailOwner } from './account-mail.js';
import { safeError } from './errors.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { ensureReferralCode } from './referrals.js';

/*
 * Telling a person they were made a BRM, or that the role ended (spec 2026-12-10 §5). Words come
 * from REFERRAL_NOTICE_COPY (no reward or money word, never the payment partner). Both mails are
 * account mail, not a preference: they go to the verified address whatever the person's settings.
 */

const WELCOME_BATCH = 200;

/** The first word of the BRM's display name, as the mail greets them. */
const firstNameOf = (displayName: string): string =>
  displayName.trim().split(/\s+/)[0] ?? displayName;

/** A calendar day (`YYYY-MM-DD`) worded for a notice: "10 December 2026". */
const wordsOfDay = (day: string): string =>
  lagosDateWords(new Date(`${day}T12:00:00Z`));

/** Logs a failed telling without any personal data; the daily run tries again. */
export function warnWelcomeFailed(error: unknown): void {
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'referral.welcome_failed',
      ...safeError(error),
    }),
  );
}

/**
 * Tells one open BRM, once: claims `welcomed_at`, writes the in-app notice and queues the email in
 * the same transaction. False when nothing was claimed (already told, ended, or not found).
 */
export async function welcomeBrm(
  db: Database,
  sealing: MailSealing,
  input: { brmId: string; now: Date },
): Promise<boolean> {
  const owner = await db.execute<{ user_id: string }>(
    sql`SELECT user_id FROM referral_brms WHERE id = ${input.brmId}::uuid`,
  );
  const userId = owner.rows[0]?.user_id;
  if (!userId) return false;
  const code = await ensureReferralCode(db, userId).catch(() => null);
  return db.transaction(async (tx) => {
    const claimed = await tx.execute<{
      user_id: string;
      display_name: string;
      starts_on: string;
    }>(sql`
      UPDATE referral_brms SET welcomed_at = ${input.now.toISOString()}::timestamptz
       WHERE id = ${input.brmId}::uuid AND welcomed_at IS NULL AND ends_on IS NULL
      RETURNING user_id, display_name, starts_on::text AS starts_on`);
    const brm = claimed.rows[0];
    if (!brm) return false;
    const startsLater = brm.starts_on > lagosDateOf(input.now);
    await tx.insert(notifications).values({
      id: newId(),
      userId: brm.user_id,
      kind: 'referral_brm_made',
      title: REFERRAL_NOTICE_COPY.brmMadeTitle,
      body: REFERRAL_NOTICE_COPY.brmMadeBody(
        startsLater ? wordsOfDay(brm.starts_on) : null,
      ),
      createdAt: input.now,
    });
    await mailOwner(tx, sealing, {
      userId: brm.user_id,
      type: 'referral_brm_made',
      data: {
        firstName: firstNameOf(brm.display_name),
        code: code?.code ?? null,
        startsOn: startsLater ? brm.starts_on : null,
      },
      dedupeKey: `referral_brm_made.${input.brmId}`,
      now: input.now,
    });
    return true;
  });
}

/**
 * Tells every open BRM nobody has told yet (made while the `referrals` switch was off, or when
 * telling failed), 200 at a time. A BRM that ended before being told is never told.
 */
export async function welcomeWaitingBrms(
  db: Database,
  sealing: MailSealing,
  input: { now: Date },
): Promise<{ welcomed: number }> {
  let welcomed = 0;
  // Keyset paging: a row that fails or is skipped is never fetched again in this run.
  type Cursor = { createdAt: string; id: string };
  let after = null as Cursor | null;
  for (;;) {
    const page = await db.execute<{ id: string; created_at: string }>(sql`
      SELECT id, created_at::text AS created_at FROM referral_brms
       WHERE ends_on IS NULL AND welcomed_at IS NULL
         ${after ? sql`AND (created_at, id) > (${after.createdAt}::timestamptz, ${after.id}::uuid)` : sql``}
       ORDER BY created_at, id
       LIMIT ${WELCOME_BATCH}`);
    const rows = page.rows;
    for (const row of rows) {
      try {
        if (await welcomeBrm(db, sealing, { brmId: row.id, now: input.now }))
          welcomed += 1;
      } catch (error) {
        // One failure must not stop the rest; it stays untold and the next run tries again.
        warnWelcomeFailed(error);
      }
    }
    const last = rows[rows.length - 1];
    if (!last || rows.length < WELCOME_BATCH) return { welcomed };
    after = { createdAt: last.created_at, id: last.id };
  }
}

/**
 * The in-app notice and the email for a BRM role that ends `endsOn`, inside the caller's
 * transaction. Told only if the person was told they were made one (the caller checks).
 */
export async function tellBrmEnded(
  tx: Tx,
  sealing: MailSealing,
  input: {
    brmId: string;
    userId: string;
    displayName: string;
    endsOn: string;
    now: Date;
  },
): Promise<void> {
  const ended = input.endsOn <= lagosDateOf(input.now);
  await tx.insert(notifications).values({
    id: newId(),
    userId: input.userId,
    kind: 'referral_brm_ended',
    title: REFERRAL_NOTICE_COPY.brmEndedTitle(ended, wordsOfDay(input.endsOn)),
    body: REFERRAL_NOTICE_COPY.brmEndedBody,
    createdAt: input.now,
  });
  await mailOwner(tx, sealing, {
    userId: input.userId,
    type: 'referral_brm_ended',
    data: {
      firstName: firstNameOf(input.displayName),
      endsOn: input.endsOn,
      ended,
    },
    dedupeKey: `referral_brm_ended.${input.brmId}`,
    now: input.now,
  });
}
