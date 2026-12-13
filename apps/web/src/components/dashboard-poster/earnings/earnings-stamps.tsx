import { Stamp } from '../stamp';

/** One stamp's facts: the label, the figure (already text) and the small line under it. */
export interface StampFact {
  label: string;
  value: string;
  small: string;
}

/** The row of stamps under the chart (reference lstamps): black and white in turn. */
export function EarningsStamps({ facts }: { facts: StampFact[] }) {
  return (
    <div className="dp-stamps dpe-stamps dp-rv" data-testid="earnings-stamps">
      {facts.map((fact) => (
        <Stamp
          key={fact.label}
          label={fact.label}
          value={fact.value}
          change={{ text: fact.small, tone: '' }}
        />
      ))}
    </div>
  );
}
