'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import type { chartBars } from '@/lib/poster-reports';
import { Amount, useAmountsHidden } from '../hidden-amount';

type Bar = ReturnType<typeof chartBars>[number];

/**
 * The reference's bars() for a report (the Home Bars' markup and classes, .dp-chart): bars grow from
 * a sliver, the best in purple. With `amounts`, each bar is a button whose amount shows above it on
 * hover, focus or tap. Without (the tip list's sums don't match the stored report), the bars still
 * draw their shape but say no amount, so nothing printed can disagree with the report.
 */
export function ReportBars({
  bars,
  label,
  amounts,
  tall = false,
}: {
  bars: Bar[];
  label: string;
  amounts: boolean;
  tall?: boolean;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const hidden = useAmountsHidden();
  const [grown, setGrown] = useState(false);
  const [on, setOn] = useState<{ index: number; left: number } | null>(null);
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setGrown(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const show = (index: number, column: HTMLElement) => {
    const box = chart.current?.getBoundingClientRect();
    const col = column.getBoundingClientRect();
    if (!box) return;
    const middle = col.left - box.left + col.width / 2;
    setOn({ index, left: Math.min(Math.max(middle, 50), box.width - 50) });
  };
  const shown = amounts && on ? bars[on.index] : undefined;
  const className = `dp-chart${tall ? ' dpr-tall' : ''}${grown ? '' : ' dp-pre'}`;
  const bar = (b: Bar, index: number) => (
    <i
      className="dp-bar"
      style={
        {
          '--s': b.scale.toFixed(3),
          transitionDelay: `${(index * 0.04).toFixed(2)}s`,
        } as CSSProperties
      }
    />
  );
  if (!amounts)
    return (
      <div ref={chart} className={className} role="img" aria-label={label}>
        {bars.map((b, index) => (
          <div
            key={`${b.label}-${index}`}
            className={`dp-col dpr-still${b.best ? ' dp-hi' : ''}`}
          >
            {bar(b, index)}
            <span>{b.label}</span>
          </div>
        ))}
      </div>
    );
  return (
    <div
      ref={chart}
      className={className}
      role="group"
      aria-label={label}
      onMouseLeave={() => setOn(null)}
    >
      <div
        className={`dp-tip${shown ? ' dp-on' : ''}`}
        style={on ? { left: on.left } : undefined}
        aria-hidden="true"
      >
        {shown ? <Amount minor={shown.minor} /> : null}
      </div>
      {bars.map((b, index) => (
        <button
          type="button"
          key={`${b.label}-${index}`}
          className={`dp-col${b.best ? ' dp-hi' : ''}${on?.index === index ? ' dp-on' : ''}`}
          aria-label={`${b.label}: ${hidden ? 'amount hidden' : formatNaira(b.minor)}`}
          onMouseEnter={(event) => show(index, event.currentTarget)}
          onFocus={(event) => show(index, event.currentTarget)}
          onClick={(event) => show(index, event.currentTarget)}
        >
          {bar(b, index)}
          <span>{b.label}</span>
        </button>
      ))}
    </div>
  );
}
