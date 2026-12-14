/**
 * Today's report facts the reference has no place for (the week's moments, the most frequent
 * supporter; the month's busiest weekday), kept on a black block so no real data is dropped. The
 * private line says only the person sees it, in today's words. Nothing when there are none.
 */
export function ReportFacts({
  facts,
  privateLine,
}: {
  facts: { key: string; text: string }[];
  privateLine: string | null;
}) {
  if (facts.length === 0 && !privateLine) return null;
  return (
    <div className="dp-block dpr-facts dp-rv" data-testid="report-facts">
      {facts.length > 0 && (
        <ul>
          {facts.map((fact) => (
            <li key={fact.key}>{fact.text}</li>
          ))}
        </ul>
      )}
      {privateLine && (
        <div className="dpr-private">
          <p>{privateLine}</p>
          <p className="dpr-hint">
            Only you can see this. It never appears on anything you share.
          </p>
        </div>
      )}
    </div>
  );
}
