import {
  BUSINESS_NOTE_TAGS,
  MIN_GROUP,
  busiestWords,
  shownCount,
  type BusinessNoteTag,
  type BusinessReport,
  type BusinessReportAnswer,
  type BusinessReportQuery,
  type ReportAmount,
  type ReportBusiest,
  type ReportDays,
  type ReportPeriod,
  type ReportPerson,
  type ReportPlace,
  type ShownOrHidden,
} from '@tipme/contracts';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { managerOf } from './business-access.js';
import { accountantOf } from './business-accountant-mail.js';
import { OperationError, guarded } from './errors.js';
import { lagosDateOf, lagosWeekOf, lagosWeekRange } from '@tipme/domain';
import {
  notesToQuote,
  weekFigure,
  weekRows,
  withheldCounts,
  type PaidRow,
  type WeekFigure,
} from './business-insights.js';
import { mailPreferences } from '../schema.js';
import { mailOwner } from './account-mail.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { pageByPage, type OnPageFailure } from './page-by-page.js';
import { previousLagosMonth } from './recaps.js';

// Business Pro's reports (owner, 1 Jan 2027, board batch 49; ADR-0027). How the naira stays private:
// - it is only ever a sum of the amounts the week page gives (`weekFigure`'s days, and its places), so
//   with every week and every report in hand nobody learns more than the week page already says;
// - and only when at least 3 people were tipped, at the place or across the places it covers;
// - tips those days leave out stay out of it, and it says how many (`missing`);
// - no person has an amount here, whether or not they share theirs on the week page.
// Counts go through `shownCount` and `withheldCounts`, as they do there.

const HOUR_MS = 3_600_000;
/** A payment made just before midnight can be confirmed after it: a month is finished at 03:00. */
const SETTLE_MS = 3 * HOUR_MS;

export const lastFinishedMonth = (now: Date): string =>
  previousLagosMonth(new Date(now.getTime() - SETTLE_MS));

/** YYYY-MM, `by` months on. */
export const monthAfter = (month: string, by: number): string =>
  new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1),
  )
    .toISOString()
    .slice(0, 7);

/** Midnight in Lagos on the 1st. */
const startOf = (month: string): Date =>
  new Date(Date.parse(`${month}-01T00:00:00Z`) - HOUR_MS);

export interface ReportMonths {
  from: string;
  to: string;
}
export type ReportSpan = ReportMonths & { before: ReportMonths | null };

/** The months a report covers, ending with `month`, and those it is compared with. */
export function reportSpan(period: ReportPeriod, month: string): ReportSpan {
  if (period === 'year')
    return { from: `${month.slice(0, 4)}-01`, to: month, before: null };
  const length = period === 'month' ? 1 : 3;
  return {
    from: monthAfter(month, 1 - length),
    to: month,
    before: {
      from: monthAfter(month, 1 - 2 * length),
      to: monthAfter(month, -length),
    },
  };
}

/** The moments to read for a span and what it is compared with: whole weeks, as they are added up. */
export function reportReads(span: ReportSpan): { from: Date; to: Date } {
  const week = (at: Date) => lagosWeekRange(lagosWeekOf(at))!;
  return {
    from: week(startOf((span.before ?? span).from)).from,
    to: week(new Date(startOf(monthAfter(span.to, 1)).getTime() - 1)).to,
  };
}

export interface ReportRead {
  id: string;
  name: string;
  rows: PaidRow[];
}

const within = (rows: PaidRow[], range: { from: Date; to: Date }) =>
  rows.filter((row) => row.at >= range.from && row.at < range.to);

interface Counted {
  tips: number;
  net: bigint;
}

