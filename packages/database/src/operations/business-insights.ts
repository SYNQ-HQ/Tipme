import { createHash } from 'node:crypto';
import {
  BUSINESS_NOTE_TAGS,
  MIN_GROUP,
  shownCount,
  type BusinessNoteTag,
  type BusinessDay,
  type BusinessNoteView,
  type BusinessStatus,
  type BusinessWeek,
  type LocationInsights,
  type MemberWeek,
  type MyMembership,
  type Shown,
  type ShownOrHidden,
  type TotalShown,
} from '@tipme/contracts';
import {
  LAGOS_TIME_ZONE,
  lagosDateOf,
  lagosWeekRange,
  onShift,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { managerOf, ownMembership } from './business-access.js';
import { OperationError, guarded } from './errors.js';

// TipMe for businesses, PR B7: what the business sees. The privacy core (plan B7, M5, M6, Q5):
// - every count goes through `shownCount`, so 1 and 2 never leave the server as numbers;
// - naira only for a person who shares them, and only in a week with at least 3 of their tips;
// - the business's naira total only with at least 3 tips across the business, and never when it
//   would give one person's amount away by subtraction; no place has a naira total of its own
//   (owner, 13 Dec 2026), so there is nothing to subtract it from;
// - the business's naira moves once a day, never with a tip (owner, 28 Dec 2026), and only when the
//   tips added since the last figure pass the same two rules: two readings give nobody away either;
// - nothing from a supporter: no name, message, time, single amount or reference;
// - people who left fold into the location total, with no row, name or notes.

const TAG_IDS = BUSINESS_NOTE_TAGS.map((tag) => tag.id) as BusinessNoteTag[];

/**
 * The reference a business uses for a note. Never the tip's id: tip ids are UUIDv7, whose first
 * 48 bits are the millisecond the tip was started, which would give away the time of the visit.
 * A one-way hash of the id, shaped like a UUID; `noteTipOf` finds the tip again for a manager.
 */
export function businessNoteRef(tipId: string): string {
  const hex = createHash('sha256')
    .update(`business-note:${tipId}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The tip behind a business's note reference, among the notes of that business only; null when
 * there is none. For the manager's report route (B5), which receives the reference, not a tip id.
 */
export async function noteTipOf(
  db: Database,
  businessId: string,
  ref: string,
): Promise<string | null> {
  if (!REF.test(ref)) return null;
  const rows = await db.execute<{ tip_id: string }>(sql`
    SELECT n.tip_id
      FROM business_notes n
      JOIN business_members m ON m.id = n.member_id
      JOIN business_locations l ON l.id = m.location_id
     WHERE l.business_id = ${businessId}
       AND left(encode(sha256(convert_to('business-note:' || n.tip_id::text, 'UTF8')), 'hex'), 32)
           = ${ref.replaceAll('-', '')}`);
  return rows.rows[0]?.tip_id ?? null;
}

function weekOf(week: string): { from: Date; to: Date } {
  const range = lagosWeekRange(week);
  if (!range) throw new OperationError('INVALID_INPUT');
  return range;
}

/** A note the business may read: not waiting on a report, not removed by TipMe. */
const visibleNote = sql`(n.tip_id IS NOT NULL AND (f.tip_id IS NULL OR f.outcome = 'restored'))`;

/** Paid tips made at this location in this Lagos week, rehearsal pages left out. */
const paidAt = (locationId: string, range: { from: Date; to: Date }) => sql`
  FROM tips t
  JOIN profiles p ON p.id = t.profile_id
  JOIN business_members m ON m.id = t.business_member_id
  LEFT JOIN business_notes n ON n.tip_id = t.id
  LEFT JOIN business_note_flags f ON f.tip_id = n.tip_id
 WHERE t.business_location_id = ${locationId}
   AND t.status = 'SUCCEEDED'
   AND t.completed_at >= ${range.from} AND t.completed_at < ${range.to}
   AND p.rehearsal_run_id IS NULL`;

/** Rank: a count the business may see; every withheld count shares one rank below 3. */
const rankOf = (shown: ShownOrHidden) =>
  'n' in shown ? shown.n : MIN_GROUP - 1;

/**
 * Complementary suppression (coordinator's ruling, 6 Nov 2026). "Fewer than 3" alone is not
 * enough: the location total minus the counts shown can give it away (10 in all, 5 and 4 shown:
 * the third person had 1). So the smallest counts shown are withheld too, one at a time, until
 * no withheld person's count can be worked out from what is shown.
 *
 * What a business can know, and what this assumes it knows: the total; every count shown; that a
 * "fewer than 3" is 1 or 2; that a withheld count is at least 3 and, because the smallest go
 * first, at most the smallest count still shown; and each person's notes, which it can count in
 * the notes list. People who left add an unknown amount to the total, which only helps.
 *
 * Returns the people whose counts are withheld (beyond "fewer than 3"), or null when every count
 * would be withheld or nothing is safe: then only the location total shows.
 */
export function withheldCounts(
  people: { id: string; name: string; tips: number; notes: number }[],
  total: number,
  leftTips: number,
): Set<string> | null {
  const under = people.filter((person) => person.tips < MIN_GROUP);
  if (under.length === 0) return new Set();
  // A total under 3 is itself "fewer than 3": shared by two or more, it can only be 1 each.
  if (total < MIN_GROUP) return people.length >= 2 ? null : new Set();
  const shown = people
    .filter((person) => person.tips >= MIN_GROUP)
    .sort((a, b) => a.tips - b.tips || a.name.localeCompare(b.name));
  const hidden: typeof people = [];
  const safe = () => {
    const rest = total - shown.reduce((sum, person) => sum + person.tips, 0);
    const ceiling = shown[0]?.tips ?? Infinity;
    const bounds = [
      ...under.map((person) => [Math.max(1, person.notes), 2]),
      ...hidden.map((person) => [Math.max(MIN_GROUP, person.notes), ceiling]),
    ] as [number, number][];
    const extra = leftTips > 0 ? Infinity : 0;
    const lows = bounds.reduce((sum, [low]) => sum + low, 0);
    const highs = bounds.reduce((sum, [, high]) => sum + high, 0) + extra;
    // Each withheld count must have at least two values that fit with everyone else's.
    return bounds.every(([low, high]) => {
      const least = Math.max(low, rest - (highs - high));
      const most = Math.min(high, rest - (lows - low));
      return most - least >= 1;
    });
  };
  while (!safe()) {
    const next = shown.shift();
    if (!next) return null;
    hidden.push(next);
  }
  // Every count withheld: show only the total (the ruling), not a table of hidden rows.
  if (hidden.length > 0 && shown.length === 0) return null;
  return new Set(hidden.map((person) => person.id));
}

/**
 * The business's naira total for the week (owner, 13 Dec 2026, replacing Q5). "At least 3 people
 * tipped" is read as at least 3 tips: supporters are anonymous guests, so the same MIN_GROUP rule
 * as `shownCount` applies, across the whole business. And the subtraction guard: `unshown` is how
 * many people with tips that week have no amount shown, across the business (a person counts once
 * however many places they work at; people who left count too). With exactly one, the total
 * minus the amounts shown is that person's amount, so it is withheld.
 */
export function weekTotal(week: {
  tips: number;
  netMinor: bigint;
  unshown: number;
}): TotalShown {
  if (week.tips < MIN_GROUP) return { fewerThan: 3 };
  if (week.unshown === 1) return { hidden: true };
  return { totalMinor: week.netMinor.toString() };
}

/**
 * One location's week, for a manager of it. A location manager of another location, someone who
 * doesn't manage the business, or another business's location: NOT_A_MANAGER (404).
 */
export async function locationInsights(
  db: Database,
  userId: string,
  businessId: string,
  q: { locationId: string; week: string },
): Promise<LocationInsights> {
  const range = weekOf(q.week);
  await managerOf(db, userId, businessId, { locationId: q.locationId });
  return guarded(
    async () => placeWeek(q, await weekRows(db, q.locationId, range)).insights,
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A set of tips whose sum says nothing about one tip or one person. */
type Group = {
  tips: number;
  /** The pages (people) with tips here and no amount shown. */
  unshown: Set<string>;
  /** The pages (people) with tips here who don't share their amounts, whatever is shown today. */
  private?: Set<string>;
};
const passes = (groups: Group[]): boolean => {
  const all = (pick: (group: Group) => Iterable<string>) =>
    new Set(groups.flatMap((group) => [...pick(group)])).size;
  return (
    groups.reduce((sum, group) => sum + group.tips, 0) >= MIN_GROUP &&
    all((group) => group.unshown) !== 1 &&
    all((group) => group.private ?? []) !== 1
  );
};

/**
 * The days a week's naira may be added up to: each Lagos midnight of the week that has passed, and
 * its end once it is over.
 */
export function weekCuts(range: { from: Date; to: Date }, now: Date): Date[] {
  const cuts: Date[] = [];
  for (
    let at = range.from.getTime() + DAY_MS;
    at <= Math.min(range.to.getTime(), now.getTime());
    at += DAY_MS
  )
    cuts.push(new Date(at));
  return cuts;
}

export type PlaceMoney = { totalMinor: string } | { hidden: true };

type PlaceSums = Group & {
  id: string;
  net: bigint;
  /** What each earlier figure added here (once a day, `businessWeek`), oldest first. */
  steps?: Group[];
};

/**
 * Which places show their naira (owner, 13 Dec 2026, "build it this way"). A place shows it only:
 * 1. with at least 3 tips there;
 * 2. with the one-unshown-person guard passing there;
 * 3. when the places hidden can't be worked out from the business total minus the places shown:
 *    one hidden place alone would be exactly that, so the next-smallest shown place (fewest tips,
 *    then id) hides too, and the hidden group as a whole must pass rules 1 and 2 (3 tips between
 *    them, not exactly one unshown person among them); else the next-smallest hides, and so on;
 * 4. and never when the business total itself is withheld.
 * Each figure's own tips (`steps`) are held to rules 1 to 3 as well, so a place's naira can't be
 * worked out by comparing two days; a day that added nothing at a place gives nothing away there.
 * `unshown` holds the pages (people) with tips and no amount shown at that place.
 */
export function placeAmounts(
  businessShown: boolean,
  places: PlaceSums[],
): Map<string, PlaceMoney> {
  const hidden = new Map<string, PlaceMoney>(
    places.map((place) => [place.id, { hidden: true }]),
  );
  if (!businessShown) return hidden;
  const days = Math.max(0, ...places.map((place) => place.steps?.length ?? 0));
  const safe = (group: PlaceSums[]) => {
    if (!passes(group)) return false;
    for (let day = 0; day < days; day += 1) {
      const added = group.flatMap((place) => place.steps?.[day] ?? []);
      if (added.some((step) => step.tips > 0) && !passes(added)) return false;
    }
    return true;
  };
  const shown = places
    .filter((place) => safe([place]))
    .sort((a, b) => a.tips - b.tips || a.id.localeCompare(b.id));
  const kept = places.filter((place) => !shown.includes(place));
  while (kept.length > 0 && (kept.length === 1 || !safe(kept))) {
    const next = shown.shift();
    if (!next) return hidden;
    kept.push(next);
  }
  const amounts = new Map(hidden);
  for (const place of shown)
    amounts.set(place.id, { totalMinor: place.net.toString() });
  return amounts;
}

/** A week's naira as it stands at `now`: what may be said of it, and what it is made of. */
export interface WeekFigure {
  total: TotalShown;
  /** The midnight it is added up to; null while nothing is. */
  countedTo: Date | null;
  days: BusinessDay[];
  /** The same days as instants, [from, to). */
  steps: { from: Date; to: Date }[];
  amounts: Map<string, PlaceMoney>;
}

/**
 * The week's naira over some places, and nothing else of them: the one place these rules are worked
 * out, for the week page and for Business Pro's reports (`buildBusinessReport`).
 */
export function weekFigure(
  reads: { id: string; rows: PaidRow[] }[],
  range: { from: Date; to: Date },
  now: Date,
): WeekFigure {
  const at = (rows: PaidRow[], from: Date, to: Date) =>
    rows.filter((row) => row.at >= from && row.at < to);
  /** Every place as it stood at `cut`, and what it has gained since `from`. */
  const standing = (from: Date, cut: Date) =>
    reads.map(({ id, rows }) => {
      const before = at(rows, range.from, cut);
      const { unshown } = placeWeek({ locationId: id, week: '' }, before);
      const group = (some: PaidRow[]): Group & { net: bigint } => ({
        tips: some.length,
        net: some.reduce((sum, row) => sum + BigInt(row.net), 0n),
        unshown: new Set(
          some
            .map((row) => row.profile_id)
            .filter((profileId) => unshown.has(profileId)),
        ),
        private: new Set(
          some.filter((row) => !row.share_amounts).map((row) => row.profile_id),
        ),
      });
      return { id, all: group(before), added: group(at(rows, from, cut)) };
    });
  let countedTo: Date | null = null;
  let sums: PlaceSums[] = [];
  const days: BusinessDay[] = [];
  const steps: WeekFigure['steps'] = [];
  for (const cut of weekCuts(range, now)) {
    const next = standing(countedTo ?? range.from, cut);
    // The week's last day can add nothing and still say the week is all counted.
    const added = next.map((place) => place.added);
    const quiet = added.every((step) => step.tips === 0);
    if (countedTo === null ? !passes(added) : !quiet && !passes(added))
      continue;
    const total = weekTotal(totalOf(next.map((place) => place.all)));
    if (!('totalMinor' in total)) continue;
    const earlier = sums;
    steps.push({ from: countedTo ?? range.from, to: cut });
    days.push({
      from: lagosDateOf(countedTo ?? range.from),
      // The day that ended at this midnight.
      date: lagosDateOf(new Date(cut.getTime() - 1)),
      totalMinor: added.reduce((sum, step) => sum + step.net, 0n).toString(),
    });
    sums = next.map((place, index) => ({
      ...place.all,
      id: place.id,
      steps: [...(earlier[index]?.steps ?? []), place.added],
    }));
    countedTo = cut;
  }

  const live = reads.reduce((sum, { rows }) => sum + rows.length, 0);
  const total: TotalShown =
    countedTo !== null
      ? weekTotal(totalOf(sums))
      : live < MIN_GROUP
        ? { fewerThan: 3 }
        : { hidden: true };
  return {
    total,
    countedTo,
    days,
    steps,
    amounts: placeAmounts('totalMinor' in total, sums),
  };
}

/**
 * The business's week in naira, over the places the manager sees (an owner: every place; a
 * location manager: their own). Someone who doesn't manage the business: NOT_A_MANAGER (404).
 *
 * The naira is added up once a day, at midnight in Lagos (`countedTo`), never as a tip arrives: the
 * tip counts beside it do move with each tip, so a live total would give that tip's amount away.
 * For the same reason a day is only added when the tips since the last figure pass `weekTotal`'s
 * rules by themselves; else they wait and are added with a later day's. Tips still waiting when the
 * week ends stay out of it, and `countedTo` says so.
 */
export async function businessWeek(
  db: Database,
  userId: string,
  businessId: string,
  q: { week: string },
  now: Date = new Date(),
): Promise<BusinessWeek> {
  const range = weekOf(q.week);
  const manager = await managerOf(db, userId, businessId);
  return guarded(async () => {
    const places =
      manager.role === 'owner'
        ? (
            await db.execute<{ id: string }>(
              sql`SELECT id FROM business_locations WHERE business_id = ${businessId} ORDER BY created_at, id`,
            )
          ).rows.map((row) => row.id)
        : manager.locationId
          ? [manager.locationId]
          : [];
    const reads: { id: string; rows: PaidRow[] }[] = [];
    for (const id of places)
      reads.push({ id, rows: await weekRows(db, id, range) });

    const { total, countedTo, days, amounts } = weekFigure(reads, range, now);
    return {
      week: q.week,
      total,
      countedTo: countedTo?.toISOString() ?? null,
      days,
      places: reads.map(({ id, rows }) => ({
        locationId: id,
        tips: shownCount(rows.length),
        amount: amounts.get(id) ?? { hidden: true as const },
      })),
    };
  });
}

/** Places' sums as one: a person counts once however many places they work at. */
function totalOf(places: (Group & { net: bigint })[]): {
  tips: number;
  netMinor: bigint;
  unshown: number;
} {
  return {
    tips: places.reduce((sum, place) => sum + place.tips, 0),
    netMinor: places.reduce((sum, place) => sum + place.net, 0n),
    unshown: new Set(places.flatMap((place) => [...place.unshown])).size,
  };
}

/** One paid tip at a location, as the week's figures need it. */
export type PaidRow = {
  member_id: string;
  profile_id: string;
  active: boolean;
  shown_name: string;
  share_amounts: boolean;
  net: string;
  at: Date;
  dow: number;
  hour: number;
  has_note: boolean;
  tags: string[] | null;
};

/** The paid tips at a place between two moments. */
export async function weekRows(
  db: Database,
  locationId: string,
  range: { from: Date; to: Date },
): Promise<PaidRow[]> {
  const rows = await db.execute<
    Omit<PaidRow, 'at'> & { at: Date | string }
  >(sql`
    SELECT t.business_member_id AS member_id, m.profile_id, m.left_at IS NULL AS active,
           m.shown_name, m.share_amounts, t.completed_at AS at,
           (SELECT q.recipient_net_minor::text
              FROM payment_intents i JOIN tip_quotes q ON q.id = i.quote_id
             WHERE i.id = t.intent_id) AS net,
           extract(dow FROM t.completed_at AT TIME ZONE ${LAGOS_TIME_ZONE})::int AS dow,
           extract(hour FROM t.completed_at AT TIME ZONE ${LAGOS_TIME_ZONE})::int AS hour,
           ${visibleNote} AS has_note, n.tags
    ${paidAt(locationId, range)}`);
  return rows.rows.map((row) => ({ ...row, at: new Date(row.at) }));
}

/**
 * One location's week from its tips: what its managers see, and for the business's total the people
 * (by page) with tips and no amount shown.
 */
function placeWeek(
  q: { locationId: string; week: string },
  rows: PaidRow[],
): { insights: LocationInsights; unshown: Set<string> } {
  type Person = {
    profileId: string;
    shownName: string;
    share: boolean;
    tips: number;
    notes: number;
    net: bigint;
    tags: Record<BusinessNoteTag, number>;
  };
  const people = new Map<string, Person>();
  const byHour = new Map<string, number>();
  const locationTags = Object.fromEntries(
    TAG_IDS.map((tag) => [tag, 0]),
  ) as Record<BusinessNoteTag, number>;
  let visibleNotes = 0;
  let leftTips = 0;
  const leftPeople = new Set<string>();
  for (const row of rows) {
    const key = `${row.dow}:${row.hour}`;
    byHour.set(key, (byHour.get(key) ?? 0) + 1);
    // Someone who left counts in the total and the hours only (M6).
    if (!row.active) {
      leftTips += 1;
      leftPeople.add(row.profile_id);
      continue;
    }
    let person = people.get(row.member_id);
    if (!person) {
      person = {
        profileId: row.profile_id,
        shownName: row.shown_name,
        share: row.share_amounts,
        tips: 0,
        notes: 0,
        net: 0n,
        tags: Object.fromEntries(TAG_IDS.map((tag) => [tag, 0])) as Record<
          BusinessNoteTag,
          number
        >,
      };
      people.set(row.member_id, person);
    }
    person.tips += 1;
    person.net += BigInt(row.net);
    if (row.has_note) {
      person.notes += 1;
      visibleNotes += 1;
      for (const tag of row.tags ?? [])
        if (tag in person.tags) {
          person.tags[tag as BusinessNoteTag] += 1;
          locationTags[tag as BusinessNoteTag] += 1;
        }
    }
  }

  const withheld = withheldCounts(
    [...people.entries()].map(([id, person]) => ({
      id,
      name: person.shownName,
      tips: person.tips,
      notes: person.notes,
    })),
    rows.length,
    leftTips,
  );
  const weekRows: MemberWeek[] = [...people.entries()].map(
    ([memberId, person]) => ({
      memberId,
      shownName: person.shownName,
      left: false,
      tips: withheld?.has(memberId)
        ? { hidden: true as const }
        : shownCount(person.tips),
      notes: shownCount(person.notes),
      tags: Object.fromEntries(
        TAG_IDS.map((tag) => [tag, shownCount(person.tags[tag])]),
      ) as Record<BusinessNoteTag, Shown>,
      // A withheld count's amount is withheld with it.
      ...(person.share && person.tips >= MIN_GROUP && !withheld?.has(memberId)
        ? { amountMinor: person.net.toString() }
        : {}),
    }),
  );
  // Everyone with tips and no amount shown: the whole list when it is withheld, and leavers.
  const unshown = new Set(leftPeople);
  for (const [memberId, person] of people)
    if (
      withheld === null ||
      !weekRows.find((week) => week.memberId === memberId)?.amountMinor
    )
      unshown.add(person.profileId);
  // Never order by a count the business can't see: everyone under 3 sorts by name together.
  weekRows.sort(
    (a, b) =>
      rankOf(b.tips) - rankOf(a.tips) ||
      (a.shownName ?? '').localeCompare(b.shownName ?? '') ||
      (a.memberId ?? '').localeCompare(b.memberId ?? ''),
  );

  // The busiest 2-hour window, Monday first; the earliest wins a tie. Day 0 is Sunday.
  let busiest: LocationInsights['busiest'];
  let most = MIN_GROUP - 1;
  for (const day of [1, 2, 3, 4, 5, 6, 0] as const)
    for (let hour = 0; hour <= 22; hour += 1) {
      const count =
        (byHour.get(`${day}:${hour}`) ?? 0) +
        (byHour.get(`${day}:${hour + 1}`) ?? 0);
      if (count > most) {
        most = count;
        busiest = { day, fromHour: hour, toHour: hour + 2 };
      }
    }

  // The most-used tag, as a share of visible notes: at least 3 notes, and the tag on 3 or more.
  let topTag: LocationInsights['topTag'];
  if (visibleNotes >= MIN_GROUP) {
    let best = MIN_GROUP - 1;
    for (const tag of TAG_IDS)
      if (locationTags[tag] > best) {
        best = locationTags[tag];
        topTag = {
          tag,
          percent: Math.round((100 * locationTags[tag]) / visibleNotes),
        };
      }
  }

  const insights: LocationInsights = {
    week: q.week,
    locationId: q.locationId,
    tips: shownCount(rows.length),
    ...(withheld === null
      ? { people: [], peopleHidden: true as const }
      : { people: weekRows }),
    ...(busiest ? { busiest } : {}),
    ...(topTag ? { topTag } : {}),
  };
  return { insights, unshown };
}

/**
 * The notes customers wrote about people at one location that week, newest date first. Only
 * visible notes about people still there; the Lagos date, never a time; nothing else from the tip.
 */
export async function businessNotes(
  db: Database,
  userId: string,
  businessId: string,
  q: { locationId: string; week: string },
): Promise<BusinessNoteView[]> {
  const range = weekOf(q.week);
  await managerOf(db, userId, businessId, { locationId: q.locationId });
  return guarded(async () => {
    const rows = await db.execute<{
      tip_id: string;
      shown_name: string;
      date: string;
      tags: string[];
      body: string | null;
    }>(sql`
      SELECT t.id AS tip_id, m.shown_name,
             to_char((t.completed_at AT TIME ZONE ${LAGOS_TIME_ZONE})::date, 'YYYY-MM-DD') AS date,
             n.tags, n.body
      ${paidAt(q.locationId, range)}
        AND m.left_at IS NULL
        AND ${visibleNote}`);
    const notes = rows.rows.map((row) => ({
      tipId: businessNoteRef(row.tip_id),
      shownName: row.shown_name,
      date: row.date,
      tags: row.tags.filter((tag): tag is BusinessNoteTag =>
        (TAG_IDS as string[]).includes(tag),
      ),
      ...(row.body ? { body: row.body } : {}),
      // Reported notes aren't shown to the business, so a shown note is never reported.
      reported: false,
    }));
    // By date only; within a day the (random) reference decides, so the order gives away no time.
    return notes.sort(
      (a, b) => b.date.localeCompare(a.date) || a.tipId.localeCompare(b.tipId),
    );
  });
}

/**
 * The notes a place's report may quote: as `businessNotes` shows them, short enough to print, one
 * for each person before a second for anyone, newest date first.
 */
export async function notesToQuote(
  db: Database,
  locationId: string,
  range: { from: Date; to: Date },
  limit = 3,
): Promise<{ shownName: string; date: string; body: string }[]> {
  const rows = await db.execute<{
    shown_name: string;
    date: string;
    body: string;
  }>(sql`
    SELECT shown_name, to_char(day, 'YYYY-MM-DD') AS date, body FROM (
      SELECT m.id, m.shown_name, n.body, n.tip_id,
             (t.completed_at AT TIME ZONE ${LAGOS_TIME_ZONE})::date AS day,
             row_number() OVER (PARTITION BY m.id ORDER BY
               (t.completed_at AT TIME ZONE ${LAGOS_TIME_ZONE})::date DESC, md5(n.tip_id::text)) AS turn
      ${paidAt(locationId, range)}
        AND m.left_at IS NULL AND ${visibleNote}
        AND char_length(btrim(n.body)) BETWEEN 8 AND ${QUOTE_LIMIT}
    ) noted
    ORDER BY turn, day DESC, md5(tip_id::text)
    LIMIT ${limit}`);
  return rows.rows.map((row) => ({
    shownName: row.shown_name,
    date: row.date,
    body: row.body.trim(),
  }));
}
/** What fits beside two others on a printed page. */
const QUOTE_LIMIT = 160;

/** The person chooses whether the business sees their weekly total (off by default). */
export async function setShareAmounts(
  db: Database,
  userId: string,
  memberId: string,
  share: boolean,
  now: Date = new Date(),
): Promise<MyMembership> {
  await ownMembership(db, userId, memberId);
  return guarded(async () => {
    await db.execute(
      sql`UPDATE business_members SET share_amounts = ${share} WHERE id = ${memberId} AND left_at IS NULL`,
    );
    const rows = await db.execute<{
      business_id: string;
      business_name: string;
      business_slug: string;
      status: string;
      location_id: string;
      location_name: string;
      location_slug: string;
      handle: string;
      shown_name: string;
      show_photo: boolean;
      share_amounts: boolean;
      started_at: Date | string | null;
    }>(sql`
      SELECT b.id AS business_id, b.name AS business_name, b.slug AS business_slug, b.status,
             l.id AS location_id, l.name AS location_name, l.slug AS location_slug,
             p.handle, m.shown_name, m.show_photo, m.share_amounts,
             (SELECT s.started_at FROM business_shifts s
               WHERE s.member_id = m.id AND s.ended_at IS NULL) AS started_at
        FROM business_members m
        JOIN profiles p ON p.id = m.profile_id
        JOIN business_locations l ON l.id = m.location_id
        JOIN businesses b ON b.id = l.business_id
       WHERE m.id = ${memberId}`);
    const row = rows.rows[0];
    if (!row) throw new OperationError('NO_MEMBERSHIP');
    const startedAt = row.started_at ? new Date(row.started_at) : null;
    const shift = onShift(startedAt ? { startedAt, endedAt: null } : null, now);
    return {
      memberId,
      business: {
        id: row.business_id,
        name: row.business_name,
        slug: row.business_slug,
        status: row.status as BusinessStatus,
      },
      location: {
        id: row.location_id,
        name: row.location_name,
        slug: row.location_slug,
      },
      shownName: row.shown_name,
      showPhoto: row.show_photo,
      shareAmounts: row.share_amounts,
      onShift: shift,
      ...(shift && startedAt
        ? { shiftStartedAt: startedAt.toISOString() }
        : {}),
      staffCodePath: `/b/${row.business_slug}/${row.location_slug}/${row.handle}`,
    };
  });
}
