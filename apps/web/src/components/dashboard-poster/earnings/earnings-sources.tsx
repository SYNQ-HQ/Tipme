import type { EarningsFigures } from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { Pill } from '../pill';
import { PLAN_HREF } from '@/lib/pro-buy';
import {
  freeProWords,
  proKeptWords,
  sourceShares,
  type TrendUnit,
} from '@/lib/poster-earnings';
import { AmountText } from '../hidden-amount';

/**
 * "Where tips came from" (reference sources()): a bar for each source TipMe can tell apart, as a
 * share of what was kept. Nothing renders when no source has anything kept.
 */
export function EarningsSources({ figures }: { figures: EarningsFigures }) {
  const rows = sourceShares(figures.sources);
  if (rows.length === 0) return null;
  return (
    <section className="dpe-card dp-rv" aria-labelledby="dpe-sources">
      <h2 id="dpe-sources" className="dpe-h2">
        Where tips came from
      </h2>
      <ul className="dpe-sources">
        {rows.map((row) => (
          <li key={row.key}>
            <div className="dpe-sources__row">
              <span>{row.label}</span>
              <span className="dpe-sources__pct">{row.percent}%</span>
            </div>
            <div className="dpe-sources__track" aria-hidden="true">
              <i style={{ width: row.width }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * "Pro kept ₦X more for you" (reference, Pro): the saving from each tip's own recorded fee, so
 * nothing is estimated. Nothing renders when no tip could be counted.
 */
export function ProKeptCard({
  figures,
  unit,
  priceMinor,
}: {
  figures: EarningsFigures;
  unit: TrendUnit | 'all';
  priceMinor: string | null;
}) {
  const kept = figures.proKept;
  if (!kept) return null;
  return (
    <section
      className="dpe-card dpe-prokept dp-rv"
      aria-labelledby="dpe-prokept"
      data-testid="earnings-prokept"
    >
      {kept.basis === 'pro' ? <span className="dpe-protag">Pro</span> : null}
      <h2 id="dpe-prokept" className="dpe-h2">
        <AmountText
          text={
            kept.basis === 'pro'
              ? `Pro kept ${formatNaira(kept.amountMinor)} more for you`
              : `On Pro you’d have kept ${formatNaira(kept.amountMinor)} more`
          }
        />
      </h2>
      {kept.basis === 'pro' ? (
        <p>{proKeptWords(kept, unit === 'all' ? 'year' : unit, priceMinor)}</p>
      ) : (
        <>
          <p>{freeProWords(kept, priceMinor)}</p>
          <Pill tone="purple" href={PLAN_HREF}>
            Go Pro
          </Pill>
        </>
      )}
    </section>
  );
}
