// The poster Giving home's decisions as pure functions (the Giving board's G1, 15 Dec 2026, on the
// ink scene). Relative imports only: node --test reads this file. Nothing here makes a number up:
// every amount is the overview read's, as today's page shows it.

/** The Giving home's own path. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isGivingHomePath = (pathname: string): boolean =>
  pathname === '/dashboard/giving' || pathname === '/dashboard/giving/';

/** Today's trend bar (overview.tsx trendBars): its value in kobo and its words. */
export type TrendBar = {
  key: string;
  label: string;
  name: string;
  value: number;
  text: string;
};

export type GivingChartBar = {
  key: string;
  /** Under the bar; empty where today's chart leaves the label out. */
  label: string;
  /** What a screen reader hears: the day (or week) and its amount. */
  say: string;
  /** The bar's height against the period's biggest, never under a sliver. */
  scale: number;
  /** The newest bar is lit, as today's chart (`latest`) and the board's newest(). */
  newest: boolean;
  /** Every other label, left out on a phone so the labels never run into each other. */
  wideOnly: boolean;
};

/** Today's trend bars as the poster's bars (the reference's .dp-chart). */
export function givingChartBars(bars: readonly TrendBar[]): GivingChartBar[] {
  const top = Math.max(0, ...bars.map((bar) => bar.value));
  let labelled = 0;
  return bars.map((bar, index) => ({
    wideOnly: bar.label !== '' && labelled++ % 2 === 1,
    key: bar.key,
    label: bar.label,
    say: `${bar.name}: ${bar.text}`,
    scale:
      top > 0
        ? Math.max(0.02, Math.round((bar.value / top) * 1000) / 1000)
        : 0.02,
    newest: index === bars.length - 1,
  }));
}

/** The board's leans for the recent-gift pills, in turn (degrees). */
const LEANS = [-1.2, 0.8, -0.5, 1.1];
export const giftLean = (index: number): number =>
  LEANS[index % LEANS.length] ?? 0;

/** "31 gifts": the coloured words in the sentence under the total. */
export const sayCount = (count: number): string =>
  `${count} ${count === 1 ? 'gift' : 'gifts'}`;

/**
 * The setup section an address names (`#categories` from a quick action, `#verification` from a
 * notice, `#bank` from Get ready), when it is one this person has; else null.
 */
export function setupTarget(
  hash: string,
  ids: readonly string[],
): string | null {
  const raw = hash.replace(/^#/, '');
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return ids.includes(id) ? id : null;
}
