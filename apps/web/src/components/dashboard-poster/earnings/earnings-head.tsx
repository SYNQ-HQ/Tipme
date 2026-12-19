'use client';
import type { ReactNode } from 'react';
import { Chip } from '../chip';
import { GiantMoney } from '../giant-money';
import { Pill } from '../pill';
import { useAmountsHidden } from '../hidden-amount';

const downIcon = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/**
 * The poster Earnings' head (reference lhd on #/earnings): the chip, "What you've earned.", the
 * giant total, one sentence, then the range switch (Pro) and the CSV. `minor` is null until the
 * total is read; `tips` is what it was kept from.
 */
export function EarningsHead({
  span,
  minor,
  tips,
  range,
  onCsv,
  status,
  after,
  failed,
}: {
  /** "Last 12 weeks", "Last 12 months" or "All time". */
  span: string;
  minor: string | null;
  tips: number | null;
  /** The Weeks / Months switch, for Pro. */
  range?: ReactNode;
  onCsv: () => void;
  status: string;
  /** Under the status line: what TipMe holds for them. */
  after?: ReactNode;
  /** The total could not be read: a dash and a sentence, not a bare ₦. */
  failed?: boolean;
}) {
  const hidden = useAmountsHidden();
  return (
    <section className="dpe-hd" aria-labelledby="dpe-hi">
      <div className="dp-rl">
        <Chip>After TipMe’s fee · Lagos time · {span}</Chip>
      </div>
      <h1 id="dpe-hi" className="dp-hi dp-rl" tabIndex={-1}>
        What you’ve earned.
      </h1>
      <div className="dpe-big dp-rl" data-testid="earnings-total">
        {failed ? (
          <span aria-label="Not available">—</span>
        ) : (
          <GiantMoney minor={minor} hidden={hidden} countUp />
        )}
      </div>
      {failed && (
        <p className="dp-say dp-rl" data-testid="earnings-sentence">
          We couldn’t load this range.
        </p>
      )}
      {tips !== null && (
        <p className="dp-say dp-rl" data-testid="earnings-sentence">
          {tips === 0 ? (
            `Nothing in this range yet.`
          ) : (
            <>
              kept from{' '}
              <em>
                {tips.toLocaleString('en-NG')} {tips === 1 ? 'tip' : 'tips'}
              </em>
              . {span}.
            </>
          )}
        </p>
      )}
      <div className="dpe-acts dp-rl">
        {range}
        <Pill tone="outline" onClick={onCsv}>
          <svg {...downIcon}>
            <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
          </svg>
          Download as CSV
        </Pill>
      </div>
      <p role="status" className="dpe-status">
        {status}
      </p>
      {after}
    </section>
  );
}
