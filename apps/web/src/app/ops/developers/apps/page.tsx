'use client';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterApps } from './poster-apps';

/**
 * Ops → Developers → Apps (public API step 8, boards A7–A8). Drawn only in the poster design, like
 * the developer dashboard; while the oauth_apps switch is off its reads answer 404 and the
 * Developers tabs leave it out.
 */
export default function DeveloperAppsPage() {
  if (useOpsPosterOn()) return <PosterApps />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Developer apps</h1>
      <EmptyWell title="Only in the new admin design">
        <p>Turn on the dashboard poster switch to review developer apps.</p>
      </EmptyWell>
    </div>
  );
}
