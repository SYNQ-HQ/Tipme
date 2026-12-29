'use client';
import { useEffect } from 'react';
import { leavesPage } from '@/lib/offline-links';

/** With no connection, a tapped link keeps the person on this page and says why. */
export function OfflineLinks({ say }: { say: (words: string) => void }) {
  useEffect(() => {
    // Before the link's own handler: Next leaves a stopped click alone.
    const onClick = (event: MouseEvent) => {
      if (navigator.onLine || !(event.target instanceof Element)) return;
      const link = event.target.closest('a');
      if (
        !link?.href ||
        !leavesPage(
          event,
          {
            href: link.href,
            target: link.target,
            download: link.hasAttribute('download'),
          },
          window.location.href,
        )
      )
        return;
      event.preventDefault();
      say(
        'You’re offline, so that page can’t open. Try again once you’re connected.',
      );
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [say]);
  return null;
}
