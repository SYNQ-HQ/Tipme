'use client';
import { useEffect } from 'react';

/**
 * Makes the FAQ an accordion: one question open at a time. The details share name="faq" (the
 * browser closes the open one by itself); this also does it for browsers that ignore the name.
 * Opening a question is done here, in one go before the next paint: close the open one, open the
 * clicked one, then scroll by however far the clicked question moved, so it stays where the
 * visitor's finger or pointer was (closing a long answer above it would otherwise pull it up the
 * screen). Enter and Space on a summary arrive as the same click. Closing is left to the browser.
 * A question opened some other way (find in page) still closes the rest. Renders nothing.
 */
export function FaqAccordion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('#faq .faq');
    if (!root) return;
    const closeOthers = (keep: HTMLDetailsElement) => {
      root
        .querySelectorAll<HTMLDetailsElement>('details[open]')
        .forEach((d) => {
          if (d !== keep) d.open = false;
        });
    };
    const onClick = (e: MouseEvent) => {
      const summary = (e.target as Element | null)?.closest('summary');
      const item = summary?.parentElement;
      if (!summary || !(item instanceof HTMLDetailsElement) || item.open)
        return;
      if (!root.contains(item)) return;
      e.preventDefault();
      const top = summary.getBoundingClientRect().top;
      closeOthers(item);
      item.open = true;
      const moved = summary.getBoundingClientRect().top - top;
      if (Math.abs(moved) > 0.5)
        window.scrollBy({ top: moved, behavior: 'instant' });
    };
    const onToggle = (e: Event) => {
      const item = e.target;
      if (item instanceof HTMLDetailsElement && item.open) closeOthers(item);
    };
    root.addEventListener('click', onClick);
    // toggle does not bubble: listen in the capture phase.
    root.addEventListener('toggle', onToggle, true);
    return () => {
      root.removeEventListener('click', onClick);
      root.removeEventListener('toggle', onToggle, true);
    };
  }, []);
  return null;
}