/** The naira of some months: the week page's days that fall wholly inside them. */
function monthsMoney(
  places: ReportRead[],
  range: { from: Date; to: Date },
  now: Date,
): { all: Counted; places: Map<string, Counted>; days: ReportDays[] } {
  const money = {
    all: { tips: 0, net: 0n },
    places: new Map<string, Counted>(
      places.map(({ id }) => [id, { tips: 0, net: 0n }]),
    ),
    days: [] as ReportDays[],
  };
  const add = (to: Counted, rows: PaidRow[]) => {
    to.tips += rows.length;
    to.net += rows.reduce((sum, row) => sum + BigInt(row.net), 0n);
  };
  for (
    let week = lagosWeekRange(lagosWeekOf(range.from))!;
    week.from < range.to;
    week = lagosWeekRange(lagosWeekOf(week.to))!
  ) {
    const reads = places.map(({ id, rows }) => ({
      id,
      rows: within(rows, week),
    }));
    const figure: WeekFigure = weekFigure(reads, week, now);
    for (const step of figure.steps) {
      const added = reads.map(({ id, rows }) => ({
        id,
        rows: within(rows, step),
      }));
      const rows = added.flatMap((place) => place.rows);
      // Days that end in another month as well were only ever said together: they stay out.
      if (
        rows.length === 0 ||
        rows.some((row) => row.at < range.from || row.at >= range.to)
      )
        continue;
      add(money.all, rows);
      for (const place of added)
        if ('totalMinor' in figure.amounts.get(place.id)!)
          add(money.places.get(place.id)!, place.rows);
      const day = (at: Date) => lagosDateOf(at);
      money.days.push({
        from: day(step.from < range.from ? range.from : step.from),
        to: day(new Date(Math.min(step.to.getTime(), range.to.getTime()) - 1)),
        tips: rows.length,
        totalMinor: rows
          .reduce((sum, row) => sum + BigInt(row.net), 0n)
          .toString(),
      });
    }
  }
  return money;
}

/** What may be said of an amount: hidden under 3 people, and how many tips it leaves out. */
function amountOf(counted: Counted, rows: PaidRow[]): ReportAmount {
  const people = new Set(rows.map((row) => row.profile_id)).size;
  if (counted.tips === 0 || people < MIN_GROUP) return { hidden: true };
  const out = rows.length - counted.tips;
  return {
    totalMinor: counted.net.toString(),
    missing:
      out === 0
        ? null
        : out < MIN_GROUP
          ? 'few'
          : { counted: counted.tips, all: rows.length },
  };
}

