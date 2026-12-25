/** The dot beside a link, with its words for screen readers. */
export function Dot({ words }: { words: string }) {
  return (
    <i className="dr-dot">
      <span className="sr-only"> ({words})</span>
    </i>
  );
}
