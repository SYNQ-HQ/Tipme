'use client';
import Link from 'next/link';
import { useId } from 'react';
import { Badge, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { useBusinessesList } from '@/components/ops/use-businesses-list';
import {
  OPS_BUSINESS_FILTERS,
  OPS_BUSINESS_STATUS_WORDS,
} from '@/lib/business/ops-api';
import { when } from '@/lib/ops-client';
import { PosterBusinesses } from './poster-businesses';

/**
 * TipMe for businesses (PR B2): every business, newest first, with its contact masked. Staff open
 * one to verify, pause or restore it; "Waiting" is the default, as those need someone.
 */
export default function OpsBusinessesPage() {
  // The dashboard_poster switch on: the poster Businesses (plan 2026-12-14-ops-poster-people), with
  // the same reads, reveal and changes.
  if (useOpsPosterOn()) return <PosterBusinesses />;
  return <TodaysBusinesses />;
}

function TodaysBusinesses() {
  const id = useId();
  const { status, setStatus, search, setSearch, rows, failed } =
    useBusinessesList();

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby={`${id}-title`}
    >
      <h1 id={`${id}-title`}>Businesses</h1>
      <p className="tm-hint">
        Contacts are hidden. Open a business to reveal them, with a reason.
      </p>
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-status`}>Show</label>
          <select
            id={`${id}-status`}
            className="tm-input"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {OPS_BUSINESS_FILTERS.map((filter) => (
              <option key={filter.label} value={filter.value}>
                {filter.label}
              </option>
            ))}
          </select>
        </div>
        <div className="tm-field">
          <label htmlFor={`${id}-q`}>Name or web address</label>
          <input
            id={`${id}-q`}
            className="tm-input"
            type="search"
            value={search}
            maxLength={80}
            aria-describedby={`${id}-q-hint`}
            onChange={(event) => setSearch(event.target.value)}
          />
          <p id={`${id}-q-hint`} className="tm-hint">
            At least 2 letters. Searches names and web addresses (like
            yellow-chilli), never contact details.
          </p>
        </div>
      </div>
      {failed && (
        <Slip tone="error" title="Couldn’t load the businesses" dense>
          Check your connection and change a filter to try again.
        </Slip>
      )}
      {!rows && !failed && <Skeleton label="Loading businesses" />}
      {rows?.length === 0 && (
        <EmptyWell title="No businesses here">
          {status === 'pending'
            ? 'Nobody is waiting to be verified.'
            : 'No business matches these filters.'}
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <ul className="ops-list" data-testid="ops-businesses">
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={`/ops/businesses/${row.id}`} className="ops-row">
                <span className="ops-row__head">
                  <strong>{row.name}</strong>
                  <Badge className={`ops-business-status--${row.status}`}>
                    {OPS_BUSINESS_STATUS_WORDS[row.status]}
                  </Badge>
                </span>
                <span>
                  /b/{row.slug} · {row.contactEmailMasked}
                  {row.contactPhoneLast4
                    ? ` · phone ending ${row.contactPhoneLast4}`
                    : ''}
                </span>
                <span className="tm-hint">
                  {row.locations}{' '}
                  {row.locations === 1 ? 'location' : 'locations'} ·{' '}
                  {row.members} staff · since {when(row.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
