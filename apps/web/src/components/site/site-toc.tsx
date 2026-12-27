/** "On this page": a list beside the text on a computer, a row to swipe on a phone. */
export function SiteToc({
  items,
}: {
  items: readonly { id: string; label: string }[];
}) {
  if (items.length < 2) return null;
  return (
    <nav className="st-toc" aria-label="On this page">
      <ul>
        {items.map(({ id, label }) => (
          <li key={id}>
            <a href={`#${id}`}>{label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
