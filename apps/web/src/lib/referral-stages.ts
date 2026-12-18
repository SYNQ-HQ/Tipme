import type { ReferralStage } from '@tipme/contracts';

/*
 * The referral stage filter (owner approved 18 Dec 2026; board F1 Dashboard → Referrals and F2 Ops
 * → Referrals → a referrer). Each referral counts once, under the furthest stage it has reached,
 * so the counts add up to All. The count tiles are different on purpose: they count everyone who
 * reached each stage. Both lists come whole from the API (no paging), so this runs in the browser.
 */

export type StagePick = 'all' | ReferralStage;

/** Short words for the dashboard chips; the full words for Ops's Stage list (the owner's options). */
export const STAGE_PICKS: readonly {
  value: StagePick;
  chip: string;
  full: string;
}[] = [
  { value: 'all', chip: 'All', full: 'All' },
  {
    value: 'signed_up',
    chip: 'Signed up',
    full: 'Signed up, page not live yet',
  },
  { value: 'page_live', chip: 'Page live', full: 'Page live, no tip yet' },
  {
    value: 'first_tip',
    chip: 'First tip',
    full: 'First tip, not qualified yet',
  },
  { value: 'qualified', chip: 'Qualified', full: 'Qualified' },
];

type StageDates = {
  pageLiveAt: string | null;
  firstTipAt: string | null;
  qualifiedAt: string | null;
};

/**
 * Qualified, else first tip, else page live, else signed up: the API's own rule (stageOf in
 * referral-read-models), read from the dates the row shows, so a row always sits under the stage
 * its dates say.
 */
export const furthestStage = (row: StageDates): ReferralStage =>
  row.qualifiedAt
    ? 'qualified'
    : row.firstTipAt
      ? 'first_tip'
      : row.pageLiveAt
        ? 'page_live'
        : 'signed_up';

export function stageCounts(
  rows: readonly StageDates[],
): Record<StagePick, number> {
  const counts = {
    all: rows.length,
    signed_up: 0,
    page_live: 0,
    first_tip: 0,
    qualified: 0,
  };
  for (const row of rows) counts[furthestStage(row)] += 1;
  return counts;
}

/** The rows at the picked stage, in the order given (the server's: newest first). */
export const withStage = <Row extends StageDates>(
  rows: readonly Row[],
  pick: StagePick,
): readonly Row[] =>
  pick === 'all' ? rows : rows.filter((row) => furthestStage(row) === pick);

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The dashboard line under the chips: what the pick means. */
export function peopleSay(pick: StagePick, n: number): string {
  switch (pick) {
    case 'all':
      return `All ${n} people, newest first. Each shows once, under the furthest stage they’ve reached.`;
    case 'signed_up':
      return `${people(n)} signed up. Their page isn’t live yet.`;
    case 'page_live':
      return `${n} ${n === 1 ? 'person has' : 'people have'} a live page. No tip yet.`;
    case 'first_tip':
      return `${people(n)} got their first tip. Not qualified yet.`;
    case 'qualified':
      return `${people(n)} reached the tipping milestone.`;
  }
}

/** Who would show under a stage nobody has reached yet. */
export function peopleNone(pick: ReferralStage): string {
  switch (pick) {
    case 'signed_up':
      return 'People who signed up but whose page isn’t live yet show here.';
    case 'page_live':
      return 'People whose page is live but who haven’t had a tip yet show here.';
    case 'first_tip':
      return 'People who got their first tip but haven’t qualified yet show here.';
    case 'qualified':
      return 'People who reach the tipping milestone show here.';
  }
}

/** The Ops line above a referrer's table. */
export function opsStageSay(
  pick: StagePick,
  shown: number,
  all: number,
): string {
  if (pick === 'all')
    return `All ${all} ${all === 1 ? 'referral' : 'referrals'}, newest first.`;
  const words = STAGE_PICKS.find((p) => p.value === pick)?.full ?? '';
  return `Showing ${shown} of ${all} · ${words}.`;
}
