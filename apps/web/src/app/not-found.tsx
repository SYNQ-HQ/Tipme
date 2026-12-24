'use client';
import { lazy, Suspense } from 'react';
import { SiteNotFound } from '@/components/site-not-found';
import { usePublicSwitches } from '@/components/public-poster/use-poster-switch-on';

// Each is loaded only once its switch is known to be on (its sheet with it).
const SiteLostPoster = lazy(
  () => import('@/components/public-poster/site-lost-poster'),
);
const SiteLost = lazy(() => import('@/components/site-lost/site-lost'));

/**
 * The site's not-found page. Next prerenders it and other client views draw it too, so it has no
 * server read of its own: the redesigned lost page shows once the web server says the
 * dashboard_redesign switch is on, else the poster 404 (the public pages board's E1.1–E1.2) while
 * the dashboard_poster switch is on; today's screen until then, and whenever both are off or
 * unreadable.
 */
export default function NotFound() {
  const { poster, redesign } = usePublicSwitches();
  if (!poster && !redesign) return <SiteNotFound />;
  return (
    <Suspense fallback={<SiteNotFound />}>
      {redesign ? <SiteLost /> : <SiteLostPoster />}
    </Suspense>
  );
}
