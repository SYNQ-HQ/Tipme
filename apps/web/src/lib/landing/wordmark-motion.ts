// The big "tipme" band (components/landing/wordmark.tsx): its outlined rows slide sideways and its
// five letters settle as the page ends. One formula for every page that shows it: the landing's
// driver (landing-driver.tsx) and the poster dashboard's footer (dashboard-poster/lower/
// poster-footer.tsx) both paint it from here. Relative imports only: node --test reads this file.

/**
 * How far the page still has to scroll, at most one screen: the band's motion runs over the last
 * screen. Still (motion reduced, or lite on the dashboard) is always 0, the settled end.
 */
export function wordmarkRemaining(p: {
  still: boolean;
  vh: number;
  scrollHeight: number;
  scrollY: number;
}): number {
  if (p.still) return 0;
  return Math.min(p.vh, Math.max(0, p.scrollHeight - p.vh - p.scrollY));
}

/** A row's sideways offset in px for its data-slide. */
export function slideOffset(
  rem: number,
  vh: number,
  vw: number,
  slide: number,
): number {
  return -(rem / vh) * slide * vw * 0.5 + 0;
}

/** A letter's drop in px for its data-end. */
export function endOffset(rem: number, end: number): number {
  return rem * end + 0;
}

/** Paints the band's rows and letters (elements carrying data-slide and data-end). */
export function paintWordmark(
  slides: readonly HTMLElement[],
  ends: readonly HTMLElement[],
  rem: number,
  vh: number,
  vw: number,
): void {
  for (const e of slides)
    e.style.translate = `${slideOffset(rem, vh, vw, Number(e.dataset.slide)).toFixed(1)}px 0`;
  for (const e of ends)
    e.style.translate = `0 ${endOffset(rem, Number(e.dataset.end)).toFixed(1)}px`;
}
