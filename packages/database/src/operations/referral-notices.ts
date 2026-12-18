import { REFERRAL_NOTICE_COPY, referralWho } from '@tipme/contracts';
import { lagosDateOf, lagosDateWords } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { notifications } from '../schema.js';
import { mailOwner } from './account-mail.js';
import { safeError } from './errors.js';
import { newId } from './ids.js';
import type { MailSealing } from './mail-queue.js';
import { KIND_SQL, NAME_SQL } from './referral-admin-shared.js';
import { ensureReferralCode } from './referrals.js';

/*
 * Telling a person they were made a BRM, or that the role ended (spec 2026-12-10 §5). Words come
 * from REFERRAL_NOTICE_COPY, which follows the referral word rules in the plan's Global
 * Constraints. Both mails are account mail, not a preference: they go to the verified address
 * whatever the person's settings.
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

/** Logs a failed "your BRM role ended" telling without any personal data. The end itself stands. */
export function warnEndedNoticeFailed(error: unknown): void {
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'referral.ended_notice_failed',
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

/** Logs a notice that could not be written, without any personal data; the referral stays. */
export function warnNoticeFailed(error: unknown): void {
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'referral.notice_failed',
      ...safeError(error),
    }),
  );
}

/**
 * Tells a referrer someone signed up with their link, inside the caller's transaction. Never names
 * the person (at sign-up they have no handle or business yet), for a BRM too. Written at most once
 * per referral (the unique index on kind and referral). The caller wraps it in a savepoint.
 */
export async function noticeReferralSignedUp(
  tx: Tx,
  input: { attributionId: string; referrerUserId: string; now: Date },
): Promise<void> {
  await tx
    .insert(notifications)
    .values({
      id: newId(),
      userId: input.referrerUserId,
      kind: 'referral_signed_up',
      referralAttributionId: input.attributionId,
      title: REFERRAL_NOTICE_COPY.signedUpTitle,
      body: REFERRAL_NOTICE_COPY.signedUpBody,
      createdAt: input.now,
    })
    .onConflictDoNothing();
}

/**
 * Tells each referrer their referral's page went live, got its first tip (never an amount), or qualified. A name is shown only to a BRM
 * covering the Lagos day of `now` (handle or business name, nothing else); an ordinary referrer
 * reads "Someone you referred". Excluded referrals are skipped. Returns how many were written; a
 * notice already written is left alone, so a repeat tells nobody twice.
 */
export async function noticeStageMoves(
  tx: Tx,
  input: {
    stage: 'page_live' | 'first_tip' | 'qualified';
    attributionIds: string[];
    now: Date;
  },
): Promise<number> {
  if (input.attributionIds.length === 0) return 0;
  const day = lagosDateOf(input.now);
  const ids = sql.join(
    input.attributionIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const found = await tx.execute<{
    id: string;
    referrer_user_id: string;
    name: string | null;
    kind: 'person' | 'business';
    is_brm: boolean;
  }>(sql`
    SELECT a.id, a.referrer_user_id, ${NAME_SQL} AS name, ${KIND_SQL} AS kind,
           EXISTS (SELECT 1 FROM referral_brms b
                    WHERE b.user_id = a.referrer_user_id AND b.starts_on <= ${day}::date
                      AND (b.ends_on IS NULL OR b.ends_on >= ${day}::date)) AS is_brm
      FROM referral_attributions a
     WHERE a.id IN (${ids}) AND a.excluded_at IS NULL`);
  const words = {
    page_live: {
      kind: 'referral_page_live',
      title: REFERRAL_NOTICE_COPY.pageLiveTitle,
      body: REFERRAL_NOTICE_COPY.pageLiveBody,
    },
    first_tip: {
      kind: 'referral_first_tip',
      title: REFERRAL_NOTICE_COPY.firstTipTitle,
      body: REFERRAL_NOTICE_COPY.firstTipBody,
    },
    qualified: {
      kind: 'referral_qualified',
      title: REFERRAL_NOTICE_COPY.qualifiedTitle,
      body: REFERRAL_NOTICE_COPY.qualifiedBody,
    },
  } as const;
  const said = words[input.stage];
  let written = 0;
  for (const row of found.rows) {
    const who = referralWho(row.is_brm ? row.name : null, row.kind);
    const inserted = await tx
      .insert(notifications)
      .values({
        id: newId(),
        userId: row.referrer_user_id,
        kind: said.kind,
        referralAttributionId: row.id,
        title: said.title(who),
        body: said.body,
        createdAt: input.now,
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    written += inserted.length;
  }
  return written;
}
