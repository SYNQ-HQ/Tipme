'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';

const COPY = GIVING_COPY.dashboard;

/**
 * The frame of Task 11's own pages (transactions, a gift, its receipt, the audit log): the
 * organisation they belong to, read from `?org=` (the login's first one when the address names
 * none), a way back, and the page once it has loaded. With the `giving` switch off, or for an
 * `?org=` this login doesn't help run, the site's generic not-found.
 */
export function GivingMoneyPage({
  className,
  back,
  children,
}: {
  className: string;
  /** Where "back" goes; the Giving page when not given. */
  back?: (organisation: GivingOrganisationDetail) => {
    href: string;
    label: string;
  };
  children: (organisation: GivingOrganisationDetail) => ReactNode;
}) {
  const { read, retry } = useGivingOrganisation();
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <div className={`dashboard-section giving-money ${className}`}>
        <Skeleton label={GIVING_COPY.setup.loading} />
      </div>
    );
  if (read.kind === 'failed')
    return (
      <div className={`dashboard-section giving-money ${className}`}>
        <LoadFailed title={GIVING_COPY.setup.loadFailed} onRetry={retry} />
      </div>
    );
  const { organisation } = read;
  const backTo = back?.(organisation) ?? {
    href: givingHref.home(organisation.id),
    label: COPY.back,
  };
  return (
    <div className={`dashboard-section giving-money ${className}`}>
      <p className="giving-money__back print-hide">
        <Link href={backTo.href}>{backTo.label}</Link>
      </p>
      <p className="giving-money__org tm-hint">{organisation.name}</p>
      {children(organisation)}
    </div>
  );
}
