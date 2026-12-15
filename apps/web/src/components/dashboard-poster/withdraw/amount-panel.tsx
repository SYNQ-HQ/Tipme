'use client';
import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { COLLECT_COPY, WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { withdrawalMinimumMinor } from '@tipme/domain';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  CollectHeldNotes,
  withAmount,
} from '@/components/dashboard/collect-status';
import { bankLabel } from '@/lib/withdrawal-bank';
import { collectDailyLine, collectDelayLine } from '@/lib/withdraw-state';
import {
  amountHint,
  amountWidthEm,
  quickAmounts,
  withdrawActions,
} from '@/lib/poster-withdraw';
import { PartList } from '@/components/dashboard/withdraw-parts';
import { Banner } from '../banner';
import { NavIcon } from '../nav-icons';
import { buzz, shake } from '../effects';
import { BankCard } from './bank-card';
import { HoldCircle } from './hold-circle';

/**
 * The amount panel (reference #/withdraw `.card.wmain`, COMPONENTS §9–§11): "How much?", the giant
 * field, the quick amounts, the hint, the hold circle, the bank card and Continue. Every number and
 * check is useWithdraw()'s; an amount over what can go, or too small, is refused here (red hint,
 * shake, buzz) and nothing opens. Only an amount with figures goes on to `onContinue`.
 */
export function AmountPanel({
  model,
  pilotNotice,
  online,
  holder,
  onContinue,
  fieldRef,
}: {
  model: WithdrawModel;
  pilotNotice?: ReactNode;
  online: boolean;
  /** The account holder's name, when one is stored (under the bank). */
  holder?: string | null;
  onContinue: () => void;
  /** The amount input, so the page can give it focus back (a blocked send, Try again). */
  fieldRef?: React.Ref<HTMLInputElement>;
}) {
  const field = useRef<HTMLDivElement>(null);
  // "Enter an amount to withdraw.": said only after Continue (or the circle) with nothing typed.
  const [empty, setEmpty] = useState(false);
  const { derived, collect } = model;
  const summary = model.balance.data;
  if (!derived || !summary) return null;
  const {
    state,
    ready,
    available,
    withdrawable,
    chosen,
    tooSmall,
    figures,
    lamp,
    feeLine,
  } = derived;
  const hintId = `${model.id}-hint`;
  const inputId = `${model.id}-amount`;
  const shown = model.raw.replace(/^₦\s*/, '');
  const hint = empty
    ? { text: 'Enter an amount to withdraw.', bad: true }
    : amountHint({
        chosen,
        withdrawable,
        available,
        tooSmallShown: model.checked && tooSmall,
        error: model.error,
      });
  const bank = ready ? bankLabel(ready.destination) : null;
  // Offline, the circle and Continue wait and say why (Task 7).
  const { reason } = withdrawActions({ online, phase: 'amount' });
  const off = reason !== null || !state.canWithdraw || model.busy;

  const refuse = () => {
    if (field.current) shake(field.current);
    buzz([20, 40, 20]);
  };
  // Continue and the circle's tap: the same checks, and the sheet only for an amount that can go.
  const tryContinue = () => {
    if (chosen === null || chosen <= BigInt(0)) {
      setEmpty(true);
      refuse();
      return;
    }
    if (chosen > withdrawable || tooSmall) {
      model.check();
      refuse();
      return;
    }
    if (figures !== null) onContinue();
  };
  const type = (text: string) => {
    setEmpty(false);
    model.type(text);
  };
  const choose = (minor: bigint) => {
    setEmpty(false);
    model.choose(minor);
  };

  return (
    <div className="dpw-main dpw-wmain">
      <label htmlFor={inputId} className="dpw-label">
        How much?
      </label>
      <div className="dpw-amt" ref={field}>
        <span aria-hidden="true">₦</span>
        <input
          ref={fieldRef}
          id={inputId}
          className="money"
          inputMode="numeric"
          autoComplete="off"
          placeholder="0"
          aria-describedby={hintId}
          aria-invalid={hint.bad || undefined}
          value={shown}
          style={{ width: `${amountWidthEm(shown || '0')}em` }}
          onChange={(event) => type(event.target.value)}
          onBlur={model.check}
          onKeyDown={(event) => {
            if (event.key === 'Enter') model.check();
          }}
        />
      </div>
      <div className="dpw-chips" role="group" aria-label="Quick amounts">
        {quickAmounts(withdrawable, withdrawalMinimumMinor()).map((q) => (
          <button
            key={q.label}
            type="button"
            className="dpw-chipbtn"
            aria-pressed={chosen === q.minor}
            onClick={() => choose(q.minor)}
          >
            {q.label}
          </button>
        ))}
      </div>
      <p id={hintId} className="dpw-hint" data-bad={hint.bad || undefined}>
        {hint.text}
      </p>
      {withdrawable < available && lamp && (
        <p className="dpw-fine">{lamp.text}</p>
      )}
      {feeLine && <p className="dpw-fine">{feeLine}</p>}
      {(summary.onItsWayMinor !== '0' || summary.refundHeldMinor !== '0') && (
        <p className="dpw-fine">
          <CollectHeldNotes summary={summary} className="dpw-held-note" />
        </p>
      )}
      {collectDelayLine(collect) && (
        <p className="dpw-fine" data-testid="collect-delay">
          {collectDelayLine(collect)}
        </p>
      )}
      {collectDailyLine(collect) && (
        <p className="dpw-fine" data-testid="collect-daily-limit">
          {collectDailyLine(collect)}
        </p>
      )}
      {collect?.firstWithdrawalCapMinor && (
        <p className="dpw-fine" data-testid="first-withdrawal-cap">
          {withAmount(
            COLLECT_COPY.firstWithdrawalCap,
            collect.firstWithdrawalCapMinor,
          )}
        </p>
      )}
      {state.review && (
        <p className="dpw-tag dpw-tag-warn">
          <i className="dpw-dot" aria-hidden="true" />
          Being checked. {state.review}
        </p>
      )}
      {state.extraNotices.map((notice) => (
        <Banner key={notice.title} icon="info" title={notice.title}>
          {notice.body}
        </Banner>
      ))}
      <HoldCircle
        withdrawable={withdrawable}
        chosen={chosen}
        disabled={off}
        reason={reason}
        onAmount={(minor) => (minor > BigInt(0) ? choose(minor) : type(''))}
        onSend={tryContinue}
      />
      {bank && <BankCard line={bank} name={holder} />}
      {pilotNotice}
      <button
        type="button"
        className="dpw-continue"
        disabled={off}
        title={reason ?? undefined}
        onClick={tryContinue}
      >
        Continue
        {reason && <span className="dp-sr">. {reason}</span>}
      </button>
    </div>
  );
}

