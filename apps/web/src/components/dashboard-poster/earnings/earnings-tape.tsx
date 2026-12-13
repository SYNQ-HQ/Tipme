import { formatNaira } from '@/lib/demo-amount';
import { Tape, type TapeItem } from '../tape';

/**
 * The purple tape under the chart. The reference runs it with where tips came from, which today's
 * API does not give; it runs here with what the person kept this week, this month and so on, the
 * summary's own figures.
 */
export function EarningsTape({
  facts,
}: {
  facts: { id: string; minor: string; words: string }[];
}) {
  const items: TapeItem[] = facts.map((fact) => ({
    id: fact.id,
    content: (
      <>
        <b>{formatNaira(fact.minor)}</b> {fact.words}
      </>
    ),
  }));
  if (items.length === 0) return null;
  return (
    <div className="dpe-tapegap">
      <Tape items={items} tone="black" angle={-2.2} />
    </div>
  );
}
