import type { ReactNode } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Money } from '@/components/money';
import { ringSegments } from '@/lib/giving/dashboard-period';

const COPY = GIVING_COPY.dashboard;
const R = 15.915494; // A circle 100 units round, so a dash length is a percentage.

/**
 * Giving by category as a ring and a list (spec §6.5). The ring is decoration for sighted readers:
 * every value is in the list beside it, named in words with its amount, count and share, so
 * nothing is said by colour alone. The largest category is TipMe purple; the rest are tints.
 * `amount` draws each total (the poster's hides with Hide balance); today's page shows it as Money.
 */
export function GivingRing({
  rows,
  amount = (minor) => <Money minor={minor} />,
}: {
  rows: { key: string; name: string; totalMinor: string; count: number }[];
  amount?: (minor: string) => ReactNode;
}) {
  const segments = ringSegments(rows.map((row) => row.totalMinor));
  return (
    <figure className="giving-ring" aria-label={COPY.ringLabel}>
      <svg
        viewBox="0 0 42 42"
        className="giving-ring__art"
        aria-hidden="true"
        focusable="false"
      >
        <circle className="giving-ring__track" cx="21" cy="21" r={R} />
        {segments.map((segment, index) =>
          segment.share > 0 ? (
            <circle
              key={rows[index]?.key ?? index}
              className={`giving-ring__seg giving-ring__seg--${Math.min(index, 5)}`}
              cx="21"
              cy="21"
              r={R}
              strokeDasharray={`${segment.share * 100} ${100 - segment.share * 100}`}
              // Starts at twelve o'clock and runs clockwise.
              strokeDashoffset={25 - segment.start * 100}
            />
          ) : null,
        )}
      </svg>
      <ul className="giving-ring__list">
        {rows.map((row, index) => (
          <li key={row.key}>
            <span
              className={`giving-ring__swatch giving-ring__seg--${Math.min(index, 5)}`}
              aria-hidden="true"
            />
            <span className="giving-ring__name">{row.name}</span>
            <span className="giving-ring__value">
              {amount(row.totalMinor)}
              <small>
                {' · '}
                {COPY.giftCount(row.count)} ·{' '}
                {COPY.share(String(segments[index]?.percent ?? 0))}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