/**
 * What a send left on the page, in today's words (withdraw-view.tsx's slips, as poster banners):
 * "Withdrawal requested" after a request that arrived, and "Not confirmed" after one that may have.
 * Shown whatever the panel below is, so withdrawing everything doesn't take the words away.
 */
export function WithdrawOutcome({
  model,
  ended = false,
}: {
  model: WithdrawModel;
  /** The withdrawal just sent reads failed, reversed or partly sent: "on its way" is no longer true. */
  ended?: boolean;
}) {
  const { done, unsure, copy } = model;
  return (
    <>
      {done && !ended && (
        <div className="dp-banner dpw-done" role="status">
          <div className="dp-banner-ic">
            <NavIcon name="withdraw" />
          </div>
          <div className="dp-banner-txt">
            <b>Withdrawal requested</b>
            <small>
              <span className="money">{done.amount}</span>
              {copy.withdrawDoneSuffix}{' '}
              <Link href="/dashboard">Back to your dashboard</Link>
              {done.parts && (
                <>
                  <span className="dpw-split" data-testid="withdraw-split-done">
                    {WITHDRAW_SPLIT_COPY.mayArrive(done.parts.length)}
                  </span>
                  <PartList parts={done.parts} />
                </>
              )}
            </small>
          </div>
        </div>
      )}
      {unsure && (
        <div className="dpw-unsure" role="status">
          <span className="dpw-tag dpw-tag-warn">Not confirmed</span>
          <b>{unsure.title}</b>
          <p>{unsure.body}</p>
        </div>
      )}
    </>
  );
}
