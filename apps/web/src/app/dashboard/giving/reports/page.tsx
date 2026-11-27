import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { GivingReportsView } from './reports-view';

export const metadata: Metadata = {
  title: GIVING_COPY.dashboard.reports.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

export default function GivingReportsPage() {
  return (
    <Suspense>
      <GivingReportsView />
    </Suspense>
  );
}
