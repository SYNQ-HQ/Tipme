import {
  TRIAL_DASHBOARDS,
  TRIAL_EASE,
  TRIAL_EASIER,
  TRIAL_HARD,
  type DashboardTrialGroup,
  type OpsTrialAsked,
  type OpsTrialFeedback,
  type TrialAbout,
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
  ne,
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
 * The card this entry is due, or null: one at a time, and never on their first day, as they have to have
 * used the dashboard they were put on. The three questions first, until they are answered or put away;
 * only then the last one, a week after the new group first used the new dashboard.
 */
export function trialCardDue(input: {
  group: DashboardTrialGroup;
  /** Their first load of this entry's dashboard. */
  firstUsedAt: Date | null;
  putAway: readonly TrialCard[];
  now: Date;
}): TrialCard | null {
  const { firstUsedAt, putAway, now } = input;
  if (!firstUsedAt || lagosDay(now) <= lagosDay(firstUsedAt)) return null;
  if (!putAway.includes('three')) return 'three';
  return input.group === 'new' &&
    now.getTime() - firstUsedAt.getTime() >= WEEK_MS &&
    !putAway.includes('easier')
    ? 'easier'
    : null;
}

/**
 * The card to show this person now, asked on each dashboard load. The first load after they joined (or
 * moved) is written down as their first day, and whose entry it is. Null for anyone not in the trial.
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
      userId: dashboardTrialPeople.userId,
      firstUsedAt: dashboardTrialPeople.firstUsedAt,
    })
    .from(dashboardTrialPeople)
    .where(eq(dashboardTrialPeople.id, mine.entryId));
  if (!entry) return null;
  if (entry.userId !== input.userId)
    await db
      .update(dashboardTrialPeople)
      .set({ userId: input.userId })
      .where(eq(dashboardTrialPeople.id, mine.entryId));
  if (!entry.firstUsedAt) {
    // Someone in the new group on the old dashboard hasn't used the new one yet.
    if (mine.group === 'old' || mine.useNew)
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
  return trialCardDue({
    group: mine.group,
    firstUsedAt: entry.firstUsedAt,
    putAway: await putAwayBy(db, input.userId),
    now,
  });
}

/** The cards this person is done with, wherever they saw them. */
async function putAwayBy(db: Database, userId: string): Promise<TrialCard[]> {
  const away = await db
    .select({ card: dashboardTrialAnswers.card })
    .from(dashboardTrialAnswers)
    .where(
      and(
        eq(dashboardTrialAnswers.userId, userId),
        ne(dashboardTrialAnswers.state, 'asked'),
      ),
    );
  return away.map((row) => row.card);
}

/**
 * Whether the phone app asks the three questions now: from the day after it was first opened by someone in
 * the trial, until they are answered or put away anywhere. It never starts a dashboard's own first day.
 */
export async function trialAppAsks(
  db: Database,
  input: { userId: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const mine = await dashboardTrialFor(db, input.userId);
  if (!mine.entryId || !mine.group) return false;
  const [entry] = await db
    .select({ firstAppAt: dashboardTrialPeople.firstAppAt })
    .from(dashboardTrialPeople)
    .where(eq(dashboardTrialPeople.id, mine.entryId));
  if (!entry) return false;
  if (!entry.firstAppAt) {
    await db
      .update(dashboardTrialPeople)
      .set({ firstAppAt: now, userId: input.userId })
      .where(
        and(
          eq(dashboardTrialPeople.id, mine.entryId),
          isNull(dashboardTrialPeople.firstAppAt),
        ),
      );
    return false;
  }
  return (
    trialCardDue({
      group: mine.group,
      firstUsedAt: entry.firstAppAt,
      putAway: await putAwayBy(db, input.userId),
      now,
    }) === 'three'
  );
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
    // The page says what it drew, and the app that it is the app. The old group's website is the old one.
    dashboard:
      entry.group === 'old' && answer.dashboard !== 'app'
        ? ('old' as const)
        : answer.dashboard,
    ease: answer.card === 'three' ? answer.ease : null,
    hard: answer.card === 'three' ? answer.hard : [],
    easier: answer.card === 'easier' ? answer.easier : null,
    comment: answer.comment,
    state: 'answered' as const,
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
        ne(dashboardTrialAnswers.state, 'answered'),
        eq(dashboardTrialAnswers.entryId, entry.entryId),
      ),
    });
  return true;
}

