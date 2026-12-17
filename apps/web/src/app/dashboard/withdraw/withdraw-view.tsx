'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { WithdrawalRow } from '@tipme/contracts';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
  WITHDRAW_SPLIT_COPY,
} from '@tipme/contracts/copy';
import {
  Button,
  InputField,
  Lamp,
  Skeleton,
  Slip,
  Stamp,
  StandingWarning,
  Steps,
  Surface,
} from '@tipme/ui';
import type { StampTone } from '@tipme/ui';
import {
  CollectHeldNotes,
  withAmount,
} from '@/components/dashboard/collect-status';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { dateOf, dayKey, timeOf } from '@/lib/lagos-time';
import { bankLine } from '@/lib/withdrawal-bank';
import {
  collectDelayLine,
  collectDailyLine,
  TOO_SMALL,
  firstWithdrawalRowNote,
  FEE_DIFFERENCE_NOTE,
  partsView,
} from '@/lib/withdraw-state';
import { ExtraNotices, PartList } from '@/components/dashboard/withdraw-parts';
import { Money } from '@/components/money';
import { CollectBankForm } from './collect-bank-form';
import { useWithdraw } from './use-withdraw';

// Today's Withdraw page. Its state, reads and request live in useWithdraw() (shared with the
// poster Withdraw behind dashboard_poster); this file only shows them, as before.

const requested = (iso: string) =>
  dayKey(iso) === dayKey(new Date().toISOString())
    ? `Requested today at ${timeOf(iso)}.`
    : `Requested ${dateOf(iso)}.`;

/** The three steps a withdrawal's lamps light, one by one, from the API's state only. */
const STEPS = ['Requested', 'Sent to our payment partner', 'Paid'] as const;

/**
 * What a withdrawal row says, only from the state the API reports. `stamp` is the tone of the
 * row's stamp; `steps` is how many of the three STEPS are filled.
 */
function describe(row: WithdrawalRow): {
  label: string;
  stamp: StampTone;
  steps: number;
  note: string;
} {
  switch (row.state) {
    case 'sent':
      return {
        label: 'Paid',
        stamp: 'ok',
        steps: 3,
        note: dateOf(row.paidAt ?? row.requestedAt),
      };
    case 'failed':
      return {
        label: 'Failed',
        stamp: 'bad',
        steps: 0,
        note: `${dateOf(row.requestedAt)}. It didn’t go through, so the money is back in your balance.`,
      };
    case 'reversed':
      return {
        label: 'Reversed',
        stamp: 'bad',
        steps: 0,
        note: `${dateOf(row.requestedAt)}. The payment was reversed. Your balance shows where the money is.`,
      };
    case 'in_review':
      return {
        label: 'Being checked',
        stamp: 'wait',
        steps: 2,
        note: `${requested(row.requestedAt)} Our payment partner is checking it.`,
      };
    case 'processing':
      return {
        label: 'On its way',
        stamp: 'wait',
        steps: 2,
        note: `${requested(row.requestedAt)} Sent to our payment partner.`,
      };
    default:
      return {
        label: 'Requested',
        stamp: 'wait',
        steps: 1,
        note: `${requested(row.requestedAt)} Waiting to be sent.`,
      };
  }
}

function History({
  rows,
  failed,
  refreshFailed,
  next,
  onMore,
}: {
  rows: WithdrawalRow[] | null;
  failed: boolean;
  refreshFailed: boolean;
  next: string | null;
  onMore: () => void;
}) {
  return (
    <section className="withdraw__history" aria-labelledby="withdraw-history">
      <h2 id="withdraw-history">Your withdrawals</h2>
      {rows === null ? (
        <p className="tm-hint">
          {failed ? 'We couldn’t load your withdrawals.' : 'Loading…'}
        </p>
      ) : rows.length === 0 ? (
        <p className="tm-hint">Withdrawals you make will be listed here.</p>
      ) : (
        <ol className="withdraw__rows">
          {rows.map((row) => {
            const view = describe(row);
            const split = partsView(row.parts);
            const open = view.steps > 0 && view.steps < 3;
            const bank = bankLine(row.bank);
            const first = firstWithdrawalRowNote(row, rows, next);
            // History, not news: a row has no live role, so nothing here is announced.
            return (
              <li key={row.payoutId} className="withdraw__row" data-open={open}>
                <span className="withdraw__amount">
                  <Money minor={row.amountMinor} />
                </span>
                <Stamp tone={view.stamp}>{split?.label ?? view.label}</Stamp>
                {open && (
                  <Steps
                    className="withdraw__steps"
                    labels={STEPS}
                    filled={view.steps}
                  />
                )}
                <p className="withdraw__note">{view.note}</p>
                {first && (
                  <p
                    className="withdraw__note"
                    data-testid="first-withdrawal-row-note"
                  >
                    {first}
                  </p>
                )}
                {split && <PartList parts={split.parts} />}
                {/* Proven: a failed payout is released and its amount no longer reserved
                    (withdraw-and-audit plan, money-safety proofs). Only on a row the API reports failed. */}
                {row.state === 'failed' && (
                  <p className="withdraw__back">
                    Back in your balance: <Money minor={row.amountMinor} />
                  </p>
                )}
                {bank && <p className="withdraw__bank">{bank}</p>}
              </li>
            );
          })}
        </ol>
      )}
      {rows !== null && refreshFailed && (
        <p role="status" className="tm-hint">
          We couldn’t refresh this list. What you see may be out of date.
        </p>
      )}
      {next && (
        <Button variant="secondary" className="withdraw__more" onClick={onMore}>
          Show more
        </Button>
      )}
    </section>
  );
}

