'use client';
import { useSyncExternalStore } from 'react';
import type { WithdrawalRow } from '@tipme/contracts';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { PartList } from '@/components/dashboard/withdraw-parts';
import { rowLine, rowTag, tapeItems } from '@/lib/poster-withdraw-lower';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { Tape } from '../tape';
import { StateIcon } from './state-banner';
import { Amount, AmountText } from '../hidden-amount';

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribeReduced = (change: () => void) => {
  const query = matchMedia(REDUCED);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
};

/**
 * Reduced motion, as the browser says it. The server (and the first paint) assume it, so the
 * journey's dot only starts moving once the browser has said it may: SMIL's animateMotion ignores
 * CSS, so it is left out rather than stopped.
 */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => matchMedia(REDUCED).matches,
    () => true,
  );
}

/**
 * Below the amount (reference every-screen.html 1549–1554, .wside 581–584): three black cards —
 * Your withdrawals, the tipme → Your bank journey, why money is sometimes held — then the black
 * tape of withdrawals that landed or are on their way. Every row's words come from the state the
 * API reports (lib/poster-withdraw-lower.ts); the money-back line only on a row it reports
 * failed (withdraw-money-lines.test.mjs).
 */
export function WithdrawLower({ model }: { model: WithdrawModel }) {
  const { rows, failed, refreshFailed, next, onMore } = model.history;
  const reduced = useReducedMotion();
  const heading = `${model.id}-history`;
  const tape = tapeItems(rows).map((item) => ({
    id: item.id,
    content: (
      <>
        {item.amountMinor !== null ? (
          <b>
            <Amount minor={item.amountMinor} />
          </b>
        ) : (
          item.lead && <b>{item.lead}</b>
        )}{' '}
        {item.words}
      </>
    ),
  }));
  return (
    <>
      <div className="dpw-side">
        <section className="dp-card" aria-labelledby={heading}>
          <div className="dp-cardhead">
            <h2 id={heading} className="dp-h2">
              Your withdrawals
            </h2>
          </div>
          {rows === null ? (
            <p className="dpw-mute">
              {failed ? 'We couldn’t load your withdrawals.' : 'Loading…'}
            </p>
          ) : rows.length === 0 ? (
            <div className="dpw-wempty">
              <span className="dpw-mute">
                Withdrawals you make will be listed here.
              </span>
            </div>
          ) : (
            <ol className="dpw-wlist">
              {rows.map((row) => (
                <WithdrawalItem
                  key={row.payoutId}
                  row={row}
                  rows={rows}
                  next={next}
                />
              ))}
            </ol>
          )}
          {rows !== null && refreshFailed && (
            <p role="status" className="dpw-mute">
              We couldn’t refresh this list. What you see may be out of date.
            </p>
          )}
          {next && (
            <button
              type="button"
              className="dp-lpill dpw-more"
              onClick={onMore}
            >
              Show more
            </button>
          )}
        </section>
        {/* The journey (reference .jmini 490–491, line 1553): tipme to your bank, a dot running the
            dashed path, still for reduced motion (Flags F6, F9). */}
        <div className="dp-card dpw-journey">
          <div className="dpw-jmini" aria-hidden="true">
            <svg viewBox="0 0 320 70">
              <path
                d="M78 35H242"
                stroke="currentColor"
                strokeOpacity=".4"
                strokeWidth="2"
                strokeDasharray="4 7"
                fill="none"
              />
              <rect
                x="4"
                y="14"
                width="76"
                height="42"
                rx="15"
                fill="#7A32F9"
              />
              <text
                x="42"
                y="41"
                textAnchor="middle"
                fontWeight="800"
                fontSize="16"
                fill="#fff"
              >
                tipme
              </text>
              <rect x="240" y="14" width="76" height="42" rx="15" fill="#fff" />
              <text
                x="278"
                y="40"
                textAnchor="middle"
                fontWeight="800"
                fontSize="12"
                fill="#0b0b0b"
              >
                Your bank
              </text>
              <circle
                r="10"
                cx={reduced ? 80 : undefined}
                cy={reduced ? 35 : undefined}
                fill="#fff"
                stroke="#7A32F9"
                strokeWidth="3.5"
              >
                {!reduced && (
                  <animateMotion
                    dur="2.6s"
                    repeatCount="indefinite"
                    path="M80 35H240"
                  />
                )}
              </circle>
            </svg>
          </div>
          <b>Usually there in about 30 minutes</b>
        </div>
        <div className="dp-card dpw-why">
          <span className="dpw-wav">
            <StateIcon name="shield" />
          </span>
          <div>
            <b>Why money is sometimes held</b>
            <p className="dpw-sub">
              If something needs a second look, or we need to confirm who you
              are, a withdrawal can wait until that’s done. Your money stays
              safe in your balance.
            </p>
          </div>
        </div>
      </div>
      {/* The reference's .ltape.gap: 34px below the cards, 84px above whatever follows. */}
      <div className="dpw-tapegap">
        <Tape items={tape} tone="black" angle={-2.2} />
      </div>
    </>
  );
}

/** One withdrawal (reference .row 160–164 with the bank avatar): amount, when and where, its tag. */
function WithdrawalItem({
  row,
  rows,
  next,
}: {
  row: WithdrawalRow;
  rows: WithdrawalRow[];
  next: string | null;
}) {
  const tag = rowTag(row);
  const split = partsView(row.parts);
  const first = firstWithdrawalRowNote(row, rows, next);
  // History, not news: a row has no live role, so nothing here is announced.
  return (
    <li className="dpw-wrow">
      <span className="dpw-wav">
        <StateIcon name="bank" />
      </span>
      <div className="dpw-wtxt">
        <b className="dpw-wamt">
          <Amount minor={row.amountMinor} />
        </b>
        <small>{rowLine(row)}</small>
        {first && (
          <small data-testid="first-withdrawal-row-note">
            <AmountText text={first} />
          </small>
        )}
        {split && (
          <PartList
            parts={split.parts}
            amount={(minor) => <Amount minor={minor} />}
          />
        )}
        {/* Proven: a failed payout is released and its amount no longer reserved (withdraw-and-
            audit plan, money-safety proofs). Only on a row the API reports failed. */}
        {row.state === 'failed' && (
          <p className="dpw-back">
            Back in your balance: <Amount minor={row.amountMinor} />
          </p>
        )}
      </div>
      <span className={`dpw-tag dpw-tag-${tag.tone}`}>
        {tag.dot && <i className="dpw-dot" aria-hidden="true" />}
        {tag.text}
      </span>
    </li>
  );
}
