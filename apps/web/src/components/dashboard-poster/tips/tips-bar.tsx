'use client';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { tipsChips } from '@/lib/poster-tips';
import { useOnline } from '@/components/use-online';
import { buzz } from '../effects';
import { useRopeMode } from './use-rope-mode';

/** Why CSV and Load more wait while the device is offline. */
export const OFFLINE_REASON = 'Try again when you’re back online';

const icon = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/**
 * The filter bar (reference .lbar): counted chips, ropes or the wall, search and CSV. It shows even
 * with no tips. The chips and their counts are the API's, so each count is what its filter lists.
 */
export function TipsBar({ model }: { model: TipsModel }) {
  const [ropes, setRopes] = useRopeMode();
  const chips = tipsChips(model.totals.data);
  const online = useOnline();
  return (
    <>
      <div className="dpt-bar dp-rv">
        <div className="dpt-chips" role="group" aria-label="Filter tips">
          {chips.map((chip) => (
            <button
              key={chip.value}
              type="button"
              className="dpt-chipbtn"
              aria-pressed={model.filter === chip.value}
              onClick={() => model.setFilter(chip.value)}
            >
              {chip.label}{' '}
              {chip.count !== null && <span className="n">{chip.count}</span>}
            </button>
          ))}
        </div>
        <div
          className="dpt-seg"
          role="group"
          aria-label="How tips are laid out"
        >
          {(
            [
              [true, 'On ropes'],
              [false, 'No ropes'],
            ] as const
          ).map(([on, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={ropes === on}
              onClick={() => {
                if (ropes !== on) buzz(6);
                setRopes(on);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="dpt-find">
          {model.canSearch && (
            <div className="dpt-inpwrap">
              <span>
                <svg {...icon}>
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" />
                </svg>
              </span>
              <input
                type="search"
                aria-label="Search tips"
                placeholder="Search names and notes"
                autoComplete="off"
                maxLength={100}
                value={model.query}
                onChange={(e) => model.setQuery(e.target.value)}
              />
            </div>
          )}
          <button
            type="button"
            className="dp-pill dp-pill-black dpt-csv"
            disabled={!online}
            title={online ? undefined : OFFLINE_REASON}
            onClick={() => void model.downloadCsv()}
          >
            <svg {...icon}>
              <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
            </svg>
            CSV
            {!online && <span className="dp-sr">. {OFFLINE_REASON}</span>}
          </button>
        </div>
      </div>
      <p role="status" className="dpt-status">
        {model.download}
      </p>
      <p role="status" className="dpt-status">
        {model.error === 'refresh' ? 'Couldn’t refresh' : ''}
        {model.items && model.items.length === 0 && model.searched ? (
          <span className="dp-sr">No tips match “{model.searched}”.</span>
        ) : null}
      </p>
    </>
  );
}
