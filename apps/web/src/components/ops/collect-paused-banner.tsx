'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { OpsCollectReserve } from '@tipme/contracts';
import { StandingWarning } from '@tipme/ui';
import { Banner } from '@/components/dashboard-poster';
import {
  collectPausedNotice,
  type CollectPausedNotice,
} from '@/lib/collect-paused';
import { opsFetch } from '@/lib/ops-staff-api';

/**
 * Across the admin area, while You collect sign-ups are paused (an open `collect_invariant_broken`
 * issue): why, what it means for new sign-ups, and a link to the issue. Read from the reserve route
 * (`collect.view`) on each page, so it goes once the issue closes. A failed read shows nothing: the
 * reserve screen and the issues inbox still say it. Today's admin draws it as its Overview's
 * warnings; the poster frame as its banners.
 */
export function CollectPausedBanner({
  mayView,
  pathname,
  poster,
}: {
  mayView: boolean;
  pathname: string;
  poster: boolean;
}) {
  const [notice, setNotice] = useState<CollectPausedNotice | null>(null);
  useEffect(() => {
    if (!mayView) return;
    let live = true;
    void opsFetch<OpsCollectReserve>('/v1/ops/collect/reserve').then(
      (result) => {
        if (live)
          setNotice(result.ok ? collectPausedNotice(result.data) : null);
      },
    );
    return () => {
      live = false;
    };
  }, [mayView, pathname]);
  if (!mayView || !notice) return null;
  if (poster)
    return (
      <section className="dps-banners" aria-label="Needs staff attention">
        <Banner
          icon="info"
          title={notice.title}
          action={notice.action}
          testId="collect-signups-paused"
        >
          {notice.body}
        </Banner>
      </section>
    );
  return (
    <StandingWarning
      dense
      className="ops-collect-paused"
      title={notice.title}
      data-testid="collect-signups-paused"
      actions={<Link href={notice.action.href}>{notice.action.label}</Link>}
    >
      {notice.body}
    </StandingWarning>
  );
}
