'use client';
import Link from 'next/link';
import { useId } from 'react';
import type { WithdrawalRow } from '@tipme/contracts';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { PartList } from '@/components/dashboard/withdraw-parts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import {
  backMinor,
  outKind,
  outSteps,
  outWords,
  whenAt,
} from '@/lib/redesign-withdraw';
import { firstWithdrawalRowNote, partsView } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Bone, Money, Pair, Steps, Tag } from './parts';

/** Every withdrawal, newest first; each opens its own sheet. */
export function WithdrawHistory({
  model,
  onOpen,
}: {
  model: WithdrawModel;
  onOpen: (payoutId: string) => void;
}) {
  const { rows, failed, refreshFailed, next, onMore } = model.history;
  const id = useId();
  return (
    <section className="dr-card dr-outs" aria-labelledby={id}>
      <h2 id={id}>Your withdrawals</h2>
      {rows === null ? (
        failed ? (
          <div role="alert">
            <p className="dr-quiet">We couldn’t load your withdrawals.</p>
            <button
              type="button"
              className="dr-btn dr-btn--small"
              onClick={model.reloadAll}
            >
              Try again
            </button>
          </div>
        ) : (
          <div role="status" className="dr-bones">
            <span className="sr-only">Loading your withdrawals</span>
            <Bone height={48} />
            <Bone height={48} />
          </div>
        )
      ) : rows.length === 0 ? (
        <p className="dr-quiet">Withdrawals you make will be listed here.</p>
      ) : (
        <ul>
          {rows.map((row) => {
            const words = outWords(row, { first: false });
            const kind = outKind(row);
            const back = backMinor(row);
            return (
              <li key={row.payoutId}>
                <button
                  type="button"
                  className="dr-row dr-outs__row"
                  onClick={() => onOpen(row.payoutId)}
                >
                  <span className="dr-row__words">
                    <b>
                      <Money minor={row.amountMinor} />
                    </b>
                    <small>
                      {whenAt(row.requestedAt)}
                      {row.bank && ` to ${bankLabel(row.bank)}`}
                    </small>
                    {/* A failed payout, or part, is released back (withdraw-money-lines.test.mjs). */}
                    {back !== null && (
                      <small className="dr-outs__back">
                        Back in your balance: <Money minor={back} />
                      </small>
                    )}
                  </span>
                  <span className="dr-row__end">
                    {kind === 'paid' ? (
                      <small className="dr-outs__took">{words.tag.text}</small>
                    ) : (
                      <Tag tone={words.tag.tone}>{words.tag.text}</Tag>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {rows !== null && refreshFailed && (
        <p role="status" className="dr-quiet">
          We couldn’t refresh this list. What you see may be out of date.
        </p>
      )}
      {next && (
        <button
          type="button"
          className="dr-btn dr-btn--full dr-btn--small"
          onClick={onMore}
        >
          Show more
        </button>
      )}
    </section>
  );
}

/** What was asked for, kept until the list has the withdrawal's own row. */
export type JustSent = { row: WithdrawalRow; takenMinor: bigint };

/** One withdrawal: where it is, step by step, and what can be done about it. Follows the list live. */
export function WithdrawalSheet({
  model,
  payoutId,
  sent,
  onClose,
  onRetry,
}: {
  model: WithdrawModel;
  payoutId: string;
  sent: JustSent | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const hidden = useAmountsHidden();
  const { rows, next } = model.history;
  const mine = sent?.row.payoutId === payoutId ? sent : null;
  const row = rows?.find((item) => item.payoutId === payoutId) ?? mine?.row;
  if (!row) return null;
  const kind = outKind(row);
  const words = outWords(row, {
    first: firstWithdrawalRowNote(row, rows, next) !== null,
  });
  const split = partsView(row.parts);
  return (
    <PosterSheet
      open
      onClose={onClose}
      testId="withdrawal-sheet"
      title={
        words.title.amount && !hidden ? (
          <>
            <Money minor={row.amountMinor} /> {words.title.text}
          </>
        ) : words.title.amount ? (
          `Your withdrawal ${words.title.text}`
        ) : (
          words.title.text
        )
      }
    >
      <div role="status">
        <p className="dr-soft">{words.body}</p>
        <dl className="dr-pairs">
          {row.bank && <Pair label="To">{bankLabel(row.bank)}</Pair>}
          <Pair label="Amount">
            <Money minor={row.amountMinor} />
          </Pair>
          {/* Only for the one just asked for: the list doesn't say what was taken or the fee. */}
          {mine && (
            <Pair label="Taken from your balance">
              <Money minor={mine.takenMinor} />
            </Pair>
          )}
        </dl>
        {split && (
          <PartList
            parts={split.parts}
            amount={(minor) => <Money minor={minor} />}
          />
        )}
        <Steps steps={outSteps(row)} />
      </div>
      {mine && model.copy.withdrawNotice && (
        <p className="dr-fine">{model.copy.withdrawNotice}</p>
      )}
      {kind === 'failed' && (
        <>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--full"
            onClick={onRetry}
          >
            Try again
          </button>
          <Link
            className="dr-btn dr-btn--quiet dr-btn--full"
            href="/dashboard/settings#get-paid"
          >
            Change bank account
          </Link>
        </>
      )}
      {kind !== 'paid' && kind !== 'failed' && (
        <Link
          className="dr-btn dr-btn--quiet dr-btn--full"
          href="/dashboard/help"
        >
          Get help with this
        </Link>
      )}
    </PosterSheet>
  );
}
