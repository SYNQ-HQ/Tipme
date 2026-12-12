const SLIDE = [0.35, -0.35];
const LETTERS: { c: string; end: number; pp?: boolean }[] = [
  { c: 't', end: 0.28 },
  { c: 'i', end: -0.14 },
  { c: 'p', end: 0.2 },
  { c: 'm', end: -0.24, pp: true },
  { c: 'e', end: 0.12, pp: true },
];

/**
 * The big "tipme" under the footer: two outlined rows that slide sideways and the five letters
 * that settle as the page ends (the driver reads data-slide and data-end). Decorative.
 */
export function Wordmark() {
  return (
    <div className="mega" aria-hidden="true">
      <div className="mrow" data-slide={SLIDE[0]}>
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i}>tipme</span>
        ))}
      </div>
      <div className="mword">
        {LETTERS.map((l) => (
          <span key={l.c} className={l.pp ? 'pp' : undefined} data-end={l.end}>
            {l.c}
          </span>
        ))}
      </div>
      <div className="mrow" data-slide={SLIDE[1]}>
        {Array.from({ length: 4 }, (_, i) => (
          <span key={i}>a little tip goes a long way</span>
        ))}
      </div>
    </div>
  );
}
