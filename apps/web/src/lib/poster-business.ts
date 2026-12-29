import type {
  BusinessLocationView,
  BusinessShareRow,
  BusinessWeek,
  MemberRow,
  MemberWeek,
  PlaceWeekMoney,
  Shown,
  TotalShown,
} from '@tipme/contracts';
import { lagosWeekRange } from '@tipme/domain';
import { formatNaira } from './demo-amount.ts';
import { dateOf, timeOf } from './lagos-time.ts';
import { tipCountWord } from './poster-tips.ts';

// The poster Business's decisions as pure functions (the reference's #/business on the ink scene).
// Relative imports only: node --test reads this file. Nothing here makes a number up: the week is
// the locations' own tip counts from today's insights read, and a count under 3 stays "Fewer
// than 3" (PR B7). Naira only as the insights read gives it (owner, 13 Dec 2026).

/** The business home's own path. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isBusinessHomePath = (pathname: string): boolean =>
  pathname === '/dashboard/business' || pathname === '/dashboard/business/';

/** Create your business. */
export const isBusinessApplyPath = (pathname: string): boolean =>
  pathname === '/dashboard/business/apply' ||
  pathname === '/dashboard/business/apply/';

/** The chip over the head: "Mama Put · 2 locations" (reference SCREENS.business). */
export const placesChip = (name: string, count: number): string =>
  `${name} · ${count} ${count === 1 ? 'location' : 'locations'}`;

export type PlaceWeek = { id: string; name: string; tips: Shown };
export type WeekAcross =
  | { state: 'loading' }
  | { state: 'failed' }
  | { state: 'ready'; total: number; fewer: number; places: PlaceWeek[] };

/** A count's place in the ranking: "fewer than 3" is 1 or 2, so between 0 and 3. */
const rank = (tips: Shown): number => ('n' in tips ? tips.n : 1);

/**
 * This week across every place: the counts the business may see added up, the places under 3
 * counted apart (never guessed at), and the places most first. `tips` is undefined while a place
 * is loading and null when its read failed; either holds the whole week back.
 */
export function weekAcross(
  entries: { id: string; name: string; tips: Shown | null | undefined }[],
): WeekAcross {
  if (entries.some((entry) => entry.tips === undefined))
    return { state: 'loading' };
  if (entries.some((entry) => entry.tips === null)) return { state: 'failed' };
  const places = entries.map(({ id, name, tips }) => ({
    id,
    name,
    tips: tips as Shown,
  }));
  let total = 0;
  let fewer = 0;
  for (const { tips } of places) {
    if ('n' in tips) total += tips.n;
    else fewer += 1;
  }
  // Array.prototype.sort is stable: ties keep the locations' own order.
  places.sort((a, b) => rank(b.tips) - rank(a.tips));
  return { state: 'ready', total, fewer, places };
}

/**
 * The giant number (owner, 13 Dec 2026: money is the headline): the business's week in naira when
 * its week read gives one (3 tips or more across the business, nobody given away), the tip count
 * otherwise. 'loading' (a dash) until both reads answer, so a count never turns into naira.
 */
export function weekNaira(
  week: WeekAcross,
  total: TotalShown | null | undefined,
): string | 'loading' | null {
  if (week.state === 'failed') return null;
  if (week.state === 'loading' || total === undefined) return 'loading';
  return total && 'totalMinor' in total ? total.totalMinor : null;
}

/**
 * The giant naira's digits, without the ₦ (drawn apart, as the reference's .cur): whole naira
 * while counting up, so the kobo don't flicker, and the exact amount once the count arrives.
 */
export function nairaBig(minor: string, counted: number | null): string {
  const whole = BigInt(minor) / BigInt(100);
  const at = counted ?? 0;
  return (
    BigInt(at) === whole
      ? formatNaira(minor)
      : formatNaira(BigInt(at) * BigInt(100))
  ).replace(/^₦/, '');
}

/**
 * Each person's weekly amount the insights read gives (shares amounts, at least 3 tips, not
 * withheld: PR B7), by member. Null until every place has answered, so nobody reads "Private"
 * only because their place's read is late or failed.
 */
