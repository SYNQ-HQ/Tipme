import { REFERRAL_STAGES, type ReferralStage } from '@tipme/contracts';

/*
 * The referral stage filter (owner approved 18 Dec 2026; board F1 Dashboard → Referrals and F2 Ops
 * → Referrals → a referrer). Each referral counts once, under the furthest stage it has reached,
 * so the counts add up to All. The count tiles are different on purpose: they count everyone who
 * reached each stage. That stage is the API's (`stage` on every row, from stageOf in
 * referral-read-models): it is never worked out again here. Both lists come whole from the API (no
 * paging), so the counting and filtering run in the browser.
 */

export type StagePick = 'all' | ReferralStage;

const WORDS: Record<StagePick, { chip: string; full: string }> = {
  all: { chip: 'All', full: 'All' },
  signed_up: { chip: 'Signed up', full: 'Signed up, page not live yet' },
  page_live: { chip: 'Page live', full: 'Page live, no tip yet' },
  first_tip: { chip: 'First tip', full: 'First tip, not qualified yet' },
  qualified: { chip: 'Qualified', full: 'Qualified' },
};

/**
 * All, then the stages in the contract's order. Short words for the dashboard chips; the full words
 * for Ops's Stage list (the owner's options).
 */
export const STAGE_PICKS: readonly {
  value: StagePick;
  chip: string;
  full: string;
}[] = (['all', ...REFERRAL_STAGES] as const).map((value) => ({
  value,
  ...WORDS[value],
}));

type Staged = { stage: ReferralStage };

export function stageCounts(
  rows: readonly Staged[],
): Record<StagePick, number> {
  const counts = {
    all: rows.length,
    signed_up: 0,
    page_live: 0,
    first_tip: 0,
    qualified: 0,
  };
  for (const row of rows) counts[row.stage] += 1;
  return counts;
}

/** The rows at the picked stage, in the order given (the server's: newest first). */
export const withStage = <Row extends Staged>(
  rows: readonly Row[],
  pick: StagePick,
): readonly Row[] =>
  pick === 'all' ? rows : rows.filter((row) => row.stage === pick);

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The dashboard line under the chips: what the pick means. */
export function peopleSay(pick: StagePick, n: number): string {
  switch (pick) {
    case 'all':
      return `All ${people(n)}, newest first. Each shows once, under the furthest stage they’ve reached.`;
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
  return `Showing ${shown} of ${all} · ${WORDS[pick].full}.`;
}

/** The four counts, each with what it means. */
export const REFERRAL_COUNTS = [
  ['signedUp', 'Signed up', 'Made a TipMe account'],
  ['pageLive', 'Page live', 'Their page or business went live'],
  ['firstTip', 'First tip', 'Got their first tip'],
  ['qualified', 'Qualified', 'Reached the tipping milestone'],
] as const;
