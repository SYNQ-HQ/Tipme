'use client';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import type {
  OpsGivingOrganisationRow,
  OpsGivingOverview,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Badge, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  listOrganisations,
  loadOverview,
  OPS_GIVING_FILTERS,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { when } from '@/lib/ops-client';

/**
 * TipMe Giving for staff (Task 16, spec §6.7): the counts, then every organisation, newest first,
 * with its contact masked. Staff open one to verify, pause or restore it. Follows the Businesses
 * screen (`/ops/businesses`).
 */
export default function OpsGivingPage() {
  const id = useId();
  const [overview, setOverview] = useState<OpsGivingOverview | null>(null);
  const [status, setStatus] = useState<string>('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<OpsGivingOrganisationRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void loadOverview().then((result) => {
      if (current && result.ok) setOverview(result.data);
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        void listOrganisations({ status, q: search }).then((result) => {
          if (!current) return;
          setFailed(!result.ok);
          setRows(result.ok ? result.data : null);
        }),
      search ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [status, search]);

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby={`${id}-title`}
    >
      <h1 id={`${id}-title`}>Giving</h1>
      <p className="tm-hint">
        Churches, mosques and charities taking gifts on TipMe. Contacts are
        hidden. Open an organisation to reveal them, with a reason.
      </p>
      {overview && (
        <div className="ops-tiles" data-testid="giving-overview">
          <Link className="ops-tile" href="/ops/giving/verifications">
            <span className="ops-tile__label">Waiting to be verified</span>
            <span className="ops-tile__value">{overview.pending}</span>
            <span className="ops-tile__previous">
              {overview.waiting} sent, waiting for staff
            </span>
          </Link>
          <div className="ops-tile">
            <span className="ops-tile__label">Verified</span>
            <span className="ops-tile__value">{overview.verified}</span>
          </div>
          <div className="ops-tile">
            <span className="ops-tile__label">Paused by TipMe</span>
            <span className="ops-tile__value">{overview.suspended}</span>
          </div>
        </div>
      )}
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-status`}>Show</label>
          <select
            id={`${id}-status`}
            className="tm-input"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {OPS_GIVING_FILTERS.map((filter) => (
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
            grace-assembly), never contact details.
          </p>
        </div>
      </div>
      {failed && (
        <Slip tone="error" title="Couldn’t load the organisations" dense>
          Check your connection and change a filter to try again.
        </Slip>
      )}
      {!rows && !failed && <Skeleton label="Loading organisations" />}
      {rows?.length === 0 && (
        <EmptyWell title="No organisations here">
          No organisation matches these filters.
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <ul className="ops-list" data-testid="ops-giving-organisations">
          {rows.map((row) => (
            <li key={row.id}>
              <Link
                href={`/ops/giving/organisations/${row.id}`}
                className="ops-row"
              >
                <span className="ops-row__head">
                  <strong>{row.name}</strong>
                  <Badge className={`ops-giving-status--${row.status}`}>
                    {OPS_GIVING_STATUS_WORDS[row.status]}
                  </Badge>
                </span>
                <span>
                  /give/{row.slug} · {row.contactEmailMasked}
                </span>
                <span className="tm-hint">
                  {GIVING_COPY.setup.types[row.type]} ·{' '}
                  {row.plan === 'pro' ? 'Giving Pro' : 'Free'} ·{' '}
                  {row.status === 'pending'
                    ? `${OPS_GIVING_VERIFICATION_WORDS[row.verification]} · `
                    : ''}
                  since {when(row.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