export function staffAmounts(
  reads: (Pick<{ people: MemberWeek[] }, 'people'> | null | undefined)[],
): Record<string, string> | null {
  if (reads.some((read) => !read)) return null;
  const amounts: Record<string, string> = {};
  for (const read of reads)
    for (const person of read!.people)
      if (person.memberId && person.amountMinor)
        amounts[person.memberId] = person.amountMinor;
  return amounts;
}

/** The giant count: a dash while loading (never a made-up 0), the unit agreeing with the digits. */
export function weekBig(
  loading: boolean,
  counted: number | null,
): { digits: string; unit: string } {
  if (loading) return { digits: '–', unit: '' };
  const n = counted ?? 0;
  return { digits: String(n), unit: tipCountWord(n) };
}

type WeekLoad<T> = { key: string; tips: Record<string, T | null> };

/**
 * Today's rule for live re-reads: a failed re-read keeps what is shown, for the same business,
 * week and attempt; only a first read shows the failure.
 */
export function keepShownWeek<T>(
  shown: WeekLoad<T> | null,
  next: WeekLoad<T>,
  reread: boolean,
): WeekLoad<T> {
  const failed = Object.values(next.tips).some((tips) => tips === null);
  return reread && failed && shown?.key === next.key ? shown : next;
}

/** A location on the tape: on TipMe, or closed on TipMe (today's "Closed"), never hours. */
export const tapeWord = (closed: boolean): string =>
  closed ? 'Closed on TipMe' : 'on TipMe';

/**
 * The Create chip (owner, 13 Dec 2026): creating is free; Business Pro's price is the live one,
 * left out when it couldn't be read.
 */
export function applyChipParts(priceMinor: string | null): {
  lead: string;
  price: string | null;
} {
  return {
    lead: 'Free to create',
    price: priceMinor !== null && /^\d+$/.test(priceMinor) ? priceMinor : null,
  };
}

/** A place's stamp: "12 tips", or "Fewer than 3". */
export const stampValue = (tips: Shown): string =>
  'n' in tips ? `${tips.n} ${tipCountWord(tips.n)}` : 'Fewer than 3';

type PlaceAmount = PlaceWeekMoney['amount'];

/**
 * A place's stamp with its money (owner, 13 Dec 2026): its naira big and "4 tips this week" under
 * it where the business week read gives the place's naira; its count and "amount private this
 * week" where it keeps it private; the count and "this week" while that read is missing.
 */
export function placeStampValue(
  tips: Shown,
  amount: PlaceAmount | undefined,
): { value: string; note: string } {
  if (amount && 'totalMinor' in amount)
    return {
      value: formatNaira(amount.totalMinor),
      note: `${stampValue(tips)} this week`,
    };
  return {
    value: stampValue(tips),
    note: amount ? 'amount private this week' : 'this week',
  };
}

/** The head of a place's week, over today's This week section: its naira or why not, its count. */
export function placeHead(
  name: string,
  tips: Shown,
  amount: PlaceAmount | undefined,
): { title: string; naira: string | null; count: string; note: string | null } {
  return {
    title: `This week at ${name}.`,
    naira: amount && 'totalMinor' in amount ? amount.totalMinor : null,
    count: stampValue(tips),
    note: amount && 'hidden' in amount ? 'Amount private this week' : null,
  };
}

/** Under the giant count: the places whose count is under 3, which the total leaves out. */
export function weekFewerLine(fewer: number): string | null {
  if (fewer === 0) return null;
  return fewer === 1
    ? 'Plus fewer than 3 at 1 more place.'
    : `Plus fewer than 3 at each of ${fewer} more places.`;
}

/**
 * Under the week's naira: when it was last added up, since the counts beside it move with each tip
 * and it doesn't. Nothing when there is nothing to explain: too few tips to have an amount, a
 * finished week that is all counted, or an API that doesn't say.
 */
export function weekCountedLine(
  week: BusinessWeek | null | undefined,
  now: Date = new Date(),
): string | null {
  const ends = week && lagosWeekRange(week.week)?.to;
  if (!ends || week.countedTo === undefined) return null;
  const { countedTo } = week;
  const over = now >= ends;
  if (countedTo === null)
    return !over && 'hidden' in week.total
      ? 'Amounts show here after midnight, once there are enough tips to keep each one private.'
      : null;
  const at = `${dateOf(countedTo)}, ${timeOf(countedTo)}`;
  if (!over) return `Amounts last updated ${at}. They update once a day.`;
  return new Date(countedTo) < ends
    ? `Amounts counted up to ${at}. Later tips are left out to keep amounts private.`
    : null;
}

