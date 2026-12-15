'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Banner } from '@/components/dashboard-poster';
import { OPS_GIVING_TABS } from '@/lib/giving/ops-api';
import { can, useOpsAccess } from '@/lib/ops-client';

// Giving's poster parts (plan 2026-12-14-ops-poster-giving). Giving isn't drawn in the reference:
// its pages take You collect's filter-row pills for today's tabs, and the calm card's fact rows.

/** Today's tabs as the filter row's pills (You collect's sub-pages): each for whoever can read it. */
export function GivingPills() {
  const access = useOpsAccess();
  const pathname = usePathname();
  const tabs = OPS_GIVING_TABS.filter((tab) => can(access, tab.needs));
  // An organisation's page sits under the Organisations tab, as today's.
  const current = (href: string) =>
    href === '/ops/giving'
      ? pathname === href || pathname.startsWith('/ops/giving/organisations/')
      : pathname === href || pathname.startsWith(`${href}/`);
  if (tabs.length === 0) return null;
  return (
    <nav aria-label="Giving" className="ops-fil dp-rv">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={current(tab.href) ? 'page' : undefined}
          className={`dp-pill ops-pill-sm ${current(tab.href) ? 'dp-pill-black' : 'ops-pill-chip'}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** One fact in a sheet or card (the reference's .r rows): its label, then its value. */
export function FactRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children ?? '—'}</small>
      </div>
    </div>
  );
}

/** A failed read on a poster: today's words, with Try again where today's page has one. */
export function GivingLoadFailed({
  title,
  children,
  onRetry,
}: {
  title: string;
  children: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div className="ops-banners">
      <Banner icon="info" title={title}>
        {children}
        {onRetry && (
          <>
            {' '}
            <button type="button" className="ops-link" onClick={onRetry}>
              Try again
            </button>
          </>
        )}
      </Banner>
    </div>
  );
}
