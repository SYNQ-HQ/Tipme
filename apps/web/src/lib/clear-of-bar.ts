/** Room left between the bar and what has focus, so its focus ring shows too. */
const GAP = 8;

interface Edges {
  top: number;
  bottom: number;
}

/**
 * How far to scroll so the bar fixed to the foot of a phone's screen stops covering a control: 0
 * when it already clears it, and never so far that the control's own top leaves the screen.
 */
export function scrollClearOfBar(control: Edges, bar: Edges): number {
  const covered = control.bottom + GAP - bar.top;
  if (covered <= 0 || control.top >= bar.bottom) return 0;
  return Math.max(0, Math.min(covered, control.top));
}

/** What has to show when a control has focus: a tick box's whole line of words, not its box alone. */
export const barMustClear = (control: Element): Element =>
  control.closest('label') ?? control;

/**
 * Keeps what has focus out from under the bar. The page's scroll padding does this in other
 * browsers; Safari ignores it when focus moves, so a tick box reached with the keyboard could sit
 * behind the Tip button. Answers with the clean-up.
 */
export function keepClearOfBar(bar: Element): () => void {
  let frame = 0;
  const focused = (event: FocusEvent) => {
    const control = event.target;
    if (!(control instanceof Element) || bar.contains(control)) return;
    cancelAnimationFrame(frame);
    // Next frame: the browser's own scroll to the control comes after this event.
    frame = requestAnimationFrame(() => {
      // Not for a tap: the page must not move under a finger.
      if (!control.matches(':focus-visible')) return;
      const style = getComputedStyle(bar);
      if (style.position !== 'fixed' || style.visibility === 'hidden') return;
      const by = scrollClearOfBar(
        barMustClear(control).getBoundingClientRect(),
        bar.getBoundingClientRect(),
      );
      if (by) window.scrollBy({ top: by, behavior: 'instant' });
    });
  };
  document.addEventListener('focusin', focused);
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener('focusin', focused);
  };
}
