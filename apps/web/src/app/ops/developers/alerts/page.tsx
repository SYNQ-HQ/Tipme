'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterAlerts } from './poster-alerts';

/**
 * Ops → Developers → Leak alerts (public API step 10, board O4). Drawn only in the poster design, like the
 * rest of Developers.
 */
export default function DeveloperAlertsPage() {
  if (useOpsPosterOn()) return <PosterAlerts />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Key-leak alerts</h1>
      <EmptyWell title="Only in the new admin design">
        <p>Turn on the dashboard poster switch to read the key-leak alerts.</p>
      </EmptyWell>
    </div>
  );
}
