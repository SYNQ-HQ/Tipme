'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import {
  withdrawActions,
  type PosterWithdrawPhase,
} from '@/lib/poster-withdraw';
import {
  blockedView,
  collectBankView,
  type StateView,
} from '@/lib/poster-withdraw-states';
import { newAccountsBox } from '@/lib/withdraw-state';
import { LowerIcon } from '../lower/icons';
import { useShareLink } from '../use-share-link';
import { AddBankSheet } from './add-bank-sheet';
import { BankCard } from './bank-card';
import { PosterNewAccounts } from './money-total';
import { StateBanner, StateIcon } from './state-banner';
import { AmountText, Hideable } from '../hidden-amount';

const GET_PAID = '/dashboard/settings#get-paid';
/** The reference's add-bank pill, with its plus (every-screen.html 1533). */
const ADD_BANK = 'Add bank account';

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
        {/* The total, its line and its parts are the page's, above (flow fixes #9). */}
        {onItsWay.lamp && (
          <p className="dpw-tag dpw-tag-warn">
            <i className="dpw-dot" aria-hidden="true" />
            <AmountText text={onItsWay.lamp.text} />
          </p>
        )}
        {onItsWay.lines.map((line) => (
          <p key={line} className="dpw-fine">
            <AmountText text={line} />
          </p>
        ))}
        <PosterNewAccounts box={onItsWay.newAccounts} />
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
  const view = blockedView(state, quote);
  // A pause is a standing warning: said first, above everything (today's StandingWarning).
  const warningFirst = state.place === 'warning';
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
        // The first cap only beside a balance (newAccountsBox's rule, both dashboards).
        figureLines={
          <PosterNewAccounts
            box={newAccountsBox(collect, {
              availableMinor: summary.availableMinor,
            })}
          />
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
  const { empty, action } = view;
  return (
    <>
      <Banner view={view} />
      {empty && (
        <div className="dpw-empty">
          <b>
            <Hideable>{empty.title}</Hideable>
          </b>
          <span className="dpw-mute">
            <Hideable>{empty.body}</Hideable>
          </span>
          <button type="button" className="dp-lpill" onClick={onShare}>
            <LowerIcon name="share" />
            Share my link
          </button>
          <p role="status" className="dpw-mute">
            {shared}
          </p>
        </div>
      )}
      {figureLines}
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
