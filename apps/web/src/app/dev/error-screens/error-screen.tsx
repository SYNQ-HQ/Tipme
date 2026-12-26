'use client';
import { lazy, Suspense } from 'react';

// Each brings its own sheet, so only the one asked for is loaded, as on the real error screens.
const BrokePoster = lazy(
  () => import('@/components/public-poster/broke-poster'),
);
const Broke = lazy(() => import('@/components/pub/broke'));

/** One error screen, in the poster or the redesign; Try again does nothing here. */
export function ErrorScreen({
  kind,
  redesign,
}: {
  kind: 'person' | 'global';
  redesign: boolean;
}) {
  const Screen = redesign ? Broke : BrokePoster;
  return (
    <Suspense>
      <Screen kind={kind} reset={() => undefined} />
    </Suspense>
  );
}
