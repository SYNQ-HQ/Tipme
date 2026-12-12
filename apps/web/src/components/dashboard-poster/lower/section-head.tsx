/** A section's head on the poster (reference `.sech`): "Your <em>numbers.</em>". */
export function SectionHead({
  id,
  before,
  hl,
}: {
  id: string;
  before: string;
  hl: string;
}) {
  return (
    <h2 id={id} className="dp-sech dp-rl">
      {before} <em>{hl}</em>
    </h2>
  );
}
