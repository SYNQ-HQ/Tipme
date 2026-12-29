import { useEffect, type RefObject } from 'react';
import { keepClearOfBar } from '@/lib/clear-of-bar';

/**
 * Tells the page how tall the bar at the foot of a phone's screen is (`--tip-bar`, pub-tip.css), so
 * its last lines still clear it, and keeps what has focus out from under it. The tip form measures its own (use-appreciation-form.ts).
 */
export function useBarRoom(bar: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const shown = bar.current;
    if (!shown) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty(
        '--tip-bar',
        `${shown.getBoundingClientRect().height}px`,
      ),
    );
    observer.observe(shown);
    const stopClearing = keepClearOfBar(shown);
    return () => {
      observer.disconnect();
      stopClearing();
      root.style.removeProperty('--tip-bar');
    };
  }, [bar]);
}
