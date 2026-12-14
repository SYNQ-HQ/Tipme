'use client';
import { useId } from 'react';
import { Button, Card, EmptyWell, Skeleton } from '@tipme/ui';
import { LineChart } from '@/components/ops/charts';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { can, useOpsAccess } from '@/lib/ops-client';
import { CATEGORIES, seriesKey } from '@/lib/ops-market-words';
import { AddObservation, useMarket } from './market-parts';
import { PosterMarket } from './poster-market';

/** Outside visibility recorded by hand: competitors, mentions, ratings (feeds come later). */
export default function MarketPage() {
  // The dashboard_poster switch on: the poster Market (plan 2026-12-14-ops-poster-platform), with
  // the same reads, form and archive.
  if (useOpsPosterOn()) return <PosterMarket />;
  return <TodaysMarket />;
}

function TodaysMarket() {
  const id = useId();
  const access = useOpsAccess();
  const { entries, setChosen, series, options, current, reload, archive } =
    useMarket();
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Market</h1>
      <p className="tm-hint">
        Outside observations recorded by hand, each with its source. Automatic
        feeds (social listening, search, app stores) come later.
      </p>
      {can(access, 'market.edit') && <AddObservation onSaved={reload} />}
      {!entries && <Skeleton label="Loading observations" />}
      {entries?.length === 0 && (
        <EmptyWell title="No observations yet">
          <p>Add the first one above, for example a competitor’s fee.</p>
        </EmptyWell>
      )}
      {current && (
        <Card className="settings-section">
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
        </Card>
      )}
      {entries && entries.length > 0 && (
        <Card className="settings-section">
          <h2>All observations</h2>
          <div
            className="ops-table-wrap"
            role="region"
            aria-label="Observations"
            tabIndex={0}
          >
            <table className="ops-table ops-table--stack">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Category</th>
                  <th scope="col">Name</th>
                  <th scope="col">Measured</th>
                  <th scope="col">Value</th>
                  <th scope="col">Source</th>
                  {can(access, 'market.edit') && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Date">{entry.observedOn}</td>
                    <td data-label="Category">{CATEGORIES[entry.category]}</td>
                    <td data-label="Name">{entry.name}</td>
                    <td data-label="Measured">{entry.metric}</td>
                    <td data-label="Value">
                      {entry.value ?? entry.text ?? '—'}
                    </td>
                    <td data-label="Source">
                      <a
                        href={entry.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Source
                        <span className="sr-only"> for {entry.name}</span>
                      </a>
                    </td>
                    {can(access, 'market.edit') && (
                      <td className="ops-table__action">
                        <Button
                          variant="quiet"
                          onClick={() => void archive(entry.id)}
                        >
                          Archive
                          <span className="sr-only">
                            {' '}
                            {entry.name} {entry.observedOn}
                          </span>
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