/** Writes that a card was asked or put away. One further on already (put away, answered) stays as it is. */
async function markCard(
  db: Database,
  input: { userId: string; card: TrialCard; now?: Date },
  state: 'asked' | 'put_away',
): Promise<boolean> {
  const entry = await entryFor(db, input.userId, input.card);
  if (!entry) return false;
  const mark = {
    entryId: entry.entryId,
    groupName: entry.group,
    state,
    createdAt: input.now ?? new Date(),
  };
  await db
    .insert(dashboardTrialAnswers)
    .values({ id: newId(), userId: input.userId, card: input.card, ...mark })
    .onConflictDoUpdate({
      target: [dashboardTrialAnswers.userId, dashboardTrialAnswers.card],
      set: mark,
      setWhere: eq(dashboardTrialAnswers.state, 'asked'),
    });
  return true;
}

/** The card is on their Home. False for anyone it isn't for. */
export const markTrialCardShown = (
  db: Database,
  input: { userId: string; card: TrialCard; now?: Date },
): Promise<boolean> => markCard(db, input, 'asked');

/** "Not now": the card goes away for good, unanswered. False for anyone it isn't for. */
export const skipTrialCard = (
  db: Database,
  input: { userId: string; card: TrialCard; now?: Date },
): Promise<boolean> => markCard(db, input, 'put_away');

const zeros = <T extends string>(keys: readonly T[]) =>
  Object.fromEntries(keys.map((key) => [key, 0])) as Record<T, number>;

/** Who one card has reached: `people` are [person, their group], once each. */
function asked(
  people: ReadonlyMap<string, DashboardTrialGroup>,
  rows: readonly { userId: string; state: string }[],
): OpsTrialAsked {
  const state = new Map(rows.map((row) => [row.userId, row.state]));
  const seen = [...people.keys()].map((id) => state.get(id));
  const answered = seen.filter((one) => one === 'answered').length;
  const notAsked = seen.filter((one) => one === undefined).length;
  return {
    answered,
    notAnswered: seen.length - answered - notAsked,
    notAsked,
    people: seen.length,
  };
}

/** For Ops: the counts for each dashboard, who was asked and answered, and the comments, masked. */
export async function trialFeedback(db: Database): Promise<OpsTrialFeedback> {
  const [rows, listed] = await Promise.all([
    db
      .select({
        id: dashboardTrialAnswers.id,
        userId: dashboardTrialAnswers.userId,
        card: dashboardTrialAnswers.card,
        state: dashboardTrialAnswers.state,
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
      .orderBy(desc(dashboardTrialAnswers.createdAt)),
    db
      .select({
        id: dashboardTrialPeople.id,
        group: dashboardTrialPeople.groupName,
        // Who it is, or was: an address that has changed since still names the same person.
        userId: sql<
          string | null
        >`coalesce(${users.id}, ${dashboardTrialPeople.userId})`,
      })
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
  /** Everyone listed, and anyone else the card reached, each in the group they were asked in. */
  const reach = (card: TrialCard) => {
    const mine = rows.filter((row) => row.card === card);
    const people = new Map(
      listed.map((one) => [one.userId ?? one.id, one.group]),
    );
    for (const row of mine) people.set(row.userId, row.group);
    return { mine, people };
  };
  const three = reach('three');
  const last = reach('easier');
  const easier = zeros(TRIAL_EASIER);
  for (const row of last.mine) if (row.easier) easier[row.easier] += 1;
  const about = (what: TrialAbout) => {
    const ease = zeros(TRIAL_EASE);
    const hard = zeros(TRIAL_HARD);
    for (const row of three.mine) {
      if (row.dashboard !== what || !row.ease) continue;
      ease[row.ease] += 1;
      for (const thing of row.hard) hard[thing] += 1;
    }
    return { ease, hard };
  };
  return {
    dashboards: TRIAL_DASHBOARDS.map((dashboard) => {
      const group = new Map(
        [...three.people].filter(([, name]) => name === dashboard),
      );
      return {
        dashboard,
        ...about(dashboard),
        group: asked(group, three.mine),
      };
    }),
    app: about('app'),
    easier: { ...easier, ...asked(last.people, last.mine) },
    comments: rows.flatMap((row) =>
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

/** With the account: every answer, and every entry on the trial list that is theirs or names their address. */
export async function eraseTrialPerson(
  tx: Tx,
  input: { userId: string; email: string | null },
): Promise<void> {
  const said = await tx
    .select({ entryId: dashboardTrialAnswers.entryId })
    .from(dashboardTrialAnswers)
    .where(eq(dashboardTrialAnswers.userId, input.userId));
  const listed = await tx
    .select({ entryId: dashboardTrialPeople.id })
    .from(dashboardTrialPeople)
    .where(
      or(
        eq(dashboardTrialPeople.userId, input.userId),
        input.email
          ? eq(dashboardTrialPeople.email, input.email.toLowerCase())
          : undefined,
      ),
    );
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
