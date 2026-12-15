'use client';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { Skeleton, Slip } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  Failover,
  Overrides,
  PaymentProviders,
  ProviderCard,
  Suppressions,
  useMailProviders,
} from './mail-providers';
import { PosterProviders } from './poster-providers';

export default function ProvidersPage() {
  // The dashboard_poster switch on: the poster Providers (plan 2026-12-14-ops-poster-platform),
  // with the same reads and changes.
  if (useOpsPosterOn()) return <PosterProviders />;
  return <TodaysProviders />;
}

function TodaysProviders() {
  const access = useOpsAccess();
  const { data, failed, reload } = useMailProviders();
  const canManage = can(access, 'providers.manage');
  return (
    <div className="ops-page-body">
      <h1>Providers</h1>
      <p>
        Which service sends TipMe’s email. A provider must pass a test before it
        can become active: staff send a test email and open its link, which
        proves mail really arrives.
      </p>
      {failed && (
        <Slip dense tone="error" title="Couldn’t load providers">
          Please refresh the page.
        </Slip>
      )}
      {!data && !failed && <Skeleton />}
      {data && (
        <>
          {data.changedAt && (
            <p>
              Last switched {when(data.changedAt)}: {data.reason}
            </p>
          )}
          <Failover data={data} canManage={canManage} onChange={reload} />
          {data.providers.map((card) => (
            <ProviderCard
              key={card.name}
              card={card}
              canManage={canManage}
              onChange={reload}
            />
          ))}
          <Overrides data={data} canManage={canManage} onChange={reload} />
          {can(access, 'private.view') && (
            <Suppressions canManage={canManage} />
          )}
        </>
      )}
      {canManage && <PaymentProviders />}
    </div>
  );
}
