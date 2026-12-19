'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import type { DayBar } from '@/lib/poster-home-lower';
import { AmountText, maskAmounts, useAmountsHidden } from '../hidden-amount';

const withSub = (bar: DayBar) =>
  bar.text ??
  (bar.sub ? `${formatNaira(bar.minor)} · ${bar.sub}` : formatNaira(bar.minor));

/**
 * The reference's bars() (COMPONENTS §16): one button per day, growing from a sliver 40 ms apart
 * as the chart arrives (no growth with reduced motion: the CSS drops the transition), the best day
 * in purple, and the amount in a tip above the bar on hover, focus or tap.
 *
 * The reference marks the chart role="img"; here it is a labelled group, because an image's
 * children are hidden from screen readers and these bars are buttons.
 */
export function Bars({
  bars,
  label,
  className,
}: {
  bars: DayBar[];
  label: string;
  /** Extra classes on the chart: Earnings' tall one. */
  className?: string;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const [grown, setGrown] = useState(false);
  const [on, setOn] = useState<{ index: number; left: number } | null>(null);
  useEffect(() => {
    // Two frames, as the reference: the sliver paints first, then the bars grow to their height.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setGrown(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    // A chart that scrolls sideways (Earnings on a phone) opens on its latest column; no-op otherwise.
    const el = chart.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const show = (index: number, column: HTMLElement) => {
    const el = chart.current;
    const box = el?.getBoundingClientRect();
    const col = column.getBoundingClientRect();
    if (!el || !box) return;
    // The tip sits in the chart's scrolled content, so the scroll offset counts.
    const middle = col.left - box.left + el.scrollLeft + col.width / 2;
    setOn({
      index,
      left: Math.min(Math.max(middle, 50), el.scrollWidth - 50),
    });
  };
  const shown = on ? bars[on.index] : undefined;
  // Hide balance: the tip's amount is the stand-in, and the names say it is hidden.
  const hidden = useAmountsHidden();
  const say = (text: string) => (hidden ? maskAmounts(text) : text);
  return (
    <div
      ref={chart}
      className={`dp-chart${grown ? '' : ' dp-pre'}${bars.length > 8 ? ' dp-many' : ''}${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={label}
      onMouseLeave={() => setOn(null)}
    >
      <div
        className={`dp-tip${shown ? ' dp-on' : ''}`}
        style={on ? { left: on.left } : undefined}
        aria-hidden="true"
      >
        {shown ? <AmountText text={withSub(shown)} /> : null}
      </div>
      {bars.map((bar, index) => (
        <button
          type="button"
          key={`${bar.label}-${index}`}
          className={`dp-col${bar.best ? ' dp-hi' : ''}${on?.index === index ? ' dp-on' : ''}`}
          aria-label={say(`${bar.name ?? bar.label}: ${withSub(bar)}`)}
          onMouseEnter={(event) => show(index, event.currentTarget)}
          onFocus={(event) => show(index, event.currentTarget)}
          onClick={(event) => show(index, event.currentTarget)}
        >
          <i
            className="dp-bar"
            style={
              {
                '--s': bar.scale.toFixed(3),
                transitionDelay: `${(index * 0.04).toFixed(2)}s`,
              } as CSSProperties
            }
          />
          <span>{bar.label}</span>
        </button>
      ))}
    </div>
  );
}
