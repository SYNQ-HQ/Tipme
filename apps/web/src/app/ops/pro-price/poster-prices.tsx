'use client';
import { useId, useRef, useState } from 'react';
import type { OpsProPrice } from '@tipme/contracts';
import { Banner } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  ConfirmSheet,
  GiantNaira,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import {
  PLAN_WORD,
  type PriceCardWords,
  usePriceChange,
  who,
} from '@/components/ops/pro-price-card';
import { mergedHistory, PLANS, usePrices } from '@/components/ops/use-prices';
import { when } from '@/lib/ops-client';
import { oldPriceFromInput } from '@/lib/ops-old-price';

// The admin Prices in the poster style (plan 2026-12-14-ops-poster-money; reference/admin.html
// SCREENS.prices and OHOLD.price). Presentation only: the reads, the ₦500 steps within the server's
// limits, the checks, the fresh code and the request are today's (use-prices.ts, usePriceChange).

const HI = 'One month of Pro costs';

export function PosterPrices() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { states, failed, loaded, load } = usePrices();
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const personal = states.personal;
  const shown = [states.personal, states.business].filter(
    (state): state is OpsProPrice => state !== undefined,
  );
  const history = mergedHistory(shown);
  const told = (state: ActionOutcomeState) => {
    setOutcome(state);
    if (state.kind === 'waiting') fire('SENT FOR APPROVAL');
  };

  return (
    <div ref={root} className="dp ops-now ops-money-poster">
      <PosterHead
        title="Prices"
        chip="Prices · needs a fresh code"
        hi={HI}
        big={
          loaded && !failed && personal && !personal.current ? (
            <div className="ops-big dp-rl">Not set</div>
          ) : (
            <GiantNaira
              minor={failed ? null : (personal?.current?.amountMinor ?? null)}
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
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the prices">
            Your role may not include them, or the connection failed.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void load()}
            >
              Try again
            </button>
          </Banner>
        </div>
      )}
      {!loaded && !failed && (
        <p className="ops-mute" role="status">
          Loading the prices
        </p>
      )}
      {outcome && !failed && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      {/* After a good read, a failed one shows only the error, as today's page does. */}
      {loaded && !failed && personal && (
        <>
          <div className="ops-grid">
            <PosterPriceCard
              words={PLANS.personal}
              state={personal}
              onChanged={load}
              onOutcome={told}
              withOld
            />
            {states.business && (
              <PosterPriceCard
                words={PLANS.business}
                state={states.business}
                onChanged={load}
                onOutcome={told}
                withOld
              />
            )}
          </div>
          <p className="ops-since ops-after dp-rv">
            <b>
              New price applies to the next renewal; the shown price is
              honoured.
            </b>{' '}
            Someone mid-purchase pays what they saw, or is asked to confirm the
            new price. Another qualified person approves each change; a lone
            admin saves it alone, with an alert.
          </p>
          <OpsCard title="History">
            {history.length === 0 ? (
              <p className="ops-mute">
                No changes yet. Prices appear here once set.
              </p>
            ) : (
              <OpsTable
                label="Price history"
                head={['Price', 'Plan', 'From', 'Was', 'Who', 'Why']}
                rows={history.map(({ row, notes }) => ({
                  key: row.id,
                  cells: [
                    <span key="p">
                      <Money minor={BigInt(row.amountMinor)} /> a month
                      {/* The old price (owner, 13 Dec 2026), as today's history says it. */}
                      {notes.old?.kind === 'shows' && (
                        <>
                          {' '}
                          · shows <Money minor={notes.old.minor} /> struck
                          through
                        </>
                      )}
                      {notes.old?.kind === 'removed' && (
                        <> · old price removed</>
                      )}
                    </span>,
                    PLAN_WORD[row.plan],
                    when(row.effectiveFrom),
                    notes.was === null ? (
                      '—'
                    ) : (
                      <Money key="w" minor={notes.was} />
                    ),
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

/**
 * One price as the reference's card: what it is now, the new price in today's ₦500 steps, a
 * required Why, and "Hold to ask for this change" (or Enter) → Are you sure? → today's request.
 * Giving Pro's price (plan 2026-12-14-ops-poster-giving) draws it too. `withOld` adds today's
 * optional old price, shown struck through (owner, 13 Dec 2026: Pro and Business Pro, not Giving).
 */
export function PosterPriceCard({
  words,
  state,
  onChanged,
  onOutcome,
  withOld = false,
}: {
  words: PriceCardWords;
  state: OpsProPrice;
  onChanged: () => Promise<void>;
  onOutcome: (state: ActionOutcomeState) => void;
  withOld?: boolean;
}) {
  const id = useId();
  const change = usePriceChange({ words, state, onChanged, withOld });
  const [reason, setReason] = useState('');
  const live = change.live;
  const liveOld = change.liveOld;
  const [oldText, setOldText] = useState(
    liveOld === null ? '' : String(liveOld / BigInt(100)),
  );
  const [asking, setAsking] = useState(false);
  const oldArg = withOld ? oldText : undefined;
  // What the confirm sheet says of the old price (the hold checked it before the sheet opens).
  const oldAsked = withOld ? oldPriceFromInput(oldText, change.shown) : null;

  return (
    <div className="ops-c6">
      <OpsCard
        title={words.title}
        right={
          <span className="ops-tag" data-testid={`${words.testId}-live`}>
            {live === null ? (
              'Not set'
            ) : (
              <>
                Now&nbsp;
                <Money minor={live} />
                {liveOld !== null && (
                  <>
                    {' '}
                    <del data-testid={`${words.testId}-live-old`}>
                      <span className="sr-only">was </span>
                      <Money minor={liveOld} />
                    </del>
                  </>
                )}
              </>
            )}
          </span>
        }
      >
        <div className="ops-fields">
          <div
            className="ops-field"
            role="group"
            aria-labelledby={`${id}-label`}
          >
            <p id={`${id}-label`} className="ops-lab">
              New price a month
            </p>
            <div className="ops-stepper">
              <button
                type="button"
                className="dp-pill ops-pill-chip ops-pill-sm"
                aria-label="₦500 less"
                disabled={change.atMin}
                onClick={change.less}
              >
                −
              </button>
              <output
                className="ops-inp ops-out"
                aria-live="polite"
                data-testid={`${words.testId}-new`}
              >
                <Money minor={change.shown} />
              </output>
              <button
                type="button"
                className="dp-pill ops-pill-chip ops-pill-sm"
                aria-label="₦500 more"
                disabled={change.atMax}
                onClick={change.more}
              >
                +
              </button>
            </div>
            {state.current && (
              <p className="ops-hint">
                In {words.shownOn} since {when(state.current.effectiveFrom)}
              </p>
            )}
          </div>
          {withOld && (
            <div className="ops-field">
              <label htmlFor={`${id}-old`}>Old price in naira (optional)</label>
              <input
                id={`${id}-old`}
                name="oldPrice"
                className="ops-inp"
                inputMode="numeric"
                aria-describedby={`${id}-old-hint`}
                value={oldText}
                onChange={(event) => setOldText(event.target.value)}
              />
              <p id={`${id}-old-hint`} className="ops-hint">
                Shown struck through next to the price, as a price drop. Must be
                more than the price. Leave it empty for none.
              </p>
            </div>
          )}
          <div className="ops-field">
            <label htmlFor={`${id}-why`}>
              Why? This goes in the audit log.
            </label>
            <textarea
              id={`${id}-why`}
              className="ops-inp ops-why"
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {state.waitingRequestId && !change.outcome && (
            <p className="ops-note">
              <span className="ops-tag ops-warn">Waiting</span> A change is
              waiting in Approvals. The price hasn’t changed yet.
            </p>
          )}
          {change.error && !asking && (
            <p role="alert" className="ops-error">
              <strong>Not done.</strong> {change.error}
            </p>
          )}
          <HoldPill
            label="Hold to ask for this change"
            name={`Hold to ask for this change: ${words.title}`}
            onDone={() => {
              const problem = change.check(reason.trim(), oldArg);
              change.setError(problem ?? '');
              if (!problem) setAsking(true);
            }}
          />
        </div>
      </OpsCard>
      <ConfirmSheet
        open={asking}
        testId={`${words.testId}-confirm`}
        what={
          <>
            Ask for the {words.title} price to be <Money minor={change.shown} />{' '}
            a month, for new months.{' '}
            {live === null ? null : (
              <>
                It is <Money minor={live} /> now.
              </>
            )}
            {oldAsked && oldAsked.ok && (
              <>
                {oldAsked.oldMinor === null ? (
                  ' No old price shown.'
                ) : (
                  <>
                    {' '}
                    Old price shown struck through:{' '}
                    <Money minor={oldAsked.oldMinor} />.
                  </>
                )}
              </>
            )}
          </>
        }
        yes="Yes, ask for it"
        busy={change.busy}
        error={asking ? change.error : ''}
        onClose={() => {
          setAsking(false);
          change.setError('');
        }}
        onYes={() =>
          void change
            .send(reason.trim(), () => setReason(''), oldArg)
            .then((next) => {
              if (!next) return;
              setAsking(false);
              onOutcome(next);
            })
        }
      />
    </div>
  );
}
