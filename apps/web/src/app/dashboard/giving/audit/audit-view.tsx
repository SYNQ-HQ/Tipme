'use client';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, EmptySlip, Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { dateTimeOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../money-page';
import { useGivingAudit, who } from './use-giving-audit';

const COPY = GIVING_COPY.dashboard;
const A = COPY.audit;

/**
 * The organisation's audit log (spec §6.5): who changed what, and when. Ids only, never values. Its
 * reads are useGivingAudit(), shared with the poster Audit log.
 */
export function GivingAuditView() {
  return (
    <GivingMoneyPage className="giving-audit">
      {(organisation) => <Audit organisation={organisation} />}
    </GivingMoneyPage>
  );
}

function Audit({ organisation }: { organisation: GivingOrganisationDetail }) {
  const { data, error, reload, rows, next, moreFailed, showMore } =
    useGivingAudit(organisation);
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
