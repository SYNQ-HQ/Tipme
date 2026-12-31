'use client';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { BusinessWeek } from '@tipme/contracts';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { dayLine, dayWords, weekDays } from '@/lib/business/week-days';
import { Money } from './parts';

/**
 * A business's week in one figure, and each of its days as a bar: press one for its own amount,
 * again for the week's. No bars where the week has no naira to show.
 */
export function WeekByDay({
  week,
  figure,
  line,
}: {
  /** Null: the figure alone. */
  week: BusinessWeek | null;
  figure: ReactNode;
  /** Under it. */
  line: ReactNode;
}) {
  const hidden = useAmountsHidden();
  const [picked, setPicked] = useState<string | null>(null);
  const days = weekDays(week);
  const day = days?.find((one) => one.date === picked);
  const best = days?.reduce((top, one) => (one.scale > top.scale ? one : top));
  return (
    <>
      <div className="dr-days__top" aria-live="polite">
        <p className="dr-biz__total">
          {!day ? (
            figure
          ) : day.minor !== null ? (
            <Money minor={day.minor} />
          ) : day.when === 'today' ? (
            'Today'
          ) : (
            day.weekday
          )}
        </p>
        <p className="dr-quiet">{day ? dayLine(day) : line}</p>
      </div>
      {days && (
        <div className="dr-days" role="group" aria-label="Each day">
          {days.map((one) => (
            <button
              key={one.date}
              type="button"
              aria-pressed={one === day}
              // The word under it first: someone may say it to press it.
              aria-label={dayWords(one, hidden, one.label)}
              data-best={
                (!hidden && one.scale > 0 && one === best) || undefined
              }
              data-ahead={one.when === 'ahead' || undefined}
              onClick={() => setPicked(one === day ? null : one.date)}
            >
              {/* Heights would give hidden amounts away. */}
              <i
                style={
                  { '--p': `${hidden ? 0 : one.scale * 100}%` } as CSSProperties
                }
              />
              {one.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
