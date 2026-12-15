// The poster Campaigns' decisions as pure functions (the reference's #/campaigns). Relative imports
// only: node --test reads this file. Every count and amount is the API's; nothing is made up here.

export interface ResultsLike {
  visits: number | null;
  tips: number | null;
  receivedNetMinor: string | null;
}
export interface RowLike extends ResultsLike {
  id: string;
  name: string;
  createdAt: string;
  stoppedAt: string | null;
}
export interface ListLike {
  limit: number;
  campaigns: RowLike[];
  pageLink: ResultsLike;
}

const SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
/** "12 Oct" in Lagos time. */
export function madeOn(iso: string): string {
  const local = new Date(Date.parse(iso) + 3_600_000);
  return `${local.getUTCDate()} ${SHORT[local.getUTCMonth()] ?? ''}`;
}

/** The chip over the heading (reference: "Last 30 days · 3 of 20 places used"). */
export const placesChip = (used: number, limit: number) =>
  `Last 30 days · ${used} of ${limit} places used`;

/**
 * Visits in the last 30 days over every row and the page link (the reference's giant number).
 * Null when no row is counted yet: never a 0 the API did not give.
 */
export function totalVisits(list: ListLike): number | null {
  let total: number | null = null;
  for (const r of [...list.campaigns, list.pageLink])
    if (r.visits !== null) total = (total ?? 0) + r.visits;
  return total;
}

/**
 * One row's three result cells in words. Under 3 tips the API sends neither the count nor the
 * amount: both cells say "Fewer than 3" (the reference), so no single supporter can be picked out.
 */
export function resultWords(r: ResultsLike): {
  visits: string;
  tips: string;
  receivedMinor: string | null;
  few: boolean;
} {
  const few = r.tips === null || r.receivedNetMinor === null;
  return {
    visits: r.visits === null ? 'Not counted yet' : String(r.visits),
    tips: r.tips === null ? 'Fewer than 3' : String(r.tips),
    receivedMinor: r.receivedNetMinor,
    few,
  };
}

/** The small line under a campaign's name. */
export function rowSub(c: { createdAt: string; stoppedAt: string | null }) {
  return `Made ${madeOn(c.createdAt)}${
    c.stoppedAt ? ` · Stopped ${madeOn(c.stoppedAt)}` : ''
  }`;
}

/** The places on the purple tape: the page link, then each running campaign, with its visits. */
export function tapeItems(
  list: ListLike,
): { id: string; name: string; visits: number | null }[] {
  return [
    { id: 'page', name: 'Your page link', visits: list.pageLink.visits },
    ...list.campaigns
      .filter((c) => !c.stoppedAt)
      .map((c) => ({ id: c.id, name: c.name, visits: c.visits })),
  ];
}

export type CampaignsPhase = 'failed' | 'loading' | 'list';

/** Which part shows: a failed first read, no read yet, or the list (kept on screen over a failed refresh). */
export function campaignsPhase(input: {
  failed: boolean;
  list: unknown | null;
}): CampaignsPhase {
  if (input.list) return 'list';
  return input.failed ? 'failed' : 'loading';
}

/** Why a new campaign cannot be made now: today's words. */
export const fullReason = (limit: number) =>
  limit === 1
    ? 'Free pages have 1 campaign. Stop it to make another, or get up to 20 with TipMe Pro.'
    : 'You’ve used all your campaigns. Stop one to make another.';
