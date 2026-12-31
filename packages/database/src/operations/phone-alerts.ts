import {
  type MyPhoneAlerts,
  type PhoneAlertChoices,
  type PhoneAlertKind,
  type PhoneAlertsRequest,
  type PhonePlatform,
} from '@tipme/contracts';
import {
  phoneAlertRetryMs,
  phoneAlertWords,
  type PhoneAlertEvent,
} from '@tipme/domain';
import { and, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { phoneAlerts, phones, sessions } from '../schema.js';
import { guarded } from './errors.js';
import { featureOn } from './feature-switches.js';
import { newId } from './ids.js';

/*
 * Notifications on the phone (ADR-0020). What there is to tell is written in the same transaction as the
 * event it tells of, one row a phone; the worker sends the rows to Apple and Google. A phone belongs to the
 * session it signed in with, so signing out, here or from another device, ends its notifications.
 */

type Owner = { userId: string; sessionId: string };

const choicesOf = (row: PhoneAlertChoices): PhoneAlertChoices => ({
  tips: row.tips,
  withdrawals: row.withdrawals,
  account: row.account,
  details: row.details,
});

/** This phone's choices, and whether TipMe sends any at all. */
export function myPhoneAlerts(
  db: Database,
  owner: Owner,
): Promise<MyPhoneAlerts> {
  return guarded(async () => {
    const [row] = await db
      .select()
      .from(phones)
      .where(
        and(
          eq(phones.sessionId, owner.sessionId),
          eq(phones.userId, owner.userId),
        ),
      );
    return {
      available: await featureOn(db, 'phone_alerts'),
      phone: row ? choicesOf(row) : null,
    };
  });
}

/**
 * Turns notifications on for this phone, or changes its choices. The phone is found by its session, else
 * by its token (signed out and in again); someone else's row with that token goes, choices and all.
 */
export function savePhone(
  db: Database,
  input: Owner & PhoneAlertsRequest,
): Promise<PhoneAlertChoices> {
  const { userId, sessionId, platform, token, ...choices } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      // The app may say the same thing twice at once.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`phone.${token}`}, 0))`,
      );
      const found = await tx
        .select()
        .from(phones)
        .where(or(eq(phones.sessionId, sessionId), eq(phones.token, token)))
        .for('update');
      const mine =
        found.find((row) => row.sessionId === sessionId) ??
        found.find((row) => row.userId === userId);
      const values = { sessionId, platform, token, ...choices };
      if (!mine) {
        await tx.delete(phones).where(eq(phones.token, token));
        const [made] = await tx
          .insert(phones)
          .values({ id: newId(), userId, ...values })
          .returning();
        return choicesOf(made!);
      }
      await tx
        .delete(phones)
        .where(and(eq(phones.token, token), ne(phones.id, mine.id)));
      const [saved] = await tx
        .update(phones)
        .set(values)
        .where(eq(phones.id, mine.id))
        .returning();
      return choicesOf(saved!);
    }),
  );
}

/** No more notifications on this phone. */
export function forgetPhone(db: Database, owner: Owner): Promise<void> {
  return guarded(async () => {
    await db
      .delete(phones)
      .where(
        and(
          eq(phones.sessionId, owner.sessionId),
          eq(phones.userId, owner.userId),
        ),
      );
  });
}

/**
 * Leaves word for each of the person's phones that wants this kind, inside the caller's transaction.
 * Once a phone and `key`, however often the event is replayed. Nothing with the switch off.
 */
