'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import type { GiftRow, GivingOrganisationDetail } from '@tipme/contracts';
import { GIFT_STATUSES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import { useGivingTransactions } from '@/app/dashboard/giving/transactions/use-giving-transactions';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import {
  downloadTone,
  giftTag,
  isGivingTransactionsPath,
} from '@/lib/poster-giving';
import { Chip } from '../chip';
import { NavIcon } from '../nav-icons';
import { Amount } from '../hidden-amount';

// The poster Transactions behind the dashboard_poster switch: the Giving board's G3 (15 Dec 2026),
// L0 dense with a small poster head, on the calm base scene in light and dark. Presentation only:
// the organisation read is today's (useGivingOrganisation, as GivingMoneyPage), and every filter,
// read, page, role check and download is today's hook (useGivingTransactions). Styles: the poster
// Giving sheet, under .dpg.dpgt.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const T = COPY.transactions;

/** The table's caption said big (board note): "Gifts, " then "newest first" in the highlight. */
const comma = T.caption.indexOf(', ');
const lead = comma < 0 ? '' : T.caption.slice(0, comma + 2);
const tail = comma < 0 ? T.caption : T.caption.slice(comma + 2);

/**
 * The poster Transactions. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but its own.
 */
export function PosterGivingTransactions() {
  const path = usePathname();
  if (!isGivingTransactionsPath(path)) return null;
  return <TransactionsPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgt" aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

/** The board's back arrow (reference I('back')). */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

/**
 * The small poster head (board .ghd with back): the way back and the organisation once it is read,
 * the chip, "Transactions" and the table's caption said big.
 */
function Head({ organisation }: { organisation?: GivingOrganisationDetail }) {
  return (
    <section className="dpg-hd dpgt-hd" aria-labelledby="dpgt-hi">
      {organisation && (
        <>
          <Link
            className="dpgt-back dp-rl"
            href={givingHref.home(organisation.id)}
          >
            <BackIcon />
            {COPY.back}
          </Link>
          <p className="dpgt-org dp-rl">{organisation.name}</p>
        </>
      )}
      <Chip>{SETUP.navLabel}</Chip>
      <h1 id="dpgt-hi" className="dp-hi dpg-hi dp-rl">
        {T.title}
      </h1>
      <p className="dp-say dpg-say dp-rl">
        {lead}
        <em>{tail}</em>.
      </p>
    </section>
  );
}

function TransactionsPage() {
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head />
        <div className="dpg-card dpgt-gap">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head />
        <div className="dpgt-failed">
          <LoadFailed title={SETUP.loadFailed} onRetry={retry} />
        </div>
      </Scene>
    );
  const { organisation } = read;
  return (
    <Scene>
      <Head organisation={organisation} />
      <Transactions organisation={organisation} />
    </Scene>
  );
}

/** A gift's status (board stTag): the word always; Pending and Refunded amber, Failed red. */
function StatusTag({ status }: { status: GiftRow['status'] }) {
  const word = COPY.status[status];
  const tag = giftTag(status);
  if (!tag.tone) return <>{word}</>;
  return (
    <span className={`dpgt-tag dpgt-tag-${tag.tone}`}>
      {tag.dot && <i aria-hidden="true" />}
      {word}
    </span>
  );
}

function Transactions({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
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
  const tone = downloadTone(download, T);

  return (
    <>
      <div className="dpg-card dp-rv">
        <form className="dpgt-form" onSubmit={apply}>
          <div className="dpgt-field">
            <label htmlFor={`${id}-q`}>{T.search}</label>
            <input
              {...field('q')}
              className="dpgt-inp"
              type="search"
              autoComplete="off"
              maxLength={20}
              aria-describedby={`${id}-q-hint`}
            />
            <p id={`${id}-q-hint`} className="dpgt-hint">
              {T.searchHint}
            </p>
          </div>
          <div className="dpgt-field">
            <label htmlFor={`${id}-categoryId`}>{T.category}</label>
            <select {...field('categoryId')} className="dpgt-inp">
              <option value="">{T.all}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          {showBranches && (
            <div className="dpgt-field">
              <label htmlFor={`${id}-branchId`}>{T.branch}</label>
              <select {...field('branchId')} className="dpgt-inp">
                <option value="">{T.all}</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="dpgt-field">
            <label htmlFor={`${id}-status`}>{T.status}</label>
            <select {...field('status')} className="dpgt-inp">
              <option value="">{T.all}</option>
              {GIFT_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {COPY.status[status]}
                </option>
              ))}
            </select>
          </div>
          <div className="dpgt-field">
            <label htmlFor={`${id}-from`}>{COPY.from}</label>
            <input {...field('from')} className="dpgt-inp" type="date" />
          </div>
          <div className="dpgt-field">
            <label htmlFor={`${id}-to`}>{COPY.to}</label>
            <input {...field('to')} className="dpgt-inp" type="date" />
          </div>
          <div className="dpgt-btns dpgt-full">
            <button type="submit" className="dp-pill dpgt-pill-p dpgt-sm">
              {T.apply}
            </button>
            {filtered && (
              <button
                type="button"
                className="dp-pill dpgt-pill-ghost dpgt-sm"
                onClick={clear}
              >
                {T.clear}
              </button>
            )}
          </div>
        </form>
      </div>
      {mayExport && (
        <div className="dpgt-csv dp-rv">
          <button
            type="button"
            className="dp-pill dpgt-pill-ghost dpgt-sm"
            onClick={() => void csv()}
          >
            <NavIcon name="down" />
            {T.download}
          </button>
          <p
            role="status"
            className={`dpgt-status${tone ? ` dpgt-${tone}` : ''}`}
          >
            {download}
          </p>
        </div>
      )}
      <div className="dpgt-list">
        {error === 'load' && !data ? (
          <div className="dpgt-failed">
            <LoadFailed title={COPY.loadFailed} onRetry={reload} />
          </div>
        ) : !rows ? (
          <div className="dpg-card">
            <Skeleton label={COPY.loading} />
          </div>
        ) : rows.length === 0 ? (
          filtered ? (
            <div className="dpg-card">
              <p role="status" className="dpgt-p">
                {T.empty}
              </p>
            </div>
          ) : (
            <div className="dpg-slip dpg-slip-unsure dpgt-slip">
              <span className="dpg-slip-ic" aria-hidden="true">
                <NavIcon name="info" />
              </span>
              <h2 className="dpgt-sliptitle">{T.none}</h2>
            </div>
          )
        ) : (
          <div className="dpg-card dpgt-tablecard dp-rv">
            <div className="dpgt-wrap">
              <table className="dpgt-table">
                <caption>{T.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{T.columns.time}</th>
                    <th scope="col">{T.columns.reference}</th>
                    <th scope="col">{T.columns.category}</th>
                    {showBranches && <th scope="col">{T.columns.branch}</th>}
                    <th scope="col" className="dpgt-r">
                      {T.columns.amount}
                    </th>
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
                      <th
                        scope="row"
                        className="dpgt-lead"
                        data-label={T.columns.reference}
                      >
                        <Link href={givingHref.gift(organisation.id, gift.id)}>
                          {gift.reference}
                        </Link>
                      </th>
                      <td data-label={T.columns.category}>{gift.category}</td>
                      {showBranches && (
                        <td data-label={T.columns.branch}>
                          {gift.branch ?? ''}
                        </td>
                      )}
                      <td
                        className="dpgt-r dpgt-amt"
                        data-label={T.columns.amount}
                      >
                        <Amount minor={gift.amountMinor} />
                      </td>
                      <td data-label={T.columns.status}>
                        <StatusTag status={gift.status} />
                      </td>
                      <td data-label={T.columns.giver}>
                        {gift.giver === 'Guest' ? COPY.guest : gift.giver}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {next && (
        <div className="dpgt-more">
          {moreFailed && (
            <p role="alert" className="dpgt-status dpgt-bad">
              {T.moreFailed}
            </p>
          )}
          <button
            type="button"
            className="dp-pill dpgt-pill-ghost"
            onClick={() => void showMore()}
          >
            {T.more}
          </button>
        </div>
      )}
    </>
  );
}
