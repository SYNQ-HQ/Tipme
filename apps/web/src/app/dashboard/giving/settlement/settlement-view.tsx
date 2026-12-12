'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GivingOrganisationDetail,
  OrganisationSettlement,
  OrganisationWithdrawalRow,
} from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, EmptySlip, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { usePanel } from '@/components/dashboard/use-panel';
import { Money } from '@/components/money';
import {
  loadOrganisationQuote,
  loadOrganisationWithdrawals,
  settlementPath,
} from '@/lib/giving/giving-settlement-api';
import {
  branchSettlementRows,
  settlementRows,
  withdrawalPartWords,
  withdrawalStatusWords,
  type SettlementRow,
} from '@/lib/giving/giving-settlement-view';
import { dateOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../money-page';
import { WithdrawSheet } from './withdraw-sheet';

const S = GIVING_SETTLEMENT_COPY.settlement;
const W = GIVING_SETTLEMENT_COPY.withdrawals;

/**
 * Settlement (spec §11, slice 3b): the organisation's money all time, in the order Given, Fees, Paid
 * out, Pending; Withdraw for those who may; the withdrawals; and a difference, only when one is
 * open. A branch admin sees their branch's given and fees only; a Viewer is refused. Refunds and
 * disputes join in slice 4 (call S14). Every amount is the API's.
 */
export function GivingSettlementView() {
  return (
    <GivingMoneyPage className="giving-settlement">
      {(organisation) => <Settlement organisation={organisation} />}
    </GivingMoneyPage>
  );
}

/**
 * Whether this login may withdraw: the owner always; an HQ admin only if the owner allowed it,
 * which the quote answers (403 otherwise). Nobody else asks.
 */
function useMayWithdraw(organisation: GivingOrganisationDetail): boolean {
  const [hqAllowed, setHqAllowed] = useState<{
    id: string;
    may: boolean;
  } | null>(null);
  const asks = organisation.role === 'hq_admin';
  useEffect(() => {
    if (!asks) return;
    void loadOrganisationQuote(organisation.id).then((result) =>
      setHqAllowed({
        id: organisation.id,
        may: result.ok || result.status !== 403,
      }),
    );
  }, [asks, organisation.id]);
  if (organisation.role === 'owner') return true;
  return asks && hqAllowed?.id === organisation.id && hqAllowed.may;
}

function Settlement({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const { data, error, failedStatus, reload } =
    usePanel<OrganisationSettlement>(settlementPath(organisation.id));
  const mayWithdraw = useMayWithdraw(organisation);
  const [sheet, setSheet] = useState(false);
  // Bumped after a withdrawal is asked for, so the list and the totals read again.
  const [asked, setAsked] = useState(0);
  // The Withdraw button stays on the page while the sheet is open (as the business sheet's trigger
  // does), so closing the sheet hands focus straight back to it.
  const opener = useRef<HTMLButtonElement>(null);

  if (error === 'load' && !data)
    return (
      <>
        <h1>{S.title}</h1>
        {failedStatus === 403 ? (
          <Slip title={S.notAllowed} />
        ) : (
          <LoadFailed title={S.loadFailed} onRetry={reload} />
        )}
      </>
    );
  if (!data)
    return (
      <>
        <h1>{S.title}</h1>
        <Skeleton label={S.loading} />
      </>
    );
  if (data.scope === 'branch')
    return (
      <>
        <h1>{S.title}</h1>
        <p className="tm-hint">{S.branchLead}</p>
        <Totals rows={branchSettlementRows(data)} />
      </>
    );
  return (
    <>
      <div className="giving-settlement__head">
        <h1>{S.title}</h1>
        {mayWithdraw && (
          <Button
            ref={opener}
            variant="primary"
            aria-expanded={sheet}
            onClick={() => setSheet(true)}
            data-testid="giving-withdraw-open"
          >
            {S.withdraw}
          </Button>
        )}
      </div>
      <p className="tm-hint">{S.lead}</p>
      {data.differences.length > 0 && (
        <Slip tone="waiting" title={S.differencesTitle}>
          {S.differences}
        </Slip>
      )}
      {sheet && (
        <WithdrawSheet
          organisationId={organisation.id}
          onClose={() => {
            setSheet(false);
            // The button never unmounts, so focus goes straight back to it.
            opener.current?.focus();
          }}
          onAsked={() => {
            setAsked((n) => n + 1);
            void reload();
          }}
        />
      )}
      <section
        aria-labelledby="settlement-totals"
        className="giving-panel giving-settlement__totals-panel"
      >
        <h2 id="settlement-totals">{S.totalsTitle}</h2>
        <Totals rows={settlementRows(data.totals)} />
      </section>
      <Withdrawals key={asked} organisationId={organisation.id} />
    </>
  );
}

function Totals({ rows }: { rows: SettlementRow[] }) {
  return (
    <ul className="giving-settlement__totals" data-testid="settlement-totals">
      {rows.map((row) => (
        <li key={row.key} data-row={row.key}>
          <div className="giving-settlement__line giving-settlement__line--head">
            <span>
              {row.label}
              {row.hint && <small>{row.hint}</small>}
            </span>
            {row.minor !== undefined && (
              <strong>
                <Money minor={row.minor} />
              </strong>
            )}
          </div>
          {row.lines && (
            <dl>
              {row.lines.map((line) => (
                <div key={line.key} className="giving-settlement__line">
                  <dt>
                    {line.label}
                    {line.hint && <small>{line.hint}</small>}
                  </dt>
                  <dd>
                    <Money minor={line.minor} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The organisation's withdrawals, newest first, each part shown when it went in parts. */
function Withdrawals({ organisationId }: { organisationId: string }) {
  const [rows, setRows] = useState<OrganisationWithdrawalRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const result = await loadOrganisationWithdrawals(organisationId);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    setRows(result.data.rows);
    setNext(result.data.next);
  }, [organisationId]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);
  const more = async () => {
    if (!next) return;
    setMoreFailed(false);
    const result = await loadOrganisationWithdrawals(organisationId, next);
    if (!result.ok) {
      setMoreFailed(true);
      return;
    }
    setRows((old) => [...(old ?? []), ...result.data.rows]);
    setNext(result.data.next);
  };
  return (
    <section
      aria-labelledby="settlement-withdrawals"
      className="giving-panel giving-settlement__withdrawals"
    >
      <h2 id="settlement-withdrawals">{W.title}</h2>
      {failed && !rows ? (
        <LoadFailed title={W.loadFailed} onRetry={load} />
      ) : !rows ? (
        <Skeleton label={W.title} />
      ) : rows.length === 0 ? (
        <EmptySlip title={W.empty} />
      ) : (
        <div className="giving-table-wrap">
          <table className="giving-table" data-testid="settlement-withdrawals">
            <thead>
              <tr>
                <th scope="col">{W.columns.reference}</th>
                <th scope="col">{W.columns.date}</th>
                <th scope="col">{W.columns.amount}</th>
                <th scope="col">{W.columns.fee}</th>
                <th scope="col">{W.columns.status}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.groupId} data-status={row.status}>
                  <th
                    scope="row"
                    data-label={W.columns.reference}
                    className="giving-table__reference"
                  >
                    {row.reference}
                  </th>
                  <td data-label={W.columns.date}>{dateOf(row.createdAt)}</td>
                  <td data-label={W.columns.amount}>
                    <Money minor={row.amountMinor} />
                  </td>
                  <td data-label={W.columns.fee}>
                    <Money minor={row.feeMinor} />
                  </td>
                  <td data-label={W.columns.status}>
                    <span className="giving-settlement__status">
                      {withdrawalStatusWords(row.status)}
                      {row.parts.length > 1 && (
                        <ul className="giving-settlement__parts">
                          {row.parts.map((part, index) => (
                            <li key={index}>
                              {W.part(String(index + 1))}{' '}
                              <Money minor={part.amountMinor} /> ·{' '}
                              {withdrawalPartWords(part.status)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && moreFailed && (
        <p role="alert" className="tm-hint giving-money__more-failed">
          {W.loadFailed}
        </p>
      )}
      {next && (
        <Button variant="secondary" onClick={() => void more()}>
          {W.more}
        </Button>
      )}
    </section>
  );
}