/** The busiest three hours, Monday first; the earliest wins a tie. */
function busiestOf(rows: PaidRow[]): ReportBusiest | null {
  const at = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.dow}:${row.hour}`;
    at.set(key, (at.get(key) ?? 0) + 1);
  }
  let busiest: ReportBusiest | null = null;
  let most = MIN_GROUP - 1;
  for (const day of [1, 2, 3, 4, 5, 6, 0] as const)
    for (let hour = 0; hour <= 21; hour += 1) {
      const count = [0, 1, 2].reduce(
        (sum, by) => sum + (at.get(`${day}:${hour + by}`) ?? 0),
        0,
      );
      if (count > most) {
        most = count;
        busiest = { day, fromHour: hour, toHour: hour + 3 };
      }
    }
  return busiest;
}

/** Morning to 12:00, lunch to 15:00, afternoon to 18:00, then night, which goes on until 05:00. */
function gridOf(rows: PaidRow[]): number[][] | null {
  const grid = Array.from({ length: 7 }, () => [0, 0, 0, 0]);
  for (const { dow, hour } of rows) {
    // After midnight is still the night before.
    const day = (dow + 6 - (hour < 5 ? 1 : 0) + 7) % 7;
    const part =
      hour < 5 ? 3 : hour < 12 ? 0 : hour < 15 ? 1 : hour < 18 ? 2 : 3;
    grid[day]![part]! += 1;
  }
  const most = Math.max(...grid.flat());
  if (most < MIN_GROUP) return null;
  return grid.map((parts) =>
    parts.map((n) => (n < MIN_GROUP ? 0 : Math.ceil((4 * n) / most))),
  );
}

/** The words customers picked at least three times, most first. */
function praiseOf(rows: PaidRow[]): { tag: BusinessNoteTag; n: number }[] {
  return BUSINESS_NOTE_TAGS.map(({ id }) => ({
    tag: id,
    n: rows.filter(
      (row) => row.active && row.has_note && row.tags?.includes(id),
    ).length,
  }))
    .filter(({ n }) => n >= MIN_GROUP)
    .sort((a, b) => b.n - a.n);
}

/** Each person's count of tips at a place, by membership; null when only the total can show. */
function countsOf(
  rows: PaidRow[],
): Map<string, { shownName: string; tips: ShownOrHidden }> | null {
  const people = new Map<
    string,
    { id: string; name: string; tips: number; notes: number }
  >();
  let left = 0;
  for (const row of rows) {
    if (!row.active) {
      left += 1;
      continue;
    }
    const person = people.get(row.member_id) ?? {
      id: row.member_id,
      name: row.shown_name,
      tips: 0,
      notes: 0,
    };
    person.tips += 1;
    if (row.has_note) person.notes += 1;
    people.set(row.member_id, person);
  }
  const withheld = withheldCounts([...people.values()], rows.length, left);
  if (!withheld) return null;
  return new Map(
    [...people.values()].map(({ id, name, tips }) => [
      id,
      {
        shownName: name,
        tips: withheld.has(id) ? { hidden: true as const } : shownCount(tips),
      },
    ]),
  );
}

const rankOf = (shown: ShownOrHidden) =>
  'n' in shown ? shown.n : MIN_GROUP - 1;

function peopleOf(
  rows: PaidRow[],
  beforeRows: PaidRow[] | null,
): { people: ReportPerson[]; peopleHidden: boolean } {
  const now = countsOf(rows);
  if (!now) return { people: [], peopleHidden: true };
  const before = beforeRows && countsOf(beforeRows);
  return {
    peopleHidden: false,
    people: [...now]
      .map(([memberId, { shownName, tips }]) => ({
        memberId,
        shownName,
        tips,
        before: !beforeRows
          ? null
          : !before
            ? { hidden: true as const }
            : (before.get(memberId)?.tips ?? { n: 0 }),
      }))
      // Everyone whose count can't be seen sorts by name together: the order never ranks them.
      .sort(
        (a, b) =>
          rankOf(b.tips) - rankOf(a.tips) ||
          a.shownName.localeCompare(b.shownName) ||
          a.memberId.localeCompare(b.memberId),
      ),
  };
}

const whole = (amount: ReportAmount): string | null =>
  'totalMinor' in amount && amount.missing === null ? amount.totalMinor : null;

/** The report itself, from the tips alone. `places` are the ones its reader may see. */
export function buildBusinessReport(input: {
  period: ReportPeriod;
  span: ReportSpan;
  places: ReportRead[];
  now: Date;
}): Omit<BusinessReport, 'shared' | 'older' | 'newer'> {
  const { period, span, places, now } = input;
  const rangeOf = (months: ReportMonths) => ({
    from: startOf(months.from),
    to: startOf(monthAfter(months.to, 1)),
  });
  const range = rangeOf(span);
  const own = (rows: PaidRow[]) => within(rows, range);
  const all = own(places.flatMap((place) => place.rows));
  const money = monthsMoney(places, range, now);
  const amount = amountOf(money.all, all);

  const earlier = span.before && rangeOf(span.before);
  const allBefore = earlier
    ? within(
        places.flatMap((place) => place.rows),
        earlier,
      )
    : [];
  const before = earlier && allBefore.length > 0 ? earlier : null;
  const amountBefore =
    before && whole(amount) !== null
      ? whole(amountOf(monthsMoney(places, before, now).all, allBefore))
      : null;

  const shownPlaces: ReportPlace[] = [];
  for (const { id, name, rows } of places) {
    const here = own(rows);
    const then = before && within(rows, before);
    if (here.length === 0 && !then?.length) continue;
    shownPlaces.push({
      locationId: id,
      name,
      tips: shownCount(here.length),
      before: then && shownCount(then.length),
      amount:
        'totalMinor' in amount
          ? amountOf(money.places.get(id)!, here)
          : { hidden: true },
      byDay: [1, 2, 3, 4, 5, 6, 0].map((dow) =>
        shownCount(here.filter((row) => row.dow === dow).length),
      ),
      busiest: busiestOf(here),
      praised: praiseOf(here),
      ...peopleOf(here, then),
    });
  }
  return {
    period,
    from: span.from,
    to: span.to,
    soFar: period === 'year' && !span.to.endsWith('-12'),
    before: before && span.before,
    tips: shownCount(all.length),
    tipsBefore: before && shownCount(allBefore.length),
    amount,
    amountBefore,
    places: shownPlaces,
    busiest: busiestOf(all),
    grid: gridOf(all),
    praised: praiseOf(all),
    days: 'totalMinor' in amount ? money.days : [],
  };
}

/** Months to go back and forward to. A year is asked for by its last month with a report. */
export function reportSteps(
  period: ReportPeriod,
  span: ReportMonths,
  first: string,
  last: string,
): { older: string | null; newer: string | null } {
  const older = monthAfter(span.from, -1);
  const by = period === 'month' ? 1 : period === 'quarter' ? 3 : 12;
  const next = monthAfter(
    period === 'year' ? `${span.to.slice(0, 4)}-12` : span.to,
    by,
  );
  return {
    older: older >= first ? older : null,
    newer: span.to >= last ? null : next < last ? next : last,
  };
}

/**
 * A business's report, or when its first one comes. Every place, or only `locationId`'s. Nobody is
 * asked who they are here: `businessReport` does that, and the email's caller knows.
 */
export async function reportFor(
  db: Database,
  scope: { businessId: string; locationId: string | null },
  query: BusinessReportQuery,
  now: Date,
): Promise<
  | { report: BusinessReport }
  | { report: null; first: { on: string; month: string } }
> {
  const places = (
    await db.execute<{ id: string; name: string }>(sql`
      SELECT id, name FROM business_locations
       WHERE business_id = ${scope.businessId}
         ${scope.locationId ? sql`AND id = ${scope.locationId}` : sql``}
       ORDER BY created_at, id`)
  ).rows;
  const inPlaces = sql`
    FROM tips t JOIN business_locations l ON l.id = t.business_location_id
    JOIN profiles p ON p.id = t.profile_id
   WHERE l.business_id = ${scope.businessId}
     ${scope.locationId ? sql`AND l.id = ${scope.locationId}` : sql``}
     AND t.status = 'SUCCEEDED' AND p.rehearsal_run_id IS NULL`;
  const oldest = (
    await db.execute<{ at: Date | string | null }>(
      sql`SELECT min(t.completed_at) AS at ${inPlaces}`,
    )
  ).rows[0]?.at;
  const last = lastFinishedMonth(now);
  const first = oldest ? lagosDateOf(new Date(oldest)).slice(0, 7) : null;
  if (!first || first > last) {
    const month = monthAfter(last, 1);
    return {
      report: null,
      first: { on: `${monthAfter(month, 1)}-01`, month },
    };
  }
  const asked = query.month && query.month < last ? query.month : last;
  const to =
    query.period === 'year' && asked.slice(0, 4) < last.slice(0, 4)
      ? `${asked.slice(0, 4)}-12`
      : query.period === 'year'
        ? last
        : asked;
  const span = reportSpan(query.period, to < first ? first : to);
  const reads = reportReads(span);
  const rows: ReportRead[] = [];
  for (const { id, name } of places)
    rows.push({ id, name, rows: await weekRows(db, id, reads) });
  const shared = await db.execute(sql`
    SELECT 1 ${inPlaces}
       AND t.completed_at >= ${startOf((span.before ?? span).from)}
       AND t.completed_at < ${startOf(monthAfter(span.to, 1))}
       AND EXISTS (SELECT 1 FROM tip_business_shares s WHERE s.tip_id = t.id)
     LIMIT 1`);
  return {
    report: {
      ...buildBusinessReport({ period: query.period, span, places: rows, now }),
      shared: shared.rows.length > 0,
      ...reportSteps(query.period, span, first, last),
    },
  };
}

/** The report for someone signed in: an owner sees every place, a manager of one only theirs. */
export function businessReport(
  db: Database,
  userId: string,
  businessId: string,
  query: BusinessReportQuery,
  now: Date = new Date(),
): Promise<BusinessReportAnswer> {
  return guarded(async () => {
    const manager = await managerOf(db, userId, businessId);
    if (manager.role !== 'owner' && !manager.locationId)
      throw new OperationError('NOT_A_MANAGER');
    const found = await db.execute<{ plan: string; wants: boolean | null }>(sql`
      SELECT b.plan, (SELECT p.business_reports FROM mail_preferences p
                       WHERE p.user_id = ${userId}) AS wants
        FROM businesses b WHERE b.id = ${businessId}`);
    if (found.rows[0]?.plan !== 'pro')
      throw new OperationError('BUSINESS_PRO_REQUIRED');
    return {
      emailMe: manager.role === 'owner' ? (found.rows[0].wants ?? true) : null,
      accountant:
        manager.role === 'owner' ? await accountantOf(db, businessId) : null,
      ...(await reportFor(
        db,
        { businessId, locationId: manager.locationId },
        query,
        now,
      )),
    };
  });
}

export type ReportQuotes = Map<
  string,
  { shownName: string; date: string; body: string }[]
>;

/** What the file prints beside the figures: the business's name, and a few notes for each place. */
export function reportExtras(
  db: Database,
  businessId: string,
  report: BusinessReport,
): Promise<{ businessName: string; quotes: ReportQuotes }> {
  return guarded(async () => {
    const named = await db.execute<{ name: string }>(
      sql`SELECT name FROM businesses WHERE id = ${businessId}`,
    );
    const quotes: ReportQuotes = new Map();
    for (const { locationId } of report.places)
      quotes.set(
        locationId,
        await notesToQuote(db, locationId, {
          from: startOf(report.from),
          to: startOf(monthAfter(report.to, 1)),
        }),
      );
    return { businessName: named.rows[0]?.name ?? '', quotes };
  });
}

/** "Email me when it's ready": an owner's own choice, for every business they own. */
export function setBusinessReportEmail(
  db: Database,
  userId: string,
  businessId: string,
  on: boolean,
): Promise<void> {
  return guarded(async () => {
    await managerOf(db, userId, businessId, { owner: true });
    await db
      .insert(mailPreferences)
      .values({ userId, businessReports: on })
      .onConflictDoUpdate({
        target: mailPreferences.userId,
        set: { businessReports: on, updatedAt: new Date() },
      });
  });
}

/**
 * "Your November report is ready", on the 1st, to the owners of each business on Business Pro that
 * was tipped in `month`. Once per owner, business and month, so a run again sends nothing twice. It
 * has counts and never an amount. Who turned it off is left out here and again as it is sent.
 */
export function sendBusinessReportEmails(
  db: Database,
  input: {
    sealing: MailSealing;
    month: string;
    now: Date;
    onBusinessFailure?: OnPageFailure;
  },
): Promise<{ queued: number }> {
  return guarded(async () => {
    const businesses = await db.execute<{ id: string; name: string }>(sql`
      SELECT b.id, b.name FROM businesses b
       WHERE b.plan = 'pro' AND b.status = 'verified'
         AND EXISTS (
           SELECT 1 FROM tips t JOIN business_locations l ON l.id = t.business_location_id
             JOIN profiles p ON p.id = t.profile_id
            WHERE l.business_id = b.id AND t.status = 'SUCCEEDED' AND p.rehearsal_run_id IS NULL
              AND t.completed_at >= ${startOf(input.month)}
              AND t.completed_at < ${startOf(monthAfter(input.month, 1))})
       ORDER BY b.id`);
    let queued = 0;
    await pageByPage(
      businesses.rows,
      async ({ id, name }) => {
        const { report } = await reportFor(
          db,
          { businessId: id, locationId: null },
          { period: 'month', month: input.month },
          input.now,
        );
        if (!report) return;
        const owners = await db.execute<{ user_id: string }>(sql`
          SELECT m.user_id FROM business_managers m
            LEFT JOIN mail_preferences p ON p.user_id = m.user_id
           WHERE m.business_id = ${id} AND m.role = 'owner' AND m.removed_at IS NULL
             AND COALESCE(p.business_reports, true)
           ORDER BY m.created_at, m.id`);
        for (const { user_id: userId } of owners.rows) {
          const sent = await mailOwner(db, input.sealing, {
            userId,
            type: 'business_report_ready',
            data: {
              businessId: id,
              businessName: name,
              month: input.month,
              tips: 'n' in report.tips ? report.tips.n : null,
              busiest: report.busiest ? busiestWords(report.busiest) : null,
              praisedFor:
                BUSINESS_NOTE_TAGS.find(
                  (tag) => tag.id === report.praised[0]?.tag,
                )?.label ?? null,
            },
            dedupeKey: `business_report.${id}.${input.month}.${userId}`,
            now: input.now,
          });
          if (sent?.created) queued += 1;
        }
        // Their accountant, who has no account: the link in the email says whose it is (ADR-0028).
        const books = await db.execute<{ link_id: string; email: string }>(sql`
          SELECT link_id, email FROM business_accountants
           WHERE business_id = ${id} AND stopped_at IS NULL`);
        for (const { link_id: linkId, email } of books.rows) {
          const sent = await enqueueMail(db as Tx, input.sealing, {
            type: 'accountant_report_ready',
            to: email,
            userId: null,
            data: { linkId, businessName: name, month: input.month },
            dedupeKey: `accountant_report.${linkId}.${input.month}`,
            now: input.now,
          });
          if (sent.created) queued += 1;
        }
      },
      input.onBusinessFailure,
    );
    return { queued };
  });
}
