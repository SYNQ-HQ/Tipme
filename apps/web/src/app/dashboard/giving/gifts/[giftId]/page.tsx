import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { GivingGiftView } from './gift-view';

export const metadata: Metadata = { title: GIVING_COPY.dashboard.gift.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

export default function GivingGiftPage() {
  return (
    <Suspense>
      <GivingGiftView />
    </Suspense>
  );
}