export default function WithdrawPage({
  pilotNotice,
}: {
  /** The pilot notice, rendered on the server (null outside live mode). */
  pilotNotice?: ReactNode;
}) {
  const {
    id,
    copy,
    balance,
    latest,
    collect,
    collectKnown,
    collectFailed,
    collecting,
    reloadCollect,
    banks,
    banksFailed,
    retryBanks,
    allSet,
    reloadAll,
    history: list,
    raw,
    amount,
    error,
    checked,
    unsure,
    done,
    busy,
    type,
    check,
    choose,
    send,
    onItsWay,
    derived,
  } = useWithdraw();

  const summary = balance.data;
  if (balance.error === 'load')
    return (
      <LoadFailed
        title="We couldn’t load your balance"
        onRetry={balance.reload}
      />
    );
  // Whether they are on You collect decides this whole page: a read that failed (anything but
  // "not on it") is a load error, never today's screen shown to a collect recipient.
  if (collectFailed)
    return (
      <LoadFailed
        title="We couldn’t load your balance"
        onRetry={reloadCollect}
      />
    );
  if (!summary || !collectKnown)
    return <Skeleton label="Loading your balance" />;
  const history = (
    <History
      rows={list.rows}
      failed={list.failed}
      refreshFailed={list.refreshFailed}
      next={list.next}
      onMore={list.onMore}
    />
  );
  if (collect && collecting)
    return (
      <div className="dashboard-section withdraw">
        <h1>Withdraw</h1>
        {/* The holding cap was reached: the same words as Home's banner (spec §10). */}
        {collect.paused && (
          <StandingWarning
            title={COLLECT_COPY.pausedRecipient}
            className="withdraw__warning"
          />
        )}
        <div className="withdraw__layout">
          <div className="withdraw__money">
            {(summary.keptMinor !== '0' || summary.refundHeldMinor !== '0') && (
              <p className="withdraw__held">
                <CollectHeldNotes
                  summary={summary}
                  className="withdraw__held-note"
                />
              </p>
            )}
            {collect.readdBank && (
              <p
                className="collect-bank__recheck"
                data-testid="name-recheck-line"
              >
                {COLLECT_NAME_RECHECK_NOTICE.formLine}
              </p>
            )}
            <CollectBankForm
              bank={collect.readdBank ? null : collect.bank}
              read={collect}
              banks={banks}
              banksFailed={banksFailed}
              onRetryBanks={retryBanks}
              onCheckAgain={reloadCollect}
              onAdded={(state) => {
                void reloadCollect();
                if (state === 'verified') reloadAll();
              }}
            />
          </div>
          {history}
        </div>
      </div>
    );
  if (collect && onItsWay)
    return (
      <div className="dashboard-section withdraw">
        <h1>Withdraw</h1>
        {onItsWay.warning && (
          <StandingWarning
            title={onItsWay.warning.title}
            className="withdraw__warning"
          >
            {onItsWay.warning.body}
          </StandingWarning>
        )}
        {allSet && (
          <Slip
            tone="done"
            title={COLLECT_COPY.verified}
            className="withdraw__done"
          />
        )}
        <div className="withdraw__layout">
          <div className="withdraw__money">
            <section
              className="withdraw__meter"
              aria-labelledby={`${id}-coming`}
            >
              <h2 id={`${id}-coming`} className="withdraw__cap">
                {onItsWay.figure.caption}
              </h2>
              <p
                className="withdraw__figure"
                data-testid="withdraw-collect-figure"
              >
                <Money minor={onItsWay.figure.minor} />
              </p>
              <p className="withdraw__lamp">
                <Lamp tone={onItsWay.lamp.tone} />
                {onItsWay.lamp.text}
              </p>
              {onItsWay.lines.map((line) => (
                <p key={line} className="withdraw__fine">
                  {line}
                </p>
              ))}
              {onItsWay.bank && (
                <p className="withdraw__chip">
                  <span>{onItsWay.bank}</span>
                  <Link href="/dashboard/settings#get-paid">Change</Link>
                </p>
              )}
              {pilotNotice}
            </section>
          </div>
          {history}
        </div>
      </div>
    );
  // The quote still loading (useWithdraw: a quote that failed to refresh is never read as a yes).
  if (!derived) return <Skeleton label="Loading your balance" />;
  const {
    state,
    ready,
    available,
    withdrawable,
    chosen,
    tooSmall,
    shortcuts,
    smallest,
    figures,
    covered,
    lamp,
    feeLine,
    firstNote,
    readyWithMoney,
    notice,
  } = derived;
  const noticeLink = notice.href && notice.linkLabel && (
    <Link href={notice.href}>{notice.linkLabel}</Link>
  );
  return (
    <div className="dashboard-section withdraw">
      <h1>Withdraw</h1>
      {state.place === 'warning' && (
        <StandingWarning title={notice.title} className="withdraw__warning">
          {notice.body}
        </StandingWarning>
      )}
      {allSet && (
        <Slip
          tone="done"
          title={COLLECT_COPY.verified}
          className="withdraw__done"
        />
      )}
      {done && (
        <Slip
          tone="done"
          title="Withdrawal requested"
          className="withdraw__done"
        >
          <span className="money">{done.amount}</span>
          {copy.withdrawDoneSuffix}{' '}
          <Link href="/dashboard">Back to your dashboard</Link>
          {done.parts && (
            <>
              <span
                className="withdraw__split"
                data-testid="withdraw-split-done"
              >
                {WITHDRAW_SPLIT_COPY.mayArrive(done.parts.length)}
              </span>
              <PartList parts={done.parts} />
            </>
          )}
        </Slip>
      )}
      <div className="withdraw__layout">
        <div className="withdraw__money">
          <section
            className="withdraw__meter"
            aria-labelledby={`${id}-available`}
          >
            <h2 id={`${id}-available`} className="withdraw__cap">
              Available
            </h2>
            <p className="withdraw__figure" data-testid="withdraw-available">
              <Money minor={summary.availableMinor} />
            </p>
            {lamp && (
              <p className="withdraw__lamp">
                <Lamp tone={lamp.tone} />
                {lamp.text}
              </p>
            )}
            {readyWithMoney && feeLine && (
              <p className="withdraw__fine">{feeLine}</p>
            )}
            {/* You collect (spec §2.1 step 6, §8): what is still on its way or held for a refund, and the
                first cap. */}
            {(summary.onItsWayMinor !== '0' ||
              summary.refundHeldMinor !== '0') && (
              <p className="withdraw__fine">
                <CollectHeldNotes
                  summary={summary}
                  className="withdraw__held-note"
                />
              </p>
            )}
            {collectDelayLine(collect) && (
              <p className="withdraw__fine" data-testid="collect-delay">
                {collectDelayLine(collect)}
              </p>
            )}
            {collectDailyLine(collect) && (
              <p className="withdraw__fine" data-testid="collect-daily-limit">
                {collectDailyLine(collect)}
              </p>
            )}
            {collect?.firstWithdrawalCapMinor && (
              <p className="withdraw__fine" data-testid="first-withdrawal-cap">
                {withAmount(
                  COLLECT_COPY.firstWithdrawalCap,
                  collect.firstWithdrawalCapMinor,
                )}
              </p>
            )}
            {state.place === 'instrument' && !readyWithMoney && (
              <p className="withdraw__fine">
                {notice.body}
                {noticeLink && <> {noticeLink}</>}
                {state.kind === 'needs_check' && (
                  <>
                    {' '}
                    <Button
                      variant="secondary"
                      onClick={() => void latest.reload()}
                    >
                      Check again
                    </Button>
                  </>
                )}
              </p>
            )}
            {state.review && (
              <p className="withdraw__lamp">
                <Lamp tone="amber" />
                Being checked. {state.review}
              </p>
            )}
            {ready && (
              <p className="withdraw__chip">
                <span>{bankLine(ready.destination)}</span>
                {/* Get paid shows a collect recipient the You collect form (name check, step-up). */}
                <Link href="/dashboard/settings#get-paid">Change</Link>
              </p>
            )}
            {pilotNotice}
          </section>
          {state.place === 'slip' && (
            <Slip
              tone="neutral"
              stamp={state.stamp}
              title={notice.title}
              actions={
                notice.href &&
                notice.linkLabel && (
                  <Link
                    className="tm-button tm-button--continue"
                    href={notice.href}
                  >
                    {notice.linkLabel}
                  </Link>
                )
              }
            >
              {notice.body}
            </Slip>
          )}
          <ExtraNotices notices={state.extraNotices} />
          {unsure && (
            <Slip tone="unsure" stamp={'Not\nconfirmed'} title={unsure.title}>
              {unsure.body}
            </Slip>
          )}
          {state.showForm && (
            <Surface material="instrument" className="withdraw__panel">
              <form
                className="withdraw__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
                noValidate
              >
                <InputField
                  id={`${id}-amount`}
                  className="money"
                  label="Amount (NGN)"
                  inputMode="decimal"
                  autoComplete="off"
                  value={raw}
                  onChange={(event) => type(event.target.value)}
                  onBlur={check}
                  onKeyDown={(event) => {
                    // The Withdraw key is disabled for an amount that can't go, so Enter doesn't
                    // submit: it still checks the amount, as leaving the field does.
                    if (event.key === 'Enter') check();
                  }}
                  error={error || (checked && tooSmall ? TOO_SMALL : undefined)}
                />
                {withdrawable > BigInt(0) && (
                  <div
                    role="group"
                    aria-label="Quick amounts"
                    className="withdraw__keys"
                  >
                    {shortcuts.map((minor) => (
                      <button
                        key={minor.toString()}
                        type="button"
                        className="withdraw__key"
                        aria-pressed={chosen === minor}
                        onClick={() => choose(minor)}
                      >
                        <Money minor={minor} />
                      </button>
                    ))}
                    <button
                      type="button"
                      className="withdraw__key"
                      aria-pressed={chosen === withdrawable}
                      onClick={() => choose(withdrawable)}
                    >
                      Everything
                    </button>
                  </div>
                )}
                {ready && (
                  <section aria-label="Summary">
                    <dl className="withdraw__summary">
                      <dt>Transfer fee</dt>
                      <dd data-testid="transfer-fee">
                        {figures ? (
                          figures.feePaidBy === 'tipme' ? (
                            'Free'
                          ) : (
                            <Money minor={figures.feeMinor} />
                          )
                        ) : (
                          '—'
                        )}
                      </dd>
                      <dt>You’ll receive</dt>
                      <dd data-testid="you-receive">
                        {figures ? <Money minor={figures.receiveMinor} /> : '—'}
                      </dd>
                      <dt>Balance afterwards</dt>
                      <dd data-testid="balance-afterwards">
                        {covered && chosen !== null ? (
                          <Money minor={available - chosen} />
                        ) : (
                          '—'
                        )}
                      </dd>
                    </dl>
                  </section>
                )}
                {figures && chosen !== null && state.partsFor(chosen) > 1 && (
                  <p className="tm-hint" data-testid="withdraw-split-hint">
                    {WITHDRAW_SPLIT_COPY.mayArrive(state.partsFor(chosen))}
                  </p>
                )}
                {firstNote && (
                  <p className="tm-hint" data-testid="first-withdrawal-note">
                    {firstNote}
                  </p>
                )}
                <Button
                  type="submit"
                  variant="continue"
                  disabled={
                    busy || !state.canWithdraw || (amount !== null && !covered)
                  }
                  aria-busy={busy}
                >
                  {amount ? (
                    <span>
                      Withdraw <Money minor={amount} />
                    </span>
                  ) : (
                    'Withdraw'
                  )}
                </Button>
                {figures?.feePaidBy === 'user' && (
                  <p className="tm-hint">{FEE_DIFFERENCE_NOTE}</p>
                )}
                <p className="tm-hint">
                  Once sent, a withdrawal can’t be cancelled. The smallest
                  withdrawal is <span className="money">{smallest}</span>, or
                  your whole balance if it’s less.
                </p>
              </form>
            </Surface>
          )}
        </div>
        {history}
      </div>
    </div>
  );
}
