'use client';
import type { EarningsTrend } from '@tipme/contracts';
import type { Panel } from '@/components/dashboard/use-panel';
import type { DayBar } from '@/lib/poster-home-lower';
import {
  rangeWords,
  tipsWord,
  trendBars,
  type TrendUnit,
} from '@/lib/poster-earnings';
import { Pill } from '../pill';
import { Bars } from '../lower/bars';

/** The chart's bars as the shared Bars draws them: the amount, and the tip count beside it. */
export function chartBars(
  data: EarningsTrend | null,
  unit: TrendUnit,
): DayBar[] | null {
  if (!data || data.unit !== unit) return null;
  return trendBars(data.points, unit).map((bar) => ({
    label: bar.label,
    name: bar.name,
    minor: bar.minor,
    scale: bar.scale,
    best: bar.best,
    sub: tipsWord(bar.tips),
  }));
}

/**
 * The coin-stack chart in its black block (reference #eBody, bars() with tall): the last 12 weeks
 * or months, as the trend read gives them.
 */
export function EarningsChart({
  trend,
  unit,
}: {
  trend: Panel<EarningsTrend>;
  unit: TrendUnit;
}) {
  const bars = chartBars(trend.data, unit);
  return (
    <div className="dpe-card dpe-chartcard dp-rv">
      {bars ? (
        <Bars
          key={unit}
          bars={bars}
          className="dpe-tall"
          label={`Earnings, ${rangeWords(unit)}`}
        />
      ) : trend.error === 'load' ? (
        <div className="dpe-retry">
          <p>We couldn’t load the chart.</p>
          <Pill tone="white" onClick={() => void trend.reload()}>
            Try again
          </Pill>
        </div>
      ) : (
        <div
          className="dpe-wait"
          role="status"
          aria-label="Loading the chart"
          aria-busy="true"
        />
      )}
    </div>
  );
}
