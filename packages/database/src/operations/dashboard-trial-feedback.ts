import {
  TRIAL_DASHBOARDS,
  TRIAL_EASE,
  TRIAL_EASIER,
  TRIAL_HARD,
  type DashboardTrialGroup,
  type OpsTrialFeedback,
  type TrialAnswerRequest,
  type TrialCard,
} from '@tipme/contracts';
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  dashboardTrialAnswers,
  dashboardTrialPeople,
  users,
} from '../schema.js';
import { dashboardTrialFor } from './dashboard-trial.js';
import { lagosDay } from './earnings.js';
import { maskEmail } from './email-address.js';
import { newId } from './ids.js';

/*
 * What people in the dashboard trial say about it (owner, 25 Dec 2026; contracts,
 * dashboard-trial-feedback.ts). Both groups are asked, and nobody else. `comment` is a person's own
 * words: it is never logged or audited, and goes with the account.
 */

const WEEK_MS = 7 * 86_400_000;

/**
 * The card this entry is due, or null. Never on their first day: they have to have used the dashboard
 * they were put on. The last question comes a week into the new group and takes the first card's
 * place, so nobody is asked twice in a row.
 */
export function trialCardDue(input: {
  group: DashboardTrialGroup;
  addedAt: Date;
  firstUsedAt: Date | null;
  putAway: readonly TrialCard[];
  now: Date;
}): TrialCard | null {
  const { firstUsedAt, now } = input;
  if (!firstUsedAt || lagosDay(now) <= lagosDay(firstUsedAt)) return null;
  const card: TrialCard =
    input.group === 'new' && now.getTime() - input.addedAt.getTime() >= WEEK_MS
      ? 'easier'
      : 'three';
  return input.putAway.includes(card) ? null : card;
}

/**
 * The card to show this person now, asked on each dashboard load. The first load after they joined
 * (or moved) is written down as their first day. Null for anyone not in the trial.
 */
export async function trialCardFor(
  db: Database,
  input: { userId: string; now?: Date },
): Promise<TrialCard | null> {
  const now = input.now ?? new Date();
  const mine = await dashboardTrialFor(db, input.userId);
  if (!mine.entryId || !mine.group) return null;
  const [entry] = await db
    .select({
      addedAt: dashboardTrialPeople.addedAt,
      firstUsedAt: dashboardTrialPeople.firstUsedAt,
    })
    .from(dashboardTrialPeople)
    .where(eq(dashboardTrialPeople.id, mine.entryId));
  if (!entry) return null;
  if (!entry.firstUsedAt) {
    await db
      .update(dashboardTrialPeople)
      .set({ firstUsedAt: now })
      .where(
        and(
          eq(dashboardTrialPeople.id, mine.entryId),
          isNull(dashboardTrialPeople.firstUsedAt),
        ),
      );
    return null;
  }
  const away = await db
    .select({ card: dashboardTrialAnswers.card })
    .from(dashboardTrialAnswers)
    .where(eq(dashboardTrialAnswers.userId, input.userId));
  return trialCardDue({
    group: mine.group,
    ...entry,
    putAway: away.map((row) => row.card),
    now,
  });
}

/** The live entry this person may answer `card` under: the last question is the new group's only. */
async function entryFor(db: Database, userId: string, card: TrialCard) {
  const mine = await dashboardTrialFor(db, userId);
  if (!mine.entryId || !mine.group) return null;
  if (card === 'easier' && mine.group !== 'new') return null;
  return { entryId: mine.entryId, group: mine.group };
}

/**
 * Keeps one answer per person per card. Sent again (a lost reply, then "Try again") it takes the place
 * of the first, and an answer takes the place of a "Not now". False for anyone the card isn't for.
 */
export async function saveTrialAnswer(
  db: Database,
  input: { userId: string; answer: TrialAnswerRequest; now?: Date },
): Promise<boolean> {
  const { userId, answer } = input;
  const entry = await entryFor(db, userId, answer.card);
  if (!entry) return false;
  const said = {
    entryId: entry.entryId,
    groupName: entry.group,
    // The page says what it drew. The old group can only have had the old one.
    dashboard: entry.group === 'old' ? ('old' as const) : answer.dashboard,
    ease: answer.card === 'three' ? answer.ease : null,
    hard: answer.card === 'three' ? answer.hard : [],
    easier: answer.card === 'easier' ? answer.easier : null,
    comment: answer.comment,
    answered: true,
    createdAt: input.now ?? new Date(),
  };
  await db
    .insert(dashboardTrialAnswers)
    .values({ id: newId(), userId, card: answer.card, ...said })
    .onConflictDoUpdate({
      target: [dashboardTrialAnswers.userId, dashboardTrialAnswers.card],
      set: said,
      // A page left open since before a move can't replace what they said in the other group.
      setWhere: or(
        eq(dashboardTrialAnswers.answered, false),
        eq(dashboardTrialAnswers.entryId, entry.entryId),
      ),
    });
  return true;
}

