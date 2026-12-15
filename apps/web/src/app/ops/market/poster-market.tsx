'use client';
import { useId, useState } from 'react';
import type { MarketEntry } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Tape } from '@/components/dashboard-poster';
import { LineChart } from '@/components/ops/charts';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { can, useOpsAccess } from '@/lib/ops-client';
import { seriesKey } from '@/lib/ops-market-words';
import { listCount, marketRow } from '@/lib/ops-poster';
import { ObservationForm, useMarket } from './market-parts';

// The admin Market in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// OT.market). Presentation only: the reads, the form and the archive are today's (market-parts.tsx),
// for today's permission (market.edit).

const HI = 'Observations:';

export function PosterMarket() {
  const id = useId();
  const access = useOpsAccess();
  const edit = can(access, 'market.edit');
  const { entries, setChosen, series, options, current, reload, archive } =
    useMarket();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<MarketEntry | null>(null);
  const [archiving, setArchiving] = useState(false);

  return (
    <div className="dp ops-now ops-platform-poster">
      <PosterHead
        title="Market"
        chip="Market"
        hi={HI}
        big={
          <GiantCount
            value={listCount(entries ? entries.length : null)}
            label={HI}
          />
        }
        say={{
          text: 'Outside observations recorded by hand, each with its source.',
          highlight: 'recorded by hand',
        }}
        sticker={{ kind: 'bell', tilt: -10 }}
      />
      <Tape
        items={(entries ?? []).map((entry) => ({
          id: entry.id,
          content: entry.name,
        }))}
        tone="black"
        angle={-2.2}
      />
      {edit && (
        <div className="ops-fil dp-rv">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            aria-haspopup="dialog"
            onClick={() => setAdding(true)}
          >
            Add…
          </button>
        </div>
      )}
      {!entries && (
        <p className="ops-mute" role="status">
          Loading observations
        </p>
      )}
      {entries && (
        <OpsCard title="Every observation">
          <p className="ops-hint ops-card-hint">
            Automatic feeds (social listening, search, app stores) come later.
          </p>
          {entries.length === 0 ? (
            <p className="ops-mute">
              No observations yet.
              {edit
                ? ' Add the first one, for example a competitor’s fee.'
                : ''}
            </p>
          ) : (
            <OpsTable
              label="Observations"
              head={['Observed', 'Value', 'Category', 'When']}
              rows={entries.map((entry) => {
                const row = marketRow(entry);
                return {
                  key: entry.id,
                  cells: [
                    row.observed,
                    <span key="v" className="ops-wrap">
                      {row.value}
                    </span>,
                    row.category,
                    row.when,
                  ],
                  onOpen: () => setOpened(entry),
                  openLabel: `${row.observed}, ${row.when}. Open`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      {current && (
        <div className="ops-dps-page ops-today">
          <div className="tm-field">
            <label htmlFor={`${id}-series`}>Chart</label>
            <select
              id={`${id}-series`}
              className="tm-input"
              value={seriesKey(current)}
              onChange={(e) => setChosen(e.target.value)}
            >
              {options.map((e) => (
                <option key={seriesKey(e)} value={seriesKey(e)}>
                  {seriesKey(e)}
                </option>
              ))}
            </select>
          </div>
          <LineChart
            title={`${seriesKey(current)} over time`}
            unit={current.metric}
            points={series.map((p) => ({
              label: p.observedOn,
              value: p.value,
            }))}
          />
        </div>
      )}
      <PosterSheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add an observation"
        testId="market-add-sheet"
      >
        {adding && (
          <div className="ops-dps-page">
            <ObservationForm onSaved={reload} />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? marketRow(opened).observed : 'Observation'}
        testId="market-sheet"
        busy={archiving}
      >
        {opened && (
          <div className="ops-dps-page">
            <Fact label="Date observed">{opened.observedOn}</Fact>
            <Fact label="Category">{marketRow(opened).category}</Fact>
            <Fact label="Measured">{opened.metric}</Fact>
            <Fact label="Value">{marketRow(opened).value}</Fact>
            {opened.value !== null && opened.text && (
              <Fact label="Details">{opened.text}</Fact>
            )}
            {opened.note && <Fact label="Note">{opened.note}</Fact>}
            <div className="ops-acts">
              <a
                className="dp-pill ops-pill-chip ops-pill-sm"
                href={opened.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Source
                <span className="dp-sr"> for {opened.name}</span>
              </a>
              {edit && (
                <button
                  type="button"
                  className="dp-pill ops-pill-chip ops-pill-sm"
                  disabled={archiving}
                  onClick={() => {
                    setArchiving(true);
                    void archive(opened.id).finally(() => {
                      setArchiving(false);
                      setOpened(null);
                    });
                  }}
                >
                  Archive
                </button>
              )}
            </div>
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}
