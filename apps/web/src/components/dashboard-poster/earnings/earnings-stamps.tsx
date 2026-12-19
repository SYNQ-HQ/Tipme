import { Stamp } from '../stamp';
import { AmountText } from '../hidden-amount';

/** One stamp's facts: the label, the figure (already text) and the small line under it. */
export interface StampFact {
  label: string;
  value: string;
  small: string;
}

/**
 * The row of stamps under the chart (reference lstamps): black and white in turn. Their amounts
 * hide with Hide balance (G2 fix round 1).
 */
export function EarningsStamps({ facts }: { facts: StampFact[] }) {
  return (
    <div className="dp-stamps dpe-stamps dp-rv" data-testid="earnings-stamps">
      {facts.map((fact) => (
        <Stamp
          key={fact.label}
          label={fact.label}
          value={<AmountText text={fact.value} />}
          change={{ text: <AmountText text={fact.small} />, tone: '' }}
        />
      ))}
    </div>
  );
}
