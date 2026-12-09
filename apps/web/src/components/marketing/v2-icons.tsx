/** Small marks shared by the pages in the marketing design system (marketing-v2.css). */

/** A trailing arrow: inside a button it slides 3px on hover (tm-button__arrow). */
export function Arrow() {
  return (
    <span className="tm-button__arrow" aria-hidden="true">
      →
    </span>
  );
}

/** A tick in the brand purple (the hero's three promises). */
export function Tick() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M3 8.5l3 3 7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
