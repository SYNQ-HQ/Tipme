'use client';
import { useRef } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, EmptySlip, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import {
  branchSettlementRows,
  settlementRows,
  withdrawalPartWords,
  withdrawalStatusWords,
  type SettlementRow,
} from '@/lib/giving/giving-settlement-view';
import { dateOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../money-page';
import {
  useGivingSettlement,
  useGivingWithdrawals,
} from './use-giving-settlement';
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

function Settlement({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  // Every read, role check and refresh is the shared hook's (moved out of this file unchanged).
  const {
    data,
    error,
    failedStatus,
    reload,
    mayWithdraw,
    sheet,
    setSheet,
    asked,
    onAsked,
  } = useGivingSettlement(organisation);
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
          onAsked={onAsked}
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
  const { rows, next, failed, moreFailed, load, more } =
    useGivingWithdrawals(organisationId);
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
