'use client';
import { useParams } from 'next/navigation';
import { EmptyWell } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterAppEarnings } from './poster-app-earnings';

/** Ops → Developers → App fees → one app's App earnings (public API step 9, board F10). */
export default function AppEarningsPage() {
  const { appId } = useParams<{ appId: string }>();
  if (useOpsPosterOn()) return <PosterAppEarnings appId={appId} />;
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>App earnings</h1>
      <EmptyWell title="Only in the new admin design">
        <p>Turn on the dashboard poster switch to see an app’s earnings.</p>
      </EmptyWell>
    </div>
  );
}
