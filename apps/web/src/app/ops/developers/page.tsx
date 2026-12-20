'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterOverview } from './poster-overview';

/**
 * Ops → Developers (public API step 10, board O1). Drawn only in the poster design, like the
 * rest of Developers.
 */
export default function DevelopersOverviewPage() {
  if (useOpsPosterOn()) return <PosterOverview />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Developers</h1>
      <EmptyWell title="Only in the new admin design">
        <p>
          Turn on the dashboard poster switch to see the developer platform.
        </p>
      </EmptyWell>
    </div>
  );
}
