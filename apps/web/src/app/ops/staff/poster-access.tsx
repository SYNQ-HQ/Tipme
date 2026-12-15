'use client';
import Link from 'next/link';
import { OPS_CATALOGUE, type OpsPermission } from '@tipme/contracts';
import { Tape } from '@/components/dashboard-poster';
import {
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess } from '@/lib/ops-client';
import { accessHead, accessRows } from '@/lib/ops-poster';

// The admin Your access in the poster style (plan 2026-12-14-ops-poster-staff; reference/
// admin.html OT.access). Presentation only: today's role and permissions from the shell's own
// read, and today's links to People, Roles and Approvals for those who manage staff.

const HI = 'Your role:';

const describe = (permission: string) =>
  OPS_CATALOGUE[permission as OpsPermission]?.description ?? '';

export function PosterAccess() {
  const access = useOpsAccess();
  const head = accessHead(access.role);
  const rows = accessRows(access.permissions, describe);
  return (
    <div className="dp ops-now ops-platform-poster ops-staff-poster">
      <PosterHead
        title="Your access"
        chip="Your access"
        hi={HI}
        big={
          <div
            className={`ops-word dp-rl${head.word.length > 10 ? ' ops-word-long' : ''}`}
          >
            {head.word}
          </div>
        }
        say={head.say}
        sticker={{ kind: 'bell', tilt: -10 }}
      />
      <Tape
        items={rows.map((row) => ({
          id: row.permission,
          content: row.permission,
        }))}
        tone="black"
        angle={-2.2}
      />
      {can(access, 'staff.manage') && (
        <div className="ops-dps-page ops-today">
          <p>
            <Link href="/ops/staff/people">People</Link> ·{' '}
            <Link href="/ops/staff/roles">Roles</Link> ·{' '}
            <Link href="/ops/approvals">Approvals</Link>
          </p>
        </div>
      )}
      <OpsCard title="Your permissions">
        <OpsTable
          label="Your permissions"
          head={['Permission', 'What it lets you do']}
          rows={rows.map((row) => ({
            key: row.permission,
            cells: [
              <code key="p">{row.permission}</code>,
              <span key="d" className="ops-wrap">
                {row.does}
              </span>,
            ],
          }))}
        />
      </OpsCard>
    </div>
  );
}
