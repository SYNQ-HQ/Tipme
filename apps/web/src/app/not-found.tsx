'use client';
import { lazy, Suspense } from 'react';
import { SiteNotFound } from '@/components/site-not-found';
import { usePosterSwitchOn } from '@/components/public-poster/use-poster-switch-on';

// Loaded only once the switch is known to be on (its sheet with it).
const SiteLostPoster = lazy(
  () => import('@/components/public-poster/site-lost-poster'),
);

/**
 * The site's not-found page. Next prerenders it and other client views draw it too, so it has no
 * server read of its own: the poster 404 (the public pages board's E1.1–E1.2) shows once the web
 * server says the dashboard_poster switch is on (usePosterSwitchOn); today's screen until then, and
 * whenever it is off or unreadable.
 */
export default function NotFound() {
  const poster = usePosterSwitchOn();
  if (!poster) return <SiteNotFound />;
  return (
    <Suspense fallback={<SiteNotFound />}>
      <SiteLostPoster />
    </Suspense>
  );
}
