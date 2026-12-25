import type { CSSProperties } from 'react';

export interface ChartBar {
  key: string;
  label: string;
  /** Share of the tallest, 0 to 1. */
  scale: number;
  best: boolean;
}

/**
 * A row of bars with its words for a screen reader. While amounts are hidden the bars lie flat:
 * their heights would give the amounts away. `every`: on a phone only each nth name shows, counted
 * from the last.
 */
export function Chart({
  bars,
  words,
  flat = false,
  every = 1,
}: {
  bars: readonly ChartBar[];
  words: string;
  flat?: boolean;
  every?: number;
}) {
  return (
    <div
      className="dr-chart"
      role="img"
      aria-label={words}
      style={{ '--n': bars.length } as CSSProperties}
    >
      {bars.map((bar, index) => (
        <div
          key={bar.key}
          data-best={(bar.best && !flat) || undefined}
          data-skip={(bars.length - 1 - index) % every !== 0 || undefined}
        >
          <i style={{ height: flat ? 3 : Math.max(3, bar.scale * 88) }} />
          <span>{bar.label}</span>
        </div>
      ))}
    </div>
  );
}
