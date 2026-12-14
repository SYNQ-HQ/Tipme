'use client';
import { useRef, useState } from 'react';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  GiantNaira,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { who } from '@/components/ops/pro-price-card';
import { when } from '@/lib/ops-client';
import { PosterPriceCard } from '../../pro-price/poster-prices';
import { GivingLoadFailed, GivingPills } from '../giving-poster-parts';
import { GIVING_PRO_WORDS, useGivingProPrice } from './use-giving-pro-price';

// The admin Giving Pro price in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in
// the reference: built as Prices is (SCREENS.prices), with its card. Presentation only: the read,
// the ₦500 steps within the server's limits, the checks, the fresh code and the request are today's
// (use-giving-pro-price.ts, usePriceChange).

const HI = 'One month of Giving Pro costs';

export function PosterGivingProPrice() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, load } = useGivingProPrice();
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  return (
    <div ref={root} className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Giving Pro price"
        chip="Giving Pro price"
        hi={HI}
        big={
          state && !state.current ? (
            <div className="ops-big dp-rl">Not set</div>
          ) : (
            <GiantNaira
              minor={state?.current?.amountMinor ?? null}
              label={HI}
            />
          )
        }
        say={{
          text: 'A change applies to new months. It waits for a second person.',
          highlight: 'new months',
        }}
        sticker={{ kind: 'coin', tilt: -10, symbol: '₦' }}
      />
      {stamp}
      <GivingPills />
      {state === null && (
        <GivingLoadFailed
          title="Couldn’t load the price"
          onRetry={() => void load()}
        >
          Your role may not include it, Giving may be off, or the connection
          failed.
        </GivingLoadFailed>
      )}
      {state === undefined && (
        <p className="ops-mute" role="status">
          Loading the price
        </p>
      )}
      {outcome && state && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      {state && (
        <>
          {!state.current && (
            <p className="ops-since ops-after dp-rv">
              <b>Not on sale yet.</b> No price has been set, so organisations
              can’t buy Giving Pro. Set one below to put it on sale.
            </p>
          )}
          <div className="ops-grid">
            <PosterPriceCard
              words={GIVING_PRO_WORDS}
              state={state}
              onChanged={load}
              onOutcome={(next) => {
                setOutcome(next);
                if (next.kind === 'waiting') fire('SENT FOR APPROVAL');
              }}
            />
          </div>
          <p className="ops-since ops-after dp-rv">
            What one month of Giving Pro costs an organisation, shown in Giving
            → Plan. A change applies to new months only.
          </p>
          <OpsCard title="History">
            {state.history.length === 0 ? (
              <p className="ops-mute">
                No price yet. Prices appear here once set.
              </p>
            ) : (
              <OpsTable
                label="Price history"
                head={['Price', 'From', 'Who', 'Why']}
                rows={state.history.map((row) => ({
                  key: row.id,
                  cells: [
                    <span key="p">
                      <Money minor={BigInt(row.amountMinor)} /> a month
                    </span>,
                    when(row.effectiveFrom),
                    who(row),
                    <span key="r" className="ops-wrap">
                      {row.reason}
                    </span>,
                  ],
                }))}
              />
            )}
          </OpsCard>
        </>
      )}
    </div>
  );
}
