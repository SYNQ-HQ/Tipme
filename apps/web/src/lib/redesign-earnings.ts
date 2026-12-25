// The redesigned Earnings' words and choices as pure functions (approved on the review board, 24 Dec
// 2026). Every figure is the API's; the sums and names of weeks and months are poster-earnings.ts's.
// Relative imports only: node --test reads this file.
import type { DashboardSummary, EarningsPeriodView } from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import {
  bestPoint,
  bpsPercent,
  previousWords,
  tipsWord,
  trendBars,
  type TrendPointLike,
  type TrendUnit,
} from './poster-earnings.ts';
import { whenAt } from './redesign-withdraw.ts';

const SPAN = {
  week: 'the last 12 weeks',
  month: 'the last 12 months',
  year: 'the years',
} as const;

/** "24 tips", with commas from 1,000. */
export const tipCount = (n: number): string =>
  tipsWord(n).replace(String(n), n.toLocaleString('en-NG'));

/** Under the big number: how many tips it was kept from, and when. */
export function earnedFrom(
  unit: TrendUnit,
  points: readonly TrendPointLike[],
  tips: number,
): string {
  if (tips === 0) return 'Nothing in this range yet.';
  const first = points[0]?.from.slice(0, 4) ?? '';
  const when =
    unit === 'year'
      ? `${points.length > 1 ? 'since' : 'in'} ${first}`
      : `in ${SPAN[unit]}`;
  return `You kept this from ${tipCount(tips)} ${when}, after TipMe’s fee`;
}

/** The week, month or year that kept most, named as under its bar. */
export function bestTile(
  unit: TrendUnit,
  points: readonly TrendPointLike[],
): { label: string; value: string; minor: string | null } {
  const best = bestPoint(points);
  const label = `Best ${unit}`;
  if (!best) return { label, value: 'None yet', minor: null };
  return {
    label,
    value: best.point.complete
      ? (trendBars(points, unit)[best.index]?.label ?? '')
      : `This ${unit}`,
    minor: best.point.netMinor,
  };
}

/** The chart in words, for a screen reader: every bar, or that the amounts are hidden. */
export function chartWords(
  unit: TrendUnit,
  points: readonly TrendPointLike[],
  hidden: boolean,
): string {
  const bars = trendBars(points, unit)
    .map((bar) => `${bar.name} ${formatNaira(bar.minor)}`)
    .join(', ');
  return `What you kept over ${SPAN[unit]}. ${hidden ? 'Amounts hidden' : bars}`;
}

/** The fee tile's label, with the share really taken: tips from before a plan change paid its rate. */
export function feeLabel(grossMinor: string, feesMinor: string): string {
  const gross = BigInt(grossMinor);
  if (gross <= BigInt(0)) return 'TipMe’s fee';
  const percent =
    (BigInt(feesMinor) * BigInt(200) + gross) / (gross * BigInt(2));
  return `TipMe’s fee, ${percent.toString()}%`;
}

/** After a count: "in October", "the week before", "on the same days before". */
export function whenBefore(view: Parameters<typeof previousWords>[0]): string {
  const join = !view.complete ? 'on ' : view.period === 'week' ? '' : 'in ';
  return `${join}${previousWords(view)}`;
}

/** What was kept, against the period before it. */
export function periodChange(
  view: Pick<
    EarningsPeriodView,
    'period' | 'from' | 'complete' | 'netMinor' | 'changePct'
  > & { previous: { from: string; netMinor: string; tips: number } },
): string | null {
  const before = previousWords(view);
  if (view.changePct === null) {
    if (view.previous.tips > 0) return null;
    return `Nothing ${whenBefore(view)}`;
  }
  const was = `${before} (${formatNaira(view.previous.netMinor)})`;
  if (view.changePct === 0)
    return `${view.netMinor === view.previous.netMinor ? 'The same as' : 'About the same as'} ${was}`;
  return `${view.changePct > 0 ? 'Up' : 'Down'} ${Math.abs(view.changePct)}% on ${was}`;
}

/** Whether the answer on hand is the period asked for: an older one never stands in for it. */
export function periodShown(
  view: Pick<EarningsPeriodView, 'period' | 'from' | 'to' | 'complete'> | null,
  period: EarningsPeriodView['period'],
  at: string | null,
): boolean {
  if (!view || view.period !== period) return false;
  return at === null ? !view.complete : view.from <= at && at <= view.to;
}

/** The API gives facts from this many tips up (packages/domain earnings.ts). */
export const FACTS_FROM = 10;

/** The period's plain facts. The best day has its own row, so its sentence isn't said twice. */
export function periodFacts(view: Pick<EarningsPeriodView, 'notes' | 'tips'>): {
  facts: string[];
  optIn: boolean;
  more: boolean;
} {
  const facts = view.notes.filter(
    (note) => !note.startsWith('Most of your tips came on'),
  );
  return {
    facts,
    optIn: facts.some((note) => note.includes('more than once')),
    more: view.tips > 0 && view.tips < FACTS_FROM,
  };
}

export interface HeldNotice {
  id: 'arriving' | 'kept' | 'refund';
  minor: string;
  /** Said after the amount. */
  title: string;
  body: string;
}

/** Money counted on this page that can't be withdrawn yet (You collect), and why. */
export function heldNotices(
  summary: Pick<
    DashboardSummary,
    'keptMinor' | 'onItsWayMinor' | 'refundHeldMinor' | 'arrivingReadyAt'
  >,
): HeldNotice[] {
  const list: HeldNotice[] = [];
  const title = 'isn’t ready to withdraw yet';
  if (summary.onItsWayMinor !== '0')
    list.push({
      id: 'arriving',
      minor: summary.onItsWayMinor,
      title,
      body: summary.arrivingReadyAt
        ? `It’s counted here, and will be ready by ${whenAt(summary.arrivingReadyAt)}.`
        : 'It’s counted here. Withdraw shows it as soon as it’s ready.',
    });
  if (summary.keptMinor !== '0')
    list.push({
      id: 'kept',
      minor: summary.keptMinor,
      title,
      body: 'It’s counted here, and kept for you until you add your bank account.',
    });
  if (summary.refundHeldMinor !== '0')
    list.push({
      id: 'refund',
      minor: summary.refundHeldMinor,
      title: 'is on hold',
      body: 'A tip is being refunded. This is kept aside until that is settled.',
    });
  return list;
}

interface Rates {
  freeBps: number;
  proBps: number;
}

/** Under "Pro kept ₦X more for you". */
export function proKeptLine(
  rates: Rates,
  unit: TrendUnit,
  priceMinor: string | null,
): string {
  const price = priceMinor ? ` Pro is ${formatNaira(priceMinor)} a month.` : '';
  return `Over ${SPAN[unit]}. Pro takes ${bpsPercent(rates.proBps)}% and Free takes ${bpsPercent(rates.freeBps)}%.${price}`;
}

/** Under "On Pro you’d have kept ₦X more". */
export function freeProLine(rates: Rates, priceMinor: string | null): string {
  const price = priceMinor ? ` ${formatNaira(priceMinor)} a month.` : '';
  return `Pro takes ${bpsPercent(rates.proBps)}% instead of ${bpsPercent(rates.freeBps)}%, and shows your best day and what changed each month.${price}`;
}
