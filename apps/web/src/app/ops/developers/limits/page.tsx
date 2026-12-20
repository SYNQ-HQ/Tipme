'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterLimits } from './poster-limits';

/**
 * Ops → Developers → Limits (public API step 10, board O3). Drawn only in the poster design, like the
 * rest of Developers.
 */
export default function DeveloperLimitsPage() {
  if (useOpsPosterOn()) return <PosterLimits />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Developer limits</h1>
      <EmptyWell title="Only in the new admin design">
        <p>
          Turn on the dashboard poster switch to see and change the developer
          limits.
        </p>
      </EmptyWell>
    </div>
  );
}
