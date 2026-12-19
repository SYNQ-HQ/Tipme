import { Tape, type TapeItem } from '../tape';
import { Amount } from '../hidden-amount';

/**
 * The purple tape under the chart. The reference runs it with where tips came from (the figures
 * read gives that: `items`); until they are in, or when they can't be read, it runs with what the
 * person kept this week, this month and so on, the summary's own figures (`facts`).
 */
export function EarningsTape({
  facts,
  items: given,
}: {
  facts?: { id: string; minor: string; words: string }[];
  /** Where tips came from, already made into tape items (the reference's own tape). */
  items?: TapeItem[];
}) {
  const items: TapeItem[] =
    given ??
    (facts ?? []).map((fact) => ({
      id: fact.id,
      content: (
        <>
          <b>
            <Amount minor={fact.minor} />
          </b>{' '}
          {fact.words}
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
