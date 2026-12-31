import type {
  HomeSuggestion,
  MySuggestions,
  ProWorth,
  StudioStyleId,
  SuggestionNotNowRequest,
} from '@tipme/contracts';
import {
  lastMonthOf,
  proSuggestion,
  SUGGESTION_DAYS,
  SUGGESTION_KINDS,
  SUGGESTION_REST_MS,
  type Suggestion,
  type SuggestionKind,
} from '@tipme/domain';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { profiles, suggestionMarks } from '../schema.js';
import { campaignLimitFor } from './campaigns.js';
import { lagosDay } from './earnings.js';
import { guarded, OperationError } from './errors.js';
import { proSavingsBetween } from './pro-savings.js';

/*
 * The facts behind a suggestion (approved 31 Dec 2026, board batch 42), and what is remembered of one:
 * a "Not now", and the days a Pro style was tried. Which card shows is the domain's to say.
 */

const ZONE = 'Africa/Lagos';
const DAY_MS = 86_400_000;
const REFUSED = 'refused:';
const STYLE = 'style:';

/** Today and the 29 days before it, in Lagos. */
const thirtyDaysTo = (today: string) => ({
  from: new Date(
    Date.parse(`${today}T00:00:00Z`) - (SUGGESTION_DAYS - 1) * DAY_MS,
  )
    .toISOString()
    .slice(0, 10),
  to: today,
});

const wire = (card: Suggestion): HomeSuggestion =>
  card.kind === 'saving'
    ? {
        kind: card.kind,
        savedMinor: String(card.savedMinor),
        tipsMinor: String(card.tipsMinor),
      }
    : card.kind === 'style'
      ? { ...card, style: card.style as StudioStyleId }
      : card;

/** Last month on Free: what Pro would have left them after its price, and what they were tipped. */
async function lastMonth(
  db: Database,
  input: { profileId: string; priceMinor: bigint; now: Date },
): Promise<{ savedMinor: bigint; tipsMinor: bigint } | null> {
  const window = lastMonthOf(lagosDay(input.now));
  if (!window) return null;
  const total = await proSavingsBetween(db, {
    profileId: input.profileId,
    basis: 'free',
    now: input.now,
    window,
  });
  return {
    savedMinor: total.savedMinor - input.priceMinor,
    tipsMinor: total.grossMinor,
  };
}

/** Whether Pro is worth it, for the Pro page of someone on Free. */
export async function proWorth(
  db: Database,
  input: { profileId: string; priceMinor: bigint; now: Date },
): Promise<ProWorth> {
  const [month, recent] = await Promise.all([
    lastMonth(db, input),
    proSavingsBetween(db, {
      profileId: input.profileId,
      basis: 'free',
      now: input.now,
      window: thirtyDaysTo(lagosDay(input.now)),
    }),
  ]);
  return {
    tips30Minor: String(recent.grossMinor),
    lastMonth:
      month && month.savedMinor > 0n
        ? {
            savedMinor: String(month.savedMinor),
            tipsMinor: String(month.tipsMinor),
          }
        : null,
  };
}

