'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterAppFees } from './poster-app-fees';

/**
 * Ops → Developers → App fees (public API step 9, board F8). Drawn only in the poster design, like the
 * rest of Developers.
 */
export default function AppFeesPage() {
  if (useOpsPosterOn()) return <PosterAppFees />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>App fees</h1>
      <EmptyWell title="Only in the new admin design">
        <p>
          Turn on the dashboard poster switch to see and set the app fee cap.
        </p>
      </EmptyWell>
    </div>
  );
}
