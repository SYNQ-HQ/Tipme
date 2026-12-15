'use client';
import Link from 'next/link';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { FEE_WAIVER_STAFF_COPY as C } from '@tipme/contracts/copy';
import { Skeleton, Slip } from '@tipme/ui';
import { AccountFeeWaivers } from '@/components/ops/account-fee-waivers';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  useFeeWaivers,
  UUID,
  WaiverRules,
} from '@/components/ops/fee-waiver-rules';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterWaivers } from './poster-waivers';

/**
 * Fee waivers (spec 2026-11-23 §6): every rule in force or upcoming, with its scope, end date, who
 * set it, who approved it and its cost so far, as two figures never added together.
 */
export default function FeeWaiversPage() {
  // The dashboard_poster switch on: the poster Fee waivers (plan 2026-12-14-ops-poster-money), with
  // the same read.
  const poster = useOpsPosterOn();
  return (
    <Suspense fallback={<Skeleton label="Loading the waivers" />}>
      {poster ? <PosterWaivers /> : <FeeWaivers />}
    </Suspense>
  );
}

function FeeWaivers() {
  // An organisation's page links here with it chosen, to set who pays its withdrawal fee.
  const organisationId = useSearchParams().get('organisation');
  const { state, failed, load } = useFeeWaivers();

  return (
    <section className="dashboard-section ops-page-body">
      <p>
        <Link href="/ops/plan-fees">{C.backToFees}</Link>
      </p>
      <h1>{C.listTitle}</h1>
      <p className="tm-hint">{C.listHint}</p>
      {failed ? (
        <LoadFailed dense title="Couldn’t load the waivers" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      ) : !state ? (
        <Skeleton label="Loading the waivers" />
      ) : (
        <>
          {state.tipWaiversPaused && (
            <Slip dense tone="waiting" title={C.pausedTitle}>
              {C.pausedBody}
            </Slip>
          )}
          {state.waitingRequestIds.length > 0 && (
            <Slip dense tone="waiting" title="Waiting for a second person">
              {C.waiting(state.waitingRequestIds.length)}{' '}
              <Link href="/ops/approvals">See it in Approvals</Link>
            </Slip>
          )}
          {organisationId !== null && UUID.test(organisationId) && (
            <AccountFeeWaivers owner={{ organisationId }} />
          )}
          <WaiverRules
            title={C.inForce}
            empty={C.noneInForce}
            rules={state.inForce}
            upcoming={false}
          />
          <WaiverRules
            title={C.upcoming}
            empty={C.noneUpcoming}
            rules={state.upcoming}
            upcoming
          />
        </>
      )}
    </section>
  );
}