export function mySuggestions(
  db: Database,
  input: {
    userId: string;
    /** Null for a business owner with no page of their own. */
    profileId: string | null;
    priceMinor: bigint | null;
    /** Pro can be bought where this is asked. */
    canGetPro: boolean;
    now: Date;
  },
): Promise<Pick<MySuggestions, 'home' | 'team'>> {
  const { profileId, priceMinor, now } = input;
  return guarded(async () => {
    const marks = await db
      .select()
      .from(suggestionMarks)
      .where(eq(suggestionMarks.userId, input.userId));
    const refused = marks
      .filter((row) => row.mark.startsWith(REFUSED) && row.restsUntil)
      .map((row) => ({
        kind: row.mark.slice(REFUSED.length),
        until: row.restsUntil!,
      }))
      .sort((a, b) => a.until.getTime() - b.until.getTime());
    const team = !refused.some((row) => row.kind === 'team' && row.until > now);
    const ofHome = refused.filter((row) =>
      SUGGESTION_KINDS.includes(row.kind as SuggestionKind),
    );
    const restsUntil = ofHome.at(-1)?.until ?? null;
    if (!profileId || (restsUntil && restsUntil > now))
      return { home: null, team };

    const [page] = await db
      .select({ plan: profiles.plan })
      .from(profiles)
      .where(eq(profiles.id, profileId));
    if (!page) throw new OperationError('PROFILE_NOT_FOUND');
    if (page.plan === 'pro') return { home: null, team };
    const { from } = thirtyDaysTo(lagosDay(now));
    // The same tips the Campaigns page counts, so the two never disagree.
    const [counted, codes, month] = await Promise.all([
      db.execute<{ ever: number; days: number; recent: number }>(sql`
        SELECT count(*)::int AS ever,
               count(DISTINCT (completed_at AT TIME ZONE ${ZONE})::date)
                 FILTER (WHERE completed_at >= (${from}::date::timestamp AT TIME ZONE ${ZONE}))::int AS days,
               count(*)
                 FILTER (WHERE completed_at >= (${from}::date::timestamp AT TIME ZONE ${ZONE}))::int AS recent
          FROM tips
         WHERE profile_id = ${profileId} AND status = 'SUCCEEDED'
           AND completed_at IS NOT NULL`),
      db.execute<{ name: string; running: boolean; tips: number }>(sql`
        SELECT c.name, c.stopped_at IS NULL AS running,
               (SELECT count(*) FROM tip_campaigns tc JOIN tips t ON t.id = tc.tip_id
                 WHERE tc.campaign_id = c.id AND t.status = 'SUCCEEDED'
                   AND t.completed_at >= (${from}::date::timestamp AT TIME ZONE ${ZONE}))::int AS tips
          FROM campaigns c WHERE c.profile_id = ${profileId}
         ORDER BY c.created_at, c.id`),
      priceMinor === null || !input.canGetPro
        ? null
        : lastMonth(db, { profileId, priceMinor, now }),
    ]);
    const tips = counted.rows[0]!;
    const card = proSuggestion(
      {
        onPro: false,
        canGetPro: input.canGetPro && priceMinor !== null,
        tipsEver: tips.ever,
        daysTipped: tips.days,
        tips30: tips.recent,
        codes: codes.rows.filter((row) => row.running),
        hadCode: codes.rows.length > 0,
        codeLimit: campaignLimitFor(page.plan),
        styles: marks
          .filter((row) => row.mark.startsWith(STYLE) && row.lastOn >= from)
          .map((row) => ({
            style: row.mark.slice(STYLE.length),
            times: row.times,
          })),
        lastMonth: month,
        refused: ofHome.map((row) => row.kind as SuggestionKind),
        restsUntil,
      },
      now,
    );
    return { home: card && wire(card), team };
  });
}

/** "Not now": nothing more on Home (or the team page) for 30 days. */
export function notNow(
  db: Database,
  input: { userId: string; kind: SuggestionNotNowRequest['kind']; now: Date },
): Promise<void> {
  const restsUntil = new Date(input.now.getTime() + SUGGESTION_REST_MS);
  return guarded(async () => {
    await db
      .insert(suggestionMarks)
      .values({
        userId: input.userId,
        mark: `${REFUSED}${input.kind}`,
        lastOn: lagosDay(input.now),
        restsUntil,
      })
      .onConflictDoUpdate({
        target: [suggestionMarks.userId, suggestionMarks.mark],
        set: {
          times: sql`${suggestionMarks.times} + 1`,
          lastOn: sql`excluded.last_on`,
          restsUntil: sql`excluded.rests_until`,
        },
      });
  });
}

/** A Pro style looked at on their own page: once a Lagos day, and again from one after 30 days away. */
export function recordStyleTry(
  db: Database,
  input: { userId: string; style: StudioStyleId; now: Date },
): Promise<void> {
  const today = lagosDay(input.now);
  const { from } = thirtyDaysTo(today);
  return guarded(async () => {
    await db
      .insert(suggestionMarks)
      .values({
        userId: input.userId,
        mark: `${STYLE}${input.style}`,
        lastOn: today,
      })
      .onConflictDoUpdate({
        target: [suggestionMarks.userId, suggestionMarks.mark],
        set: {
          times: sql`CASE WHEN ${suggestionMarks.lastOn} < ${from}::date THEN 1 ELSE ${suggestionMarks.times} + 1 END`,
          lastOn: sql`excluded.last_on`,
        },
        // Already counted today.
        setWhere: sql`${suggestionMarks.lastOn} < excluded.last_on`,
      });
  });
}
