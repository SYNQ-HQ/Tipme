'use client';
import { useState } from 'react';
import type {
  GivingAuditRow,
  GivingOrganisationDetail,
  GivingPage,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, EmptySlip, Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { usePanel } from '@/components/dashboard/use-panel';
import { auditPath } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import { apiFetch } from '@/lib/session-client';
import { GivingMoneyPage } from '../money-page';

const COPY = GIVING_COPY.dashboard;
const A = COPY.audit;

/** The organisation's audit log (spec §6.5): who changed what, and when. Ids only, never values. */
export function GivingAuditView() {
  return (
    <GivingMoneyPage className="giving-audit">
      {(organisation) => <Audit organisation={organisation} />}
    </GivingMoneyPage>
  );
}

const who = (row: GivingAuditRow) => (row.you ? A.you : (row.actor ?? A.tipme));

function Audit({ organisation }: { organisation: GivingOrganisationDetail }) {
  const path = auditPath(organisation.id);
  const { data, error, reload } = usePanel<GivingPage<GivingAuditRow>>(path);
  const [more, setMore] = useState<{
    rows: GivingAuditRow[];
    next: string | null;
  } | null>(null);
  const rows = data ? [...data.rows, ...(more?.rows ?? [])] : null;
  const next = more ? more.next : (data?.next ?? null);
  // A later page that fails says so; the button stays, to try again.
  const [moreFailed, setMoreFailed] = useState(false);
  const showMore = async () => {
    if (!next) return;
    setMoreFailed(false);
    const result = await apiFetch<GivingPage<GivingAuditRow>>(
      auditPath(organisation.id, next),
    );
    if (result.ok)
      setMore({
        rows: [...(more?.rows ?? []), ...result.data.rows],
        next: result.data.next,
      });
    else setMoreFailed(true);
  };
  return (
    <>
      <h1>{A.title}</h1>
      <p className="tm-hint">{A.lead}</p>
      {error === 'load' && !data ? (
        <LoadFailed title={COPY.loadFailed} onRetry={reload} />
      ) : !rows ? (
        <Skeleton label={COPY.loading} />
      ) : rows.length === 0 ? (
        <EmptySlip title={A.empty} />
      ) : (
        <ol className="giving-audit__list">
          {rows.map((row) => (
            <li key={row.id}>
              <strong>{A.actions[row.action]}</strong>
              <span className="tm-hint">
                {who(row)} · <time dateTime={row.at}>{dateTimeOf(row.at)}</time>
              </span>
            </li>
          ))}
        </ol>
      )}
      {next && moreFailed && (
        <p role="alert" className="tm-hint giving-money__more-failed">
          {A.moreFailed}
        </p>
      )}
      {next && (
        <Button variant="secondary" onClick={() => void showMore()}>
          {A.more}
        </Button>
      )}
    </>
  );
}
