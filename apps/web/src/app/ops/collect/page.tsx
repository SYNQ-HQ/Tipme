'use client';
import Link from 'next/link';
import { Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import {
  NameChange,
  useCollectOverview,
} from '@/components/ops/collect-overview';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { can, useOpsAccess } from '@/lib/ops-client';
import { PosterCollect } from './poster-collect';

/**
 * You collect at a glance (spec §9): what TipMe holds for recipients, transfers waiting on a person,
 * open disputes and recipients past the holding cap, each a link to its screen. Support's change of
 * a verified name is here too, for whoever holds `recoveries.manage`.
 */
export default function CollectOverviewPage() {
  // The dashboard_poster switch on: the poster You collect (plan 2026-12-14-ops-poster-money), with
  // the same reads and the same name change.
  if (useOpsPosterOn()) return <PosterCollect />;
  return <TodaysCollect />;
}

function TodaysCollect() {
  const access = useOpsAccess();
  const { state, failed, load, open, ngn } = useCollectOverview();
  return (
    <section className="dashboard-section ops-page-body">
      <h1>You collect</h1>
      <p className="tm-hint">
        Tips TipMe takes on its own payment partner account and holds for each
        recipient until it moves to them. Every money action here waits for a
        second person.
      </p>
      {failed && (
        <LoadFailed dense title="Couldn’t load You collect" onRetry={load}>
          Your role may not include it, or the connection failed.
        </LoadFailed>
      )}
      {!state && !failed && <Skeleton label="Loading You collect" />}
      {state && (
        <div className="ops-tiles" data-testid="collect-overview">
          <Link className="ops-tile" href="/ops/collect/held">
            <span className="ops-tile__label">Held for recipients</span>
            <span className="ops-tile__value">
              <Money minor={ngn?.heldMinor ?? '0'} />
            </span>
            <span className="ops-tile__previous">
              {state.held.recipients.length} recipient
              {state.held.recipients.length === 1 ? '' : 's'}
            </span>
          </Link>
          <Link
            className="ops-tile"
            href="/ops/collect/transfers?status=review"
          >
            <span className="ops-tile__label">Transfers in review</span>
            <span className="ops-tile__value">{state.review.length}</span>
          </Link>
          <Link className="ops-tile" href="/ops/collect/disputes">
            <span className="ops-tile__label">Open disputes</span>
            <span className="ops-tile__value">{open?.length ?? 0}</span>
          </Link>
          <Link className="ops-tile" href="/ops/collect/unclaimed">
            <span className="ops-tile__label">Past the holding cap</span>
            <span className="ops-tile__value">{state.unclaimed.length}</span>
          </Link>
        </div>
      )}
      {can(access, 'recoveries.manage') && <NameChange />}
    </section>
  );
}
