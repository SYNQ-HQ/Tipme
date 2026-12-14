'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { OpsGivingOrganisationRow } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterSheet } from '@/app/dashboard/poster-more';
import { Tape } from '@/components/dashboard-poster';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import {
  OPS_GIVING_FILTERS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { when } from '@/lib/ops-client';
import { givingOrgRow, listCount, opsTagClass } from '@/lib/ops-poster';
import { FactRow, GivingLoadFailed, GivingPills } from './giving-poster-parts';
import { useGivingOrganisations } from './use-giving-organisations';

// The admin Giving in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in the
// reference: the head is You collect's (the giant answer, link stamps, the sub-pages as pills) and
// the list is Businesses' (.ot, a row opens its sheet). Presentation only: the counts and the list
// are today's reads (use-giving-organisations.ts); every change is on the organisation's own page.

const HI = 'Waiting to be verified:';

export function PosterGiving() {
  const { overview, status, setStatus, search, setSearch, rows, failed } =
    useGivingOrganisations();
  const [opened, setOpened] = useState<OpsGivingOrganisationRow | null>(null);
  const filter = OPS_GIVING_FILTERS.find((f) => f.value === status);

  return (
    <div className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Giving"
        chip="Giving"
        hi={HI}
        big={
          <GiantCount value={listCount(overview?.pending ?? null)} label={HI} />
        }
        say={{
          text: 'Contacts are hidden. Open an organisation to reveal them, with a reason.',
          highlight: 'reveal them, with a reason',
        }}
        sticker={{ kind: 'heart', tilt: 12 }}
      >
        <p className="ops-since dp-rl">
          Churches, mosques and charities taking gifts on TipMe.
        </p>
        {/* Today's tiles, as stamps: the waiting one opens the verifications, as today's does. */}
        {overview && (
          <div className="dp-stamps dp-rl" data-testid="giving-overview">
            <Link
              className="dp-stamp ops-lstamp"
              href="/ops/giving/verifications"
            >
              <span>Sent, waiting for staff</span>
              <b className="dp-num">{overview.waiting}</b>
              <small>tap to open</small>
            </Link>
            <div className="dp-stamp">
              <span>Verified</span>
              <b className="dp-num">{overview.verified}</b>
            </div>
            <div className="dp-stamp">
              <span>Paused by TipMe</span>
              <b className="dp-num">{overview.suspended}</b>
            </div>
          </div>
        )}
      </PosterHead>
      <Tape
        items={(rows ?? []).map((row) => ({ id: row.id, content: row.name }))}
        tone="black"
        angle={-2.2}
      />
      <GivingPills />
      <div className="ops-fil dp-rv">
        <input
          className="ops-inp"
          type="search"
          placeholder="Search"
          aria-label="Name or web address"
          aria-describedby="ops-giving-hint"
          value={search}
          maxLength={80}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select
          className="ops-inp"
          aria-label="Show"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          {OPS_GIVING_FILTERS.map((option) => (
            <option key={option.label} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <p id="ops-giving-hint" className="ops-holdtip">
        At least 2 letters. Searches names and web addresses (like
        grace-assembly), never contact details.
      </p>
      {failed && (
        <GivingLoadFailed title="Couldn’t load the organisations">
          Check your connection and change a filter to try again.
        </GivingLoadFailed>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading organisations
        </p>
      )}
      {rows && (
        <OpsCard
          title={status && filter ? filter.label : 'Organisations'}
          right={<span className="ops-mute">{rows.length} showing</span>}
        >
          {rows.length === 0 ? (
            <p className="ops-mute">No organisation matches these filters.</p>
          ) : (
            <OpsTable
              label="Organisations"
              head={[
                'Organisation',
                'Address on TipMe',
                'Type',
                'Plan',
                'Status',
                'Since',
              ]}
              rows={rows.map((row) => {
                const cells = givingOrgRow(row);
                return {
                  key: row.id,
                  cells: [
                    cells.name,
                    cells.address,
                    GIVING_COPY.setup.types[row.type],
                    cells.plan,
                    <span key="s" className={opsTagClass(cells.status)}>
                      {cells.status}
                    </span>,
                    cells.since,
                  ],
                  onOpen: () => setOpened(row),
                  openLabel: `${row.name}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened?.name ?? 'Organisation'}
        testId="giving-organisation-sheet"
      >
        {opened && (
          <OrganisationSheet row={opened} onLeave={() => setOpened(null)} />
        )}
      </PosterSheet>
    </div>
  );
}

/**
 * An organisation in the list's sheet (Businesses' obiz): what today's list row says, then its own
 * page, where staff reveal its contact, verify, pause or restore it and see its route and money.
 */
function OrganisationSheet({
  row,
  onLeave,
}: {
  row: OpsGivingOrganisationRow;
  /** Next keeps this page mounted, hidden, after a move: an open modal sheet would make the next page inert. */
  onLeave: () => void;
}) {
  const cells = givingOrgRow(row);
  return (
    <div className="ops-dps-page">
      <p>
        <span className={opsTagClass(cells.status)}>{cells.status}</span>
      </p>
      <FactRow label="Address on TipMe">{cells.address}</FactRow>
      <FactRow label="Contact">{row.contactEmailMasked}</FactRow>
      <FactRow label="Type">{GIVING_COPY.setup.types[row.type]}</FactRow>
      <FactRow label="Plan">{cells.plan}</FactRow>
      {row.status === 'pending' && (
        <FactRow label="Verification">
          {OPS_GIVING_VERIFICATION_WORDS[row.verification]}
        </FactRow>
      )}
      <FactRow label="Since">{when(row.createdAt)}</FactRow>
      <div className="ops-acts">
        <Link
          className="dp-pill dp-pill-purple"
          href={`/ops/giving/organisations/${row.id}`}
          onClick={onLeave}
        >
          Open the organisation
        </Link>
      </div>
    </div>
  );
}