export async function alertPhones(
  tx: Tx | Database,
  input: {
    userId: string;
    kind: PhoneAlertKind;
    /** What happened, once and for all: the tip, the withdrawal's outcome. */
    key: string;
    event: PhoneAlertEvent;
    /** The app's screen a tap opens. */
    href: string;
  },
): Promise<void> {
  const now = new Date();
  const wanting = await tx
    .select({ id: phones.id, details: phones.details })
    .from(phones)
    .innerJoin(sessions, eq(sessions.id, phones.sessionId))
    .where(
      and(
        eq(phones.userId, input.userId),
        eq(phones[input.kind], true),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    );
  if (wanting.length === 0 || !(await featureOn(tx, 'phone_alerts'))) return;
  await tx
    .insert(phoneAlerts)
    .values(
      wanting.map((phone) => ({
        id: newId(),
        phoneId: phone.id,
        dedupeKey: input.key,
        kind: input.kind,
        ...phoneAlertWords(input.event, phone.details),
        href: input.href,
        nextAttemptAt: now,
      })),
    )
    .onConflictDoNothing();
}

/** Something that stops the person's tips or withdrawals, in the bell's own words. */
export const alertAccountProblem = (
  tx: Tx | Database,
  input: {
    userId: string;
    key: string;
    notice: { title: string; body: string };
    href: string;
  },
): Promise<void> =>
  alertPhones(tx, {
    userId: input.userId,
    kind: 'account',
    key: input.key,
    event: { kind: 'account', ...input.notice },
    href: input.href,
  });

export interface PhoneAlert {
  /** The same on every try, so Apple and Google show a repeat once. */
  id: string;
  platform: PhonePlatform;
  token: string;
  kind: PhoneAlertKind;
  title: string;
  body: string;
  href: string;
}
/** `gone`: the app is no longer on that phone. `refused`: another try would be refused too. */
export type PhoneAlertAnswer = 'sent' | 'gone' | 'retry' | 'refused';

/** News this old is no news: the bell and the email have told it. */
const WORTH_SENDING_MS = 86_400_000;
/** A sender that died with a row in hand: another takes it up after this. */
const CLAIM_MS = 60_000;
const KEPT_MS = 7 * 86_400_000;

/** Sends what is due, all at once; returns how many Apple or Google took. */
export function deliverPhoneAlerts(
  db: Database,
  options: {
    send: (alert: PhoneAlert) => Promise<PhoneAlertAnswer>;
    now?: Date;
    limit?: number;
    warn?: (entry: { event: string; error: string }) => void;
  },
): Promise<number> {
  const now = options.now ?? new Date();
  return guarded(async () => {
    if (!(await featureOn(db, 'phone_alerts'))) return 0;
    const claimed = await db.execute<{
      id: string;
      phone_id: string;
      platform: PhonePlatform;
      token: string;
      kind: PhoneAlertKind;
      title: string;
      body: string;
      href: string;
      attempts: number;
      worth: boolean;
    }>(sql`
      WITH due AS (
        SELECT id FROM phone_alerts
         WHERE status = 'pending' AND next_attempt_at <= ${now.toISOString()}::timestamptz
         ORDER BY next_attempt_at LIMIT ${options.limit ?? 50}
           FOR UPDATE SKIP LOCKED
      )
      UPDATE phone_alerts a
         SET attempts = a.attempts + 1,
             next_attempt_at = ${new Date(now.getTime() + CLAIM_MS).toISOString()}::timestamptz
        FROM due, phones p, sessions s
       WHERE a.id = due.id AND p.id = a.phone_id AND s.id = p.session_id
      RETURNING a.id, a.phone_id, p.platform, p.token, a.kind, a.title, a.body, a.href, a.attempts,
                (s.revoked_at IS NULL AND s.expires_at > ${now.toISOString()}::timestamptz
                 AND a.created_at > ${new Date(now.getTime() - WORTH_SENDING_MS).toISOString()}::timestamptz)
                AS worth`);
    const settle = (id: string, status: 'sent' | 'failed') =>
      db
        .update(phoneAlerts)
        .set({ status, title: '', body: '' })
        .where(eq(phoneAlerts.id, id));
    const outcomes = await Promise.all(
      claimed.rows.map(async (row) => {
        if (!row.worth) {
          await settle(row.id, 'failed');
          return 0;
        }
        let answer: PhoneAlertAnswer;
        try {
          answer = await options.send({
            id: row.id,
            platform: row.platform,
            token: row.token,
            kind: row.kind,
            title: row.title,
            body: row.body,
            href: row.href,
          });
        } catch (error) {
          options.warn?.({
            event: 'phone_alerts.send_failed',
            error: error instanceof Error ? error.name : 'unknown',
          });
          answer = 'retry';
        }
        if (answer === 'gone') {
          // Only while the row still names the token that was refused.
          await db
            .delete(phones)
            .where(
              and(eq(phones.id, row.phone_id), eq(phones.token, row.token)),
            );
          return 0;
        }
        const wait =
          answer === 'retry' ? phoneAlertRetryMs(row.attempts) : null;
        if (wait !== null) {
          await db
            .update(phoneAlerts)
            .set({ nextAttemptAt: new Date(now.getTime() + wait) })
            .where(eq(phoneAlerts.id, row.id));
          return 0;
        }
        await settle(row.id, answer === 'sent' ? 'sent' : 'failed');
        return answer === 'sent' ? 1 : 0;
      }),
    );
    return outcomes.reduce<number>((total, n) => total + n, 0);
  });
}

/** Forgets phones that are signed out, and alerts a week old whatever became of them. */
export function sweepPhoneAlerts(
  db: Database,
  now: Date = new Date(),
): Promise<{ phones: number; alerts: number }> {
  return guarded(async () => {
    const signedOut = await db.execute(sql`
      DELETE FROM phones p USING sessions s
       WHERE s.id = p.session_id
         AND (s.revoked_at IS NOT NULL OR s.expires_at <= ${now.toISOString()}::timestamptz)`);
    const old = await db.execute(sql`
      DELETE FROM phone_alerts
       WHERE created_at < ${new Date(now.getTime() - KEPT_MS).toISOString()}::timestamptz`);
    return { phones: signedOut.rowCount ?? 0, alerts: old.rowCount ?? 0 };
  });
}
