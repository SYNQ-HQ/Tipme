'use client';
import Link from 'next/link';
import { Card } from '@tipme/ui';
import { OPS_CATALOGUE, type OpsPermission } from '@tipme/contracts';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { can, useOpsAccess } from '@/lib/ops-client';
import { PosterAccess } from './poster-access';

/** Everyone's own access; the people and roles behind it are for those who manage staff. */
export default function StaffPage() {
  // The dashboard_poster switch on: the poster Your access (plan 2026-12-14-ops-poster-staff),
  // from the same read.
  if (useOpsPosterOn()) return <PosterAccess />;
  return <TodaysAccess />;
}

function TodaysAccess() {
  const access = useOpsAccess();
  return (
    <section className="dashboard-section ops-page-body">
      <h1>Your access</h1>
      {can(access, 'staff.manage') && (
        <p>
          <Link href="/ops/staff/people">People</Link> ·{' '}
          <Link href="/ops/staff/roles">Roles</Link> ·{' '}
          <Link href="/ops/approvals">Approvals</Link>
        </p>
      )}
      <Card className="settings-section">
        <h2>Your role: {access.role === 'owner' ? 'Owner' : access.role}</h2>
        <ul className="ops-permissions">
          {access.permissions.map((permission) => (
            <li key={permission}>
              <code>{permission}</code>
              <span className="tm-hint">
                {OPS_CATALOGUE[permission as OpsPermission]?.description ?? ''}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
