'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterKeys } from './poster-keys';

/**
 * Ops → Developers → Key lookup (public API step 10, board O2). Drawn only in the poster design, like the
 * rest of Developers.
 */
export default function DeveloperKeysPage() {
  if (useOpsPosterOn()) return <PosterKeys />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Key lookup</h1>
      <EmptyWell title="Only in the new admin design">
        <p>Turn on the dashboard poster switch to look up an API key.</p>
      </EmptyWell>
    </div>
  );
}
