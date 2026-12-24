'use client';
import { Banner, Stamp, Tape } from '@/components/dashboard-poster';
import { BarChart, LineChart } from '@/components/ops/charts';
import {
  GiantCount,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { channelRows, visibilityChip } from '@/lib/ops-poster';
import { SHARING, shortDate } from '@/lib/ops-visibility-words';
import { useVisibility } from './use-visibility';

// The admin Visibility in the poster style (plan 2026-12-14-ops-poster-platform; reference/admin.html
// OT.visibility). Presentation only: the 28-day read is today's (use-visibility.ts); nothing here
// changes anything.

const HI = 'Visits:';

export function PosterVisibility() {
  const { data, failed, read } = useVisibility();
  const v = data?.metrics ?? null;
  const share =
    v === null
      ? null
      : v.visits === 0
        ? '—'
        : `${Math.round((v.returningVisits / v.visits) * 100)}%`;
  const channels = v ? channelRows(v.byChannel, v.visits) : [];

  return (
    <div className="dp ops-now ops-platform-poster">
      <PosterHead
        title="Visibility"
        chip={v ? visibilityChip(v.days) : 'Visibility'}
        hi={HI}
        big={
          <GiantCount
            value={v && !failed ? String(v.visits) : '—'}
            label={HI}
          />
        }
        say={{
          text: 'No names, numbers or ids that link visits together. Staff pages are left out.',
          highlight: 'No names, numbers or ids',
        }}
        sticker={{ kind: 'heart', tilt: -10 }}
      >
        {v && !failed && (
          <>
            <p className="ops-since dp-rl">
              {shortDate(v.from)} to {shortDate(v.to)} ({v.days} days).
            </p>
            <div className="dp-stamps dp-rv">
              <Stamp
                label="From supporters who came back"
                value={share}
                change={{
                  text: 'Only known for supporters who chose “Remember my tips”.',
                  tone: '',
                }}
              />
              <Stamp
                label="Tips added to celebrations"
                value={String(v.celebrationTips)}
              />
            </div>
          </>
        )}
      </PosterHead>
      <Tape
        items={channels.map((row) => ({ id: row.key, content: row.from }))}
        tone="black"
        angle={-2.2}
      />
      {(failed || (data && !data.collecting)) && (
        <div className="ops-banners">
          {failed && (
            <Banner icon="info" title="Couldn’t load visibility">
              Your role may not include analytics, or the connection failed.{' '}
              <button
                type="button"
                className="ops-link"
                onClick={() => void read()}
              >
                Try again
              </button>
            </Banner>
          )}
          {data && !data.collecting && !failed && (
            <Banner icon="info" title="Anonymous collection is off">
              These numbers stay empty until the privacy decision (D-07) turns
              collection on.
            </Banner>
          )}
        </div>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading visibility
        </p>
      )}
      {/* After a good read, a failed one shows only the error, as today's page does. */}
      {v && !failed && (
        <>
          <OpsCard title="How visitors arrive">
            {channels.length === 0 ? (
              <p className="ops-mute">No visits yet.</p>
            ) : (
              <OpsTable
                label="How visitors arrive"
                head={['Came from', 'Visits', 'Share']}
                rows={channels.map((row) => ({
                  key: row.key,
                  cells: [row.from, row.visits, row.share],
                }))}
              />
            )}
          </OpsCard>
          <div className="ops-dps-page ops-today">
            <LineChart
              title="Visits per day"
              unit="Visits"
              points={v.visitsPerDay.map((d) => ({
                label: shortDate(d.date),
                value: d.visits,
              }))}
            />
            <BarChart
              title="Sharing"
              unit="Times"
              rows={Object.entries(v.sharing).map(([name, value]) => ({
                label: SHARING[name] ?? name,
                value,
              }))}
            />
            <h2>Most visited pages</h2>
            <p className="tm-hint">Admin only; never published.</p>
            {v.topPages.length === 0 ? (
              <p className="tm-hint">No visits yet.</p>
            ) : (
              <ol className="ops-top">
                {v.topPages.map((page) => (
                  <li key={page.handle}>
                    <a href={`/@${page.handle}`}>@{page.handle}</a>{' '}
                    <span className="tm-hint">{page.visits} visits</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </div>
  );
}
