'use client';
import { useEffect, useRef, useState } from 'react';
import type { OpsBusinessRow } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import { BusinessDetail } from '@/components/ops/business-detail';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { useBusinessesList } from '@/components/ops/use-businesses-list';
import { listBusinesses, OPS_BUSINESS_FILTERS } from '@/lib/business/ops-api';
import { businessRow, listCount, opsTagClass } from '@/lib/ops-poster';

// The admin Businesses in the poster style (plan 2026-12-14-ops-poster-people; reference/admin.html
// OT.businesses and obiz). Presentation only: the list, the reveal with a reason and the verify,
// pause and restore are today's (use-businesses-list.ts, business-detail.tsx).

const HI = 'Waiting to be verified:';

/** How many wait to be verified: today's list read with its "Waiting" filter. */
function useWaiting(round: number): number | null {
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    void listBusinesses({ status: 'pending' }).then((result) => {
      if (current && result.ok) setWaiting(result.data.length);
    });
    return () => {
      current = false;
    };
  }, [round]);
  return waiting;
}

export function PosterBusinesses() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  // Any change in a sheet: the list and the count read again.
  const [round, setRound] = useState(0);
  const { status, setStatus, search, setSearch, rows, failed } =
    useBusinessesList(round);
  const waiting = useWaiting(round);
  const [opened, setOpened] = useState<OpsBusinessRow | null>(null);
  const filter = OPS_BUSINESS_FILTERS.find((f) => f.value === status);

  return (
    <div ref={root} className="dp ops-now ops-businesses-poster">
      <PosterHead
        title="Businesses"
        chip="Businesses"
        hi={HI}
        big={<GiantCount value={listCount(waiting)} label={HI} />}
        say={{
          text: 'Contacts are hidden. Open a business to reveal them, with a reason.',
          highlight: 'reveal them, with a reason',
        }}
        sticker={{ kind: 'bell', tilt: -10 }}
      />
      {stamp}
      <Tape
        items={(rows ?? []).map((row) => ({ id: row.id, content: row.name }))}
        tone="black"
        angle={-2.2}
      />
      <div className="ops-fil dp-rv">
        <input
          className="ops-inp"
          type="search"
          placeholder="Search"
          aria-label="Name or web address"
          aria-describedby="ops-businesses-hint"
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
          {OPS_BUSINESS_FILTERS.map((option) => (
            <option key={option.label} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <p id="ops-businesses-hint" className="ops-holdtip">
        At least 2 letters. Searches names and web addresses (like
        yellow-chilli), never contact details.
      </p>
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the businesses">
            Check your connection and change a filter to try again.
          </Banner>
        </div>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading businesses
        </p>
      )}
      {rows && (
        <OpsCard
          title={filter?.label ?? 'Businesses'}
          right={<span className="ops-mute">{rows.length} showing</span>}
        >
          {rows.length === 0 ? (
            <p className="ops-mute">
              {status === 'pending'
                ? 'Nobody is waiting to be verified.'
                : 'No business matches these filters.'}
            </p>
          ) : (
            <OpsTable
              label="Businesses"
              head={[
                'Business',
                'Address on TipMe',
                'Locations',
                'Status',
                'Applied',
              ]}
              rows={rows.map((row) => {
                const cells = businessRow(row);
                return {
                  key: row.id,
                  cells: [
                    cells.name,
                    cells.address,
                    cells.locations,
                    <span key="s" className={opsTagClass(cells.status)}>
                      {cells.status}
                    </span>,
                    cells.applied,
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
        title={opened?.name ?? 'Business'}
        testId="business-sheet"
      >
        {opened && (
          <BusinessDetail
            businessId={opened.id}
            sheet
            onOutcome={(outcome) => {
              if (outcome.kind === 'waiting') fire('SENT FOR APPROVAL');
              setRound((n) => n + 1);
            }}
          />
        )}
      </PosterSheet>
    </div>
  );
}
