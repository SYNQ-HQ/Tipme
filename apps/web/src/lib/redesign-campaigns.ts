// The redesigned Campaigns' words and small decisions as pure functions (approved on the review
// board, 24 Dec 2026). node --test reads this file. Every count and amount is
// the API's; under 3 tips it sends neither, so nothing here can guess at them.

import { PRO_CAMPAIGN_LIMIT } from '@tipme/contracts';
import { madeOn, type ResultsLike } from './poster-campaigns.ts';

/** Weeks drawn: as many names as a phone fits. */
const WEEKS = 8;

const grouped = (n: number) => n.toLocaleString('en-NG');

/** One place's three figures; null is said in words by the screen, never shown as 0. */
export const cells = (r: ResultsLike) => ({
  visits: r.visits === null ? null : grouped(r.visits),
  tips: r.tips === null ? null : grouped(r.tips),
  keptMinor: r.receivedNetMinor,
});

export const placesUsed = (used: number, limit: number) =>
  `${used} of ${limit} ${limit === 1 ? 'place' : 'places'} used`;

/** The row in Settings that leads to them: how many are running now. */
export function campaignsLine(
  campaigns: readonly { stoppedAt: string | null }[],
): string {
  if (campaigns.length === 0) return 'None yet';
  const running = campaigns.filter((one) => !one.stoppedAt).length;
  return running === 0 ? 'None running' : `${grouped(running)} running`;
}

/** Why a new campaign can't be made now, or null when it can. */
export function campaignFull(input: {
  used: number;
  limit: number;
  pro: boolean;
}): { title: string; words: string; pro: boolean } | null {
  const { used, limit, pro } = input;
  if (used < limit) return null;
  return pro
    ? {
        title: `All ${limit} places are used`,
        words: 'Stop one to make another.',
        pro: false,
      }
    : {
        title: `Free pages have ${limit} ${limit === 1 ? 'campaign' : 'campaigns'}`,
        words: `Stop it to make another, or get up to ${PRO_CAMPAIGN_LIMIT} with Pro.`,
        pro: true,
      };
}

interface WeekLike {
  /** Monday. */
  from: string;
  tips: number | null;
}
const nameOf = (week: WeekLike) => madeOn(`${week.from}T12:00:00Z`);

/** The last weeks as bars. A week with 1 or 2 tips lies flat: its height would give the count away. */
export function weekBars(weeks: readonly WeekLike[]) {
  const shown = weeks.slice(-WEEKS);
  const most = Math.max(0, ...shown.map((w) => w.tips ?? 0));
  return shown.map((w) => ({
    key: w.from,
    label: nameOf(w),
    scale: most ? (w.tips ?? 0) / most : 0,
    best: most > 0 && w.tips === most,
  }));
}

export const weekWords = (weeks: readonly WeekLike[]) =>
  `Tips each week: ${weeks
    .slice(-WEEKS)
    .map(
      (w) =>
        `week of ${nameOf(w)} ${w.tips === null ? 'fewer than 3' : grouped(w.tips)}`,
    )
    .join(', ')}`;
