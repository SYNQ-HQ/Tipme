import type { MyReferrals } from '@tipme/contracts';
import { stageDay } from './referral-dates.ts';
import { dayLabel } from './whats-new.ts';

// Words for the redesigned Referrals, lost pages, Help and What's new (batch 4, approved 24 Dec 2026). Pure, so unit
// tested. Relative imports only: node --test reads this file.

export type ReferredPerson = NonNullable<MyReferrals['people']>[number];

/** A page's handle, a business's name, or that they haven't set one up. */
export const referredName = (person: ReferredPerson): string =>
  person.name === null
    ? 'No page yet'
    : person.kind === 'person'
      ? `@${person.name}`
      : person.name;

/** What each stage says once reached, the furthest first. */
const REACHED = [
  ['qualifiedAt', 'Qualified'],
  ['firstTipAt', 'Got their first tip'],
  ['pageLiveAt', 'Page live'],
  ['signedUpAt', 'Signed up'],
] as const;

/** The furthest stage someone reached, then each earlier one, with its day. */
export function referredLines(person: ReferredPerson): {
  now: string;
  before: string;
} {
  const kind = person.kind === 'person' ? 'Person' : 'Business';
  const reached = REACHED.flatMap(([key, words]) =>
    person[key] ? [`${words}, ${stageDay(person[key])}`] : [],
  );
  return {
    now: [kind, ...reached.slice(0, 1)].join('. '),
    before: reached.slice(1).join('. '),
  };
}

/** What the lost page says as its heart is squeezed. */
export function squeezeWords(count: number): string {
  if (count < 1) return '';
  if (count === 1) return 'That tickles.';
  return count === 10
    ? '10 squeezes. You have a good heart.'
    : `${count} squeezes`;
}

/** How much of a limit a message uses, said only once it's past four fifths of it. */
export function lengthWords(
  length: number,
  limit: number,
): { words: string; over: boolean } {
  const n = (value: number) => value.toLocaleString('en-NG');
  return {
    words: length > limit * 0.8 ? `${n(length)} of ${n(limit)}.` : '',
    over: length > limit,
  };
}

/** The Lagos calendar day (YYYY-MM-DD) of an instant. */
export const lagosDay = (at: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(at);

/** An update's day: Today, then "18 December", with the year only when it isn't this one. */
export function newsDay(liveOn: string, now: Date): string {
  const today = lagosDay(now);
  if (liveOn === today) return 'Today';
  const full = dayLabel(liveOn);
  const year = ` ${today.slice(0, 4)}`;
  return full.endsWith(year) ? full.slice(0, -year.length) : full;
}
