'use client';
import Link from 'next/link';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIFT_STATUSES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, EmptySlip, Skeleton } from '@tipme/ui';
import { GiftStatusWord } from '@/components/giving/gift-status';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { givingHref } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../money-page';
import { useGivingTransactions } from './use-giving-transactions';

const COPY = GIVING_COPY.dashboard;
const T = COPY.transactions;

/** Transactions (spec §6.5): every gift, with search, filters, paging and CSV. */
export function GivingTransactionsView() {
  return (
    <GivingMoneyPage className="giving-transactions">
      {(organisation) => <Transactions organisation={organisation} />}
    </GivingMoneyPage>
  );
}

function Transactions({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  // Every read, filter, page and download is the shared hook's (moved out of this file unchanged).
  const {
    id,
    categories,
    branches,
    showBranches,
    mayExport,
    data,
    error,
    reload,
    rows,
    next,
    filtered,
    moreFailed,
    showMore,
    apply,
    clear,
    field,
    download,
    csv,
  } = useGivingTransactions(organisation);

  return (
    <>
      <h1>{T.title}</h1>
      <form className="giving-filters" onSubmit={apply}>
        <div className="tm-field giving-filters__search">
          <label htmlFor={`${id}-q`}>{T.search}</label>
          <input
            {...field('q')}
            className="tm-input"
            type="search"
            autoComplete="off"
            maxLength={20}
            aria-describedby={`${id}-q-hint`}
          />
          <p id={`${id}-q-hint`} className="tm-hint">
            {T.searchHint}
          </p>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-categoryId`}>{T.category}</label>
          <select {...field('categoryId')} className="tm-input">
            <option value="">{T.all}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        {showBranches && (
          <div className="tm-field">
            <label htmlFor={`${id}-branchId`}>{T.branch}</label>
            <select {...field('branchId')} className="tm-input">
              <option value="">{T.all}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="tm-field">
          <label htmlFor={`${id}-status`}>{T.status}</label>
          <select {...field('status')} className="tm-input">
            <option value="">{T.all}</option>
            {GIFT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {COPY.status[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-from`}>{COPY.from}</label>
          <input {...field('from')} className="tm-input" type="date" />
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-to`}>{COPY.to}</label>
          <input {...field('to')} className="tm-input" type="date" />
        </div>
        <div className="giving-filters__actions">
          <Button type="submit" variant="primary">
            {T.apply}
          </Button>
          {filtered && (
            <Button type="button" variant="quiet" onClick={clear}>
              {T.clear}
            </Button>
          )}
        </div>
      </form>
      {mayExport && (
        <div className="giving-transactions__csv">
          <Button variant="secondary" onClick={() => void csv()}>
            {T.download}
          </Button>
          <p role="status" className="tm-hint">
            {download}
          </p>
        </div>
      )}
      {error === 'load' && !data ? (
        <LoadFailed title={COPY.loadFailed} onRetry={reload} />
      ) : !rows ? (
        <Skeleton label={COPY.loading} />
      ) : rows.length === 0 ? (
        filtered ? (
          <p role="status">{T.empty}</p>
        ) : (
          <EmptySlip title={T.none} />
        )
      ) : (
        <div className="giving-table-wrap">
          <table className="giving-table">
            <caption>{T.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{T.columns.time}</th>
                <th scope="col">{T.columns.reference}</th>
                <th scope="col">{T.columns.category}</th>
                {showBranches && <th scope="col">{T.columns.branch}</th>}
                <th scope="col">{T.columns.amount}</th>
                <th scope="col">{T.columns.status}</th>
                <th scope="col">{T.columns.giver}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((gift) => (
                <tr key={gift.id} data-status={gift.status}>
                  <td data-label={T.columns.time}>
                    {dateTimeOf(gift.createdAt)}
                  </td>
                  <th scope="row" data-label={T.columns.reference}>
                    <Link
                      href={givingHref.gift(organisation.id, gift.id)}
                      className="giving-table__reference"
                    >
                      {gift.reference}
                    </Link>
                  </th>
                  <td data-label={T.columns.category}>{gift.category}</td>
                  {showBranches && (
                    <td data-label={T.columns.branch}>{gift.branch ?? ''}</td>
                  )}
                  <td data-label={T.columns.amount}>
                    <Money minor={gift.amountMinor} />
                  </td>
                  <td data-label={T.columns.status}>
                    <GiftStatusWord status={gift.status} />
                  </td>
                  <td data-label={T.columns.giver}>
                    {gift.giver === 'Guest' ? COPY.guest : gift.giver}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && moreFailed && (
        <p role="alert" className="tm-hint giving-money__more-failed">
          {T.moreFailed}
        </p>
      )}
      {next && (
        <Button variant="secondary" onClick={() => void showMore()}>
          {T.more}
        </Button>
      )}
    </>
  );
}
