'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  CollectHeldNotes,
  withAmount,
} from '@/components/dashboard/collect-status';
import { Money } from '@/components/money';
import {
  withdrawActions,
  type PosterWithdrawPhase,
} from '@/lib/poster-withdraw';
import {
  blockedView,
  collectBankView,
  type StateView,
} from '@/lib/poster-withdraw-states';
import { collectDailyLine, collectDelayLine } from '@/lib/withdraw-state';
import { LowerIcon } from '../lower/icons';
import { useShareLink } from '../use-share-link';
import { AddBankSheet } from './add-bank-sheet';
import { BankCard } from './bank-card';
import { StateBanner, StateIcon } from './state-banner';

const GET_PAID = '/dashboard/settings#get-paid';
/** The reference's add-bank pill, with its plus (every-screen.html 1533). */
const ADD_BANK = 'Add a bank account';

/**
 * Every Withdraw screen where nothing can be sent yet, as the reference's compositions
 * (every-screen.html #/withdraw 1532–1540): the balance figure, one banner, the empty block, one
 * white pill. You collect adds its bank in the add-bank sheet; money on its way is said with the
 * figure, an amber tag and where withdrawals go. Words from withdrawState().notice and the copy
 * constants only (lib/poster-withdraw-states.ts); reads and requests from useWithdraw().
 */
