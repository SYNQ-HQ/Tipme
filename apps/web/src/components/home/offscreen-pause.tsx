'use client';
import { useEffect } from 'react';

/**
 * Pauses a section's looping motion while it is off screen (`data-offscreen` on the element with
 * this id; home.css stops the animation). Renders nothing. Without JavaScript, or without the
 * observer, the motion simply keeps running.
 */
export function OffscreenPause({ targetId }: { targetId: string }) {
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) delete target.dataset.offscreen;
      else target.dataset.offscreen = 'true';
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      delete target.dataset.offscreen;
    };
  }, [targetId]);
  return null;
}