export type PlaceCard = {
  id: string;
  name: string;
  /** The location's own page; none once it is closed. */
  href: string | null;
  /** The address printed under the code, without the scheme. */
  printed: string;
  /** What the code encodes: only an open location the codes read answered for (M12). */
  qr: string | null;
  closed: boolean;
};

/**
 * "Your places": a paper card per location. `codes` is today's codes read (location id → path),
 * null until it answers or while TipMe hasn't verified the business: no code is drawn then, as
 * today's Codes section draws none, so no sign goes up that leads nowhere.
 */
export function placeCards({
  businessSlug,
  locations,
  codes,
  origin,
}: {
  businessSlug: string;
  locations: BusinessLocationView[];
  codes: Record<string, string> | null;
  origin: string;
}): PlaceCard[] {
  const host = origin.replace(/^https?:\/\//, '');
  return locations.map((location) => {
    const path = `/b/${businessSlug}/${location.slug}`;
    const code = codes?.[location.id];
    return {
      id: location.id,
      name: location.name,
      href: location.closed ? null : path,
      printed: `${host}${path}`,
      qr: !location.closed && code ? `${origin}${code}` : null,
      closed: location.closed,
    };
  });
}

export type StaffTag = { tone: 'ok' | 'warn' | 'p' | 'k'; text: string };
export type StaffRow = {
  memberId: string;
  name: string;
  initial: string;
  /** The location they work at. */
  place: string;
  /** The business's share of their tips, as today's share rows state it; null with none. */
  percent: string | null;
  tag: StaffTag | null;
  /** Their week in naira where they share it; "private" otherwise; null before the read. */
  amount: { minor: string } | 'private' | null;
};

function shareTag(row: BusinessShareRow): StaffTag {
  switch (row.state) {
    case 'in_force':
      return { tone: 'ok', text: 'Accepted' };
    case 'pending':
      return row.proposedBy === 'member'
        ? { tone: 'p', text: `They suggest ${row.businessPercent ?? 0}%` }
        : { tone: 'warn', text: `Proposed ${row.businessPercent ?? 0}%` };
    case 'no_change':
      return { tone: 'k', text: 'No change' };
  }
}

/**
 * "Your staff": today's team list, each with the business's share of their tips from today's
 * share rows (null while sharing isn't open), and their week in naira only where the insights
 * read gives it (`amounts`, from staffAmounts; null while it loads).
 */
export function staffRows(
  members: Pick<MemberRow, 'memberId' | 'shownName' | 'locationId'>[],
  shares: BusinessShareRow[] | null,
  locations: Pick<BusinessLocationView, 'id' | 'name'>[],
  amounts: Record<string, string> | null = null,
): StaffRow[] {
  return members.map((member) => {
    const share = shares?.find((row) => row.memberId === member.memberId);
    return {
      memberId: member.memberId,
      name: member.shownName,
      initial: (Array.from(member.shownName.trim())[0] ?? '').toUpperCase(),
      place:
        locations.find((location) => location.id === member.locationId)?.name ??
        '',
      // Only a share that applies is the big number; a proposal states its percent in its tag.
      percent: !share
        ? null
        : share.state === 'no_change'
          ? '0%'
          : share.state === 'in_force'
            ? `${share.businessPercent ?? 0}%`
            : null,
      tag: share ? shareTag(share) : null,
      amount: !amounts
        ? null
        : amounts[member.memberId]
          ? { minor: amounts[member.memberId]! }
          : 'private',
    };
  });
}

/** The live table card beside the form (reference bzWire): the form's words, or stand-ins. */
export function tentLines(
  form: { name: string; slug: string; locationName: string },
  host: string,
): { name: string; place: string; address: string } {
  return {
    name: form.name.trim() || 'Your business',
    place: form.locationName.trim() || 'First location',
    address: `${host}/b/${form.slug || 'your-business'}`,
  };
}