export function StatePanel({
  model,
  phase,
  pilotNotice,
  online,
}: {
  model: WithdrawModel;
  phase: Exclude<PosterWithdrawPhase, 'failed' | 'loading' | 'amount'>;
  pilotNotice?: ReactNode;
  online: boolean;
}) {
  // Offline, add-bank and check again wait and say why (Task 7).
  const { reason } = withdrawActions({ online, phase });
  const { collect, onItsWay, derived, balance, allSet } = model;
  const summary = balance.data;
  const [adding, setAdding] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const { share, shared } = useShareLink();

  // Check again reads once at a time: the pill waits for the answer.
  const checkAgain = async (reload: () => Promise<void>) => {
    setRechecking(true);
    await reload();
    setRechecking(false);
  };
  const allSetBanner = allSet && (
    <StateBanner icon="shield" title={COLLECT_COPY.verified} />
  );

  if (phase === 'collect-bank' && collect) {
    const view = collectBankView(collect);
    return (
      <div className="dpw-main dpw-state">
        {/* The holding cap was reached: the same words as Home's banner (spec §10). */}
        {collect.paused && (
          <StateBanner icon="pause" title={COLLECT_COPY.pausedRecipient} />
        )}
        {summary &&
          (summary.keptMinor !== '0' || summary.refundHeldMinor !== '0') && (
            <p className="dpw-fine">
              <CollectHeldNotes summary={summary} className="dpw-held-note" />
            </p>
          )}
        <Composition
          view={view}
          busy={rechecking}
          reason={reason}
          onAddBank={() => setAdding(true)}
          onCheckAgain={() => void checkAgain(model.reloadCollect)}
          onShare={() => void share()}
          shared={shared}
        />
        <AddBankSheet
          open={adding}
          onClose={() => setAdding(false)}
          model={model}
        />
      </div>
    );
  }

  if (phase === 'collect-coming' && onItsWay)
    return (
      <div className="dpw-main dpw-state">
        {onItsWay.warning && (
          <StateBanner
            icon="pause"
            title={onItsWay.warning.title}
            body={onItsWay.warning.body}
          />
        )}
        {allSetBanner}
        <section className="dpw-fig" aria-labelledby={`${model.id}-coming`}>
          <h2 id={`${model.id}-coming`} className="dpw-cap">
            {onItsWay.figure.caption}
          </h2>
          <p className="dpw-big" data-testid="withdraw-collect-figure">
            <Money minor={onItsWay.figure.minor} />
          </p>
        </section>
        {onItsWay.lamp.tone === 'amber' ? (
          <p className="dpw-tag dpw-tag-warn">
            <i className="dpw-dot" aria-hidden="true" />
            {onItsWay.lamp.text}
          </p>
        ) : (
          <p className="dpw-fine">{onItsWay.lamp.text}</p>
        )}
        {onItsWay.lines.map((line) => (
          <p key={line} className="dpw-fine">
            {line}
          </p>
        ))}
        {onItsWay.bank && (
          <BankCard
            line={onItsWay.bank}
            name={collect?.bank?.accountName}
            href={GET_PAID}
          />
        )}
        {pilotNotice}
      </div>
    );

  if (!derived || !summary) return null;
  const { state, quote } = derived;
  const view = blockedView(state, summary.availableMinor, quote);
  // A pause is a standing warning: said first, above everything (today's StandingWarning).
  const warningFirst = state.place === 'warning';
  const delay = collectDelayLine(collect);
  const daily = collectDailyLine(collect);
  return (
    <div className="dpw-main dpw-state">
      {warningFirst && view.banner && <Banner view={view} />}
      {allSetBanner}
      <Composition
        view={warningFirst ? { ...view, banner: null } : view}
        busy={rechecking}
        reason={reason}
        onAddBank={() => undefined}
        onCheckAgain={() => void checkAgain(model.latest.reload)}
        onShare={() => void share()}
        shared={shared}
        figureLines={
          <>
            {(summary.onItsWayMinor !== '0' ||
              summary.refundHeldMinor !== '0') && (
              <p className="dpw-fine">
                <CollectHeldNotes summary={summary} className="dpw-held-note" />
              </p>
            )}
            {delay && (
              <p className="dpw-fine" data-testid="collect-delay">
                {delay}
              </p>
            )}
            {daily && (
              <p className="dpw-fine" data-testid="collect-daily-limit">
                {daily}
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
          </>
        }
      />
      {/* A ready quote's notices (spec §6), as banners. */}
      {state.extraNotices.map((notice) => (
        <StateBanner
          key={notice.body}
          icon="info"
          title={notice.title}
          body={notice.body}
          testId="withdraw-extra-notice"
          action={
            notice.href &&
            notice.linkLabel && (
              <Link className="dp-banner-pill" href={notice.href}>
                {notice.linkLabel}
              </Link>
            )
          }
        />
      ))}
      {state.review && (
        <p className="dpw-tag dpw-tag-warn">
          <i className="dpw-dot" aria-hidden="true" />
          Being checked. {state.review}
        </p>
      )}
      {pilotNotice}
    </div>
  );
}

function Banner({ view }: { view: StateView }) {
  if (!view.banner) return null;
  return (
    <StateBanner
      icon={view.banner.icon}
      title={view.banner.title}
      body={view.banner.body}
      tag={view.banner.tag}
    />
  );
}

/** A state's figure, banner, empty block and action, in the reference's order. */
function Composition({
  view,
  busy,
  reason,
  onAddBank,
  onCheckAgain,
  onShare,
  shared,
  figureLines,
}: {
  view: StateView;
  busy: boolean;
  /** Why the add-bank and check-again pills wait (offline), read with the label. */
  reason: string | null;
  onAddBank: () => void;
  onCheckAgain: () => void;
  onShare: () => void;
  shared: string;
  figureLines?: ReactNode;
}) {
  const { figure, empty, action } = view;
  return (
    <>
      {figure && (
        <div className="dpw-fig">
          <span className="dpw-cap">{figure.caption}</span>
          <p className="dpw-big" data-testid="withdraw-available">
            <Money minor={figure.minor} />
          </p>
        </div>
      )}
      {figure && figureLines}
      <Banner view={view} />
      {empty && (
        <div className="dpw-empty">
          <b>{empty.title}</b>
          <span className="dpw-mute">{empty.body}</span>
          <button type="button" className="dp-lpill" onClick={onShare}>
            <LowerIcon name="share" />
            Share my link
          </button>
          <p role="status" className="dpw-mute">
            {shared}
          </p>
        </div>
      )}
      {!figure && figureLines}
      {action?.kind === 'link' && (
        <Link className="dpw-spill" href={action.href}>
          {action.label === ADD_BANK && <StateIcon name="plus" />}
          {action.label}
        </Link>
      )}
      {action?.kind === 'add-bank' && (
        <button
          type="button"
          className="dpw-spill"
          disabled={reason !== null}
          title={reason ?? undefined}
          onClick={onAddBank}
        >
          <StateIcon name="plus" />
          {ADD_BANK}
          {reason && <span className="dp-sr">. {reason}</span>}
        </button>
      )}
      {action?.kind === 'check-again' && (
        <button
          type="button"
          className="dpw-spill"
          disabled={busy || reason !== null}
          aria-busy={busy}
          title={reason ?? undefined}
          onClick={onCheckAgain}
        >
          Check again
          {reason && <span className="dp-sr">. {reason}</span>}
        </button>
      )}
    </>
  );
}