/** Puts a card away with no answer. One already answered or put away stays as it is. */
export async function skipTrialCard(
  db: Database,
  input: { userId: string; card: TrialCard; now?: Date },
): Promise<boolean> {
  const entry = await entryFor(db, input.userId, input.card);
  if (!entry) return false;
  await db
    .insert(dashboardTrialAnswers)
    .values({
      id: newId(),
      userId: input.userId,
      card: input.card,
      entryId: entry.entryId,
      groupName: entry.group,
      answered: false,
      createdAt: input.now ?? new Date(),
    })
    .onConflictDoNothing();
  return true;
}

const zeros = <T extends string>(keys: readonly T[]) =>
  Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;

/** For Ops: the counts for each dashboard, the last question's result, and the comments, masked. */
export async function trialFeedback(db: Database): Promise<OpsTrialFeedback> {
  const [answers, listed] = await Promise.all([
    db
      .select({
        id: dashboardTrialAnswers.id,
        userId: dashboardTrialAnswers.userId,
        card: dashboardTrialAnswers.card,
        group: dashboardTrialAnswers.groupName,
        dashboard: dashboardTrialAnswers.dashboard,
        ease: dashboardTrialAnswers.ease,
        hard: dashboardTrialAnswers.hard,
        easier: dashboardTrialAnswers.easier,
        comment: dashboardTrialAnswers.comment,
        createdAt: dashboardTrialAnswers.createdAt,
        email: dashboardTrialPeople.email,
      })
      .from(dashboardTrialAnswers)
      .innerJoin(
        dashboardTrialPeople,
        eq(dashboardTrialPeople.id, dashboardTrialAnswers.entryId),
      )
      .where(eq(dashboardTrialAnswers.answered, true))
      .orderBy(desc(dashboardTrialAnswers.createdAt)),
    db
      .select({ userId: users.id })
      .from(dashboardTrialPeople)
      .leftJoin(
        users,
        and(
          eq(sql`lower(${users.email})`, dashboardTrialPeople.email),
          isNotNull(users.emailVerifiedAt),
        ),
      )
      .where(isNull(dashboardTrialPeople.removedAt)),
  ]);
  const last = answers.filter((row) => row.easier !== null);
  const live = new Set(listed.map((row) => row.userId));
  const people =
    listed.length + last.filter((row) => !live.has(row.userId)).length;
  const easier = zeros(TRIAL_EASIER);
  for (const row of last) if (row.easier) easier[row.easier] += 1;
  return {
    dashboards: TRIAL_DASHBOARDS.map((dashboard) => {
      const ease = zeros(TRIAL_EASE);
      const hard = zeros(TRIAL_HARD);
      for (const row of answers) {
        if (row.dashboard !== dashboard || !row.ease) continue;
        ease[row.ease] += 1;
        for (const thing of row.hard) hard[thing] += 1;
      }
      return { dashboard, ease, hard };
    }),
    easier: { ...easier, notAnswered: people - last.length, people },
    comments: answers.flatMap((row) =>
      row.comment && row.dashboard
        ? [
            {
              id: row.id,
              email: maskEmail(row.email),
              group: row.group,
              dashboard: row.dashboard,
              card: row.card,
              comment: row.comment,
              answeredAt: row.createdAt.toISOString(),
            },
          ]
        : [],
    ),
  };
}

/** With the account: every answer, and every entry on the trial list naming its address. */
export async function eraseTrialPerson(
  tx: Tx,
  input: { userId: string; email: string | null },
): Promise<void> {
  const said = await tx
    .select({ entryId: dashboardTrialAnswers.entryId })
    .from(dashboardTrialAnswers)
    .where(eq(dashboardTrialAnswers.userId, input.userId));
  const listed = input.email
    ? await tx
        .select({ entryId: dashboardTrialPeople.id })
        .from(dashboardTrialPeople)
        .where(eq(dashboardTrialPeople.email, input.email.toLowerCase()))
    : [];
  const entries = [...said, ...listed].map((row) => row.entryId);
  if (!entries.length) return;
  // By entry, not by person: an address that changed hands has a former owner's answers on it, and
  // those can't be what keeps this account from closing.
  await tx
    .delete(dashboardTrialAnswers)
    .where(inArray(dashboardTrialAnswers.entryId, entries));
  await tx
    .delete(dashboardTrialPeople)
    .where(inArray(dashboardTrialPeople.id, entries));
}
