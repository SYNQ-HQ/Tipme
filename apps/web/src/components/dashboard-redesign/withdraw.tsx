'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type { OwnPayoutDestinationState } from '@tipme/contracts';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
} from '@tipme/contracts/copy';
import { CollectBankForm } from '@/app/dashboard/withdraw/collect-bank-form';
import {
  useWithdraw,
  type WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import { usePanel } from '@/components/dashboard/use-panel';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import type { MoneyBreakdown } from '@/lib/money-words';
import { posterWithdrawPhase } from '@/lib/poster-withdraw';
import { BACK, outKind, whenAt } from '@/lib/redesign-withdraw';
import { newAccountsBox, type NewAccountsBox } from '@/lib/withdraw-state';
import { Bone, LoadFailedCard, Money, Pair, Sentence } from './parts';
import { useWithdrawalPin } from './use-withdrawal-pin';
import { AmountForm } from './withdraw-amount';
import { ConfirmWithdrawal } from './withdraw-confirm';
import {
  WithdrawalSheet,
  WithdrawHistory,
  type JustSent,
} from './withdraw-history';
import { PinPanel } from './withdraw-pin';

const GET_PAID = '/dashboard/settings#get-paid';
const HELP = '/dashboard/help';

/**
 * The redesigned Withdraw (approved on the review board, 24 Dec 2026): how much, the PIN, where the
 * money is, and every withdrawal so far. Every read, rule and request is useWithdraw()'s, the hook
 * today's Withdraw calls too, and the PIN's rules are the server's.
 */
export function RedesignWithdraw({
  pilotNotice,
  sheet,
}: {
  pilotNotice?: ReactNode;
  /**
   * Home opens the same steps over itself: only the panel, in a sheet. `follow` is a withdrawal to
   * show instead of the amount ("See why").
   */
  sheet?: { onClose: () => void; follow: string | null };
}) {
  const model = useWithdraw();
  const pin = useWithdrawalPin();
  const online = useOnline();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [sent, setSent] = useState<JustSent | null>(null);
  const [said, setSaid] = useState('');
  const { balance, collect, collecting, onItsWay, latest, derived } = model;
  const phase = posterWithdrawPhase({
    balanceFailed: balance.error === 'load',
    collectFailed: model.collectFailed,
    summaryRead: balance.data !== null,
    collectKnown: model.collectKnown,
    collecting: collect !== null && collecting,
    collectComing: collect !== null && onItsWay !== null,
    quoteSettled: Boolean(latest.data || latest.error || latest.needsCheck),
    readyWithMoney: derived?.readyWithMoney ?? false,
  });
  const settingPin = pin.gate !== 'open' || pin.step !== null;
  // A live re-read that leaves the amount closes the last step, so it never comes back unasked.
  if (confirming && phase !== 'amount') setConfirming(false);

  const reload = async () => {
    await (balance.error === 'load' ? balance.reload() : model.reloadCollect());
  };
  const newest = model.history.rows?.[0] ?? null;
  // Followed from Home until "Try again" goes on to the amount. A row the list has no longer (or
  // knows by its first part) is its newest one.
  const [following, setFollowing] = useState(sheet?.follow ?? null);
  const followed =
    following &&
    (model.history.rows?.find((row) => row.payoutId === following) ?? newest);
  // Null once a bank can be changed again.
  const heldUntil = own.data?.bankChangesFrom ?? null;
  const questioned = BigInt(
    collect?.disputeHeldMinor ?? balance.data?.disputeHeldMinor ?? '0',
  );
  const holder = holderName(
    collect ? collect.bank?.accountName : own.data?.destination?.accountName,
  );

  const waiting = phase === 'loading' || (phase === 'amount' && !pin.known);
  if (sheet && followed)
    return (
      <WithdrawalSheet
        key={followed.payoutId}
        history={model.history}
        payoutId={followed.payoutId}
        changeBank={GET_PAID}
        onClose={sheet.onClose}
        onRetry={() => setFollowing(null)}
      />
    );
  // The withdrawal to follow isn't known yet: never the amount for a moment first.
  const finding = following !== null && model.history.rows === null;
  if (sheet && (phase === 'failed' || waiting || finding))
    return (
      <PosterSheet open onClose={sheet.onClose} title="Withdraw">
        {phase === 'failed' ? (
          <div role="alert">
            <p className="dr-soft">
              That didn’t load. Your money is safe. Check your connection and
              try again.
            </p>
            <button
              type="button"
              className="dr-btn dr-btn--black dr-btn--full"
              onClick={() => void reload()}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="dr-bones" role="status">
            <span className="sr-only">Loading what you can withdraw</span>
            <Bone height={62} />
            <Bone height={44} />
            <Bone height={150} />
            <Bone height={56} />
          </div>
        )}
      </PosterSheet>
    );
  if (phase === 'failed')
    return (
      <>
        <Title />
        <LoadFailedCard onRetry={reload} />
      </>
    );
  if (waiting)
    return (
      <>
        <Title />
        <div className="dr-two" role="status">
          <span className="sr-only">Loading what you can withdraw</span>
          <div className="dr-panel dr-bones">
            <Bone height={24} width="40%" />
            <Bone height={62} />
            <Bone height={44} />
            <Bone height={150} />
            <Bone height={56} />
          </div>
          <div className="dr-card dr-bones">
            <Bone height={24} width="50%" />
            <Bone height={48} />
            <Bone height={48} />
          </div>
        </div>
      </>
    );

  const box =
    phase === 'collect-coming'
      ? (onItsWay?.newAccounts ?? null)
      : newAccountsBox(collect, {
          availableMinor: balance.data?.availableMinor ?? '0',
        });
  const panel = (
    <>
      {model.unsure && (
        <div className="dr-slip" role="status">
          <b>{model.unsure.title}</b>
          {model.unsure.body}
        </div>
      )}
      {phase === 'collect-bank' && (
        <AddBank model={model} hideTitle={sheet !== undefined} />
      )}
      {phase === 'collect-coming' && onItsWay && (
        <>
          <Parts money={model.money} />
          {onItsWay.warning ? (
            <>
              <h2>{onItsWay.warning.title}</h2>
              <p className="dr-soft">{onItsWay.warning.body}</p>
            </>
          ) : (
            <NothingYet
              words={onItsWay.lamp?.text ?? 'Your next tip will be ready here.'}
            />
          )}
          {onItsWay.lines
            // The questioned payment is already said above.
            .filter(
              (line) => questioned === BigInt(0) || !/questioned/.test(line),
            )
            .map((line) => (
              <p key={line} className="dr-fine">
                <Sentence text={line} />
              </p>
            ))}
          <NewAccounts box={box} />
          {onItsWay.bank && <p className="dr-fine">{onItsWay.bank}.</p>}
        </>
      )}
      {phase === 'blocked' && <Blocked model={model} online={online} />}
      {phase === 'amount' &&
        (settingPin ? (
          <PinPanel
            pin={pin}
            onSaved={(isOpen) => setSaid(isOpen ? 'PIN saved' : '')}
          />
        ) : (
          <>
            <h2 id="dr-wd-title">How much?</h2>
            {(model.money?.parts.length ?? 0) > 1 ? (
              <Parts money={model.money} />
            ) : (
              model.money?.readyLine && (
                <p className="dr-soft">
                  <Sentence text={model.money.readyLine} />
                </p>
              )
            )}
            <AmountForm
              model={model}
              online={online}
              holder={holder}
              sending={confirming}
              onContinue={() => {
                setSaid('');
                setConfirming(true);
              }}
            />
            <Link className="dr-panel__link" href={GET_PAID}>
              Change bank account
            </Link>
            <Notices model={model} />
            <NewAccounts box={box} />
          </>
        ))}
    </>
  );
  // The last step, then the withdrawal itself, each a sheet over what is open.
  const steps = (
    <>
      {confirming && phase === 'amount' && !settingPin && (
        <ConfirmWithdrawal
          model={model}
          needsPin={pin.state?.required ?? false}
          online={online}
          onClose={() => setConfirming(false)}
          onPinRefused={() => {
            setConfirming(false);
            void pin.reload();
          }}
          onForgot={() => {
            setConfirming(false);
            pin.setStep('forgot');
          }}
          onSent={(result) => {
            setConfirming(false);
            setSent({
              takenMinor: result.amountMinor,
              row: {
                payoutId: result.payoutId,
                requestedAt: new Date().toISOString(),
                paidAt: null,
                currency: 'NGN',
                amountMinor: result.receiveMinor.toString(),
                state: 'requested',
                bank: derived?.ready?.destination ?? null,
                parts: null,
              },
            });
            setOpen(result.payoutId);
          }}
        />
      )}
      {open && (
        <WithdrawalSheet
          key={open}
          history={model.history}
          payoutId={open}
          sent={sent}
          notice={model.copy.withdrawNotice}
          changeBank={GET_PAID}
          onClose={() => {
            setOpen(null);
            // Sent from Home: done, so its sheet goes too.
            sheet?.onClose();
          }}
          onRetry={() => {
            setOpen(null);
            // After the sheet has given focus back to what opened it.
            window.setTimeout(
              () => document.getElementById(`${model.id}-amount`)?.focus(),
              0,
            );
          }}
        />
      )}
    </>
  );
  const status = model.allSet ? COLLECT_COPY.verified : said;
  if (sheet)
    return (
      <>
        <PosterSheet
          open
          onClose={sheet.onClose}
          title={phase === 'collect-bank' ? 'Add my bank' : 'Withdraw'}
          className="dr-wdsheet"
          testId="withdraw-sheet"
        >
          <p role="status" className="dr-fine">
            {status}
          </p>
          {panel}
          <Link className="dr-panel__link" href="/dashboard/withdraw">
            See all withdrawals
          </Link>
        </PosterSheet>
        {steps}
      </>
    );
  return (
    <>
      <Title />
      {newest && outKind(newest) === 'failed' && (
        <div className="dr-notice" role="alert">
          <span>
            <b>
              <Money minor={newest.amountMinor} /> didn’t reach your bank
            </b>
            {BACK}
          </span>
          <button
            type="button"
            className="dr-btn dr-btn--black dr-btn--small"
            onClick={() => setOpen(newest.payoutId)}
          >
            See why
          </button>
        </div>
      )}
      {heldUntil && (
        <div className="dr-notice">
          <span>
            <b>Bank changes are paused for now</b>
            You changed your sign-in email recently, so for your security your
            bank account can’t be added or changed until {whenAt(heldUntil)}.
          </span>
        </div>
      )}
      {questioned > BigInt(0) && (
        <div className="dr-notice">
          <span>
            <b>A payment to you is being questioned</b>
            We’ve held <Money minor={questioned} /> until it’s settled.
          </span>
        </div>
      )}
      {collect?.paused && (
        <div className="dr-notice">
          <span>{COLLECT_COPY.pausedRecipient}</span>
        </div>
      )}
      <p role="status" className="dr-said-so">
        {status}
      </p>
      <div className="dr-two">
        <div className="dr-panel">
          {panel}
          {pilotNotice}
        </div>
        <div>
          <WithdrawHistory
            history={model.history}
            onReload={model.reloadAll}
            onOpen={setOpen}
          />
          <details className="dr-card dr-why">
            <summary>Why is money sometimes held?</summary>
            <p>
              If something needs a second look, or we need to confirm who you
              are, a withdrawal can wait. Your money stays safe in your balance.
            </p>
          </details>
        </div>
      </div>
      {steps}
    </>
  );
}

const Title = () => (
  <div className="dr-title">
    <h1>Withdraw</h1>
  </div>
);

/** The balance and what it is made of, only the parts there are. */
function Parts({ money }: { money: MoneyBreakdown | null }) {
  if (!money || money.totalMinor === '0') return null;
  return (
    <dl className="dr-pairs dr-parts" data-testid="money-parts">
      <Pair label="Your balance">
        <Money minor={money.totalMinor} />
      </Pair>
      {money.parts.length > 1 &&
        money.parts.map((part) => (
          <Pair
            key={part.key}
            label={
              part.note
                ? `${part.label} (${part.note.toLowerCase()})`
                : part.label
            }
          >
            <Money minor={part.minor} />
          </Pair>
        ))}
    </dl>
  );
}

/** A new account's rules, in one box. */
function NewAccounts({ box }: { box: NewAccountsBox | null }) {
  if (!box) return null;
  return (
    <div className="dr-box" data-testid="new-accounts">
      <b>{box.title}</b>
      <ul>
        {box.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** Beside a usable amount: what part of the balance can't go now, and a withdrawal being checked. */
function Notices({ model }: { model: WithdrawModel }) {
  const { derived } = model;
  if (!derived) return null;
  return (
    <>
      {derived.state.review && (
        <p className="dr-fine">
          A withdrawal is being checked. {derived.state.review}
        </p>
      )}
      {derived.state.extraNotices.map((notice) => (
        <div key={notice.body} className="dr-box">
          <b>{notice.title}</b>
          {notice.body}
          {notice.href && notice.linkLabel && (
            <Link className="dr-panel__link" href={notice.href}>
              {notice.linkLabel}
            </Link>
          )}
        </div>
      ))}
    </>
  );
}

function NothingYet({ words }: { words: string }) {
  const { share, shared } = useShareLink();
  return (
    <>
      <h2>Nothing to withdraw yet</h2>
      <p className="dr-soft">{words}</p>
      <button
        type="button"
        className="dr-btn dr-btn--purple"
        onClick={() => void share()}
      >
        Share my link
      </button>
      <span role="status">{shared}</span>
    </>
  );
}

/** You collect: adding the bank here, and waiting while it is checked. */
function AddBank({
  model,
  hideTitle,
}: {
  model: WithdrawModel;
  /** In a sheet, whose title says it. */
  hideTitle: boolean;
}) {
  const { collect } = model;
  if (!collect) return null;
  const bank = collect.readdBank ? null : collect.bank;
  return (
    <>
      <Parts money={model.money} />
      {bank && bank.state !== 'verified' ? (
        <h2>Checking your bank</h2>
      ) : (
        !hideTitle && <h2>Where should your money go?</h2>
      )}
      {collect.readdBank && (
        <p className="dr-soft">{COLLECT_NAME_RECHECK_NOTICE.formLine}</p>
      )}
      <CollectBankForm
        hideTitle
        bank={bank}
        read={collect}
        bankList={model.bankList}
        onRetryBanks={model.retryBanks}
        onCheckAgain={model.reloadCollect}
        onAdded={(state) => {
          void model.reloadCollect();
          if (state === 'verified') model.reloadAll();
        }}
      />
    </>
  );
}

/** Why nothing can go now, and the one thing to do about it. */
function Blocked({ model, online }: { model: WithdrawModel; online: boolean }) {
  const [busy, setBusy] = useState(false);
  const { derived, money, latest } = model;
  if (!derived) return null;
  const { state, quote, notice } = derived;
  const again = (
    <button
      type="button"
      className="dr-btn dr-btn--black"
      disabled={!online}
      aria-busy={busy}
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void latest.reload().finally(() => setBusy(false));
      }}
    >
      {online ? 'Check again' : 'Check when you’re back online'}
    </button>
  );
  if (state.kind === 'ready') {
    const empty = quote?.state === 'ready' && quote.ledgerMinor === '0';
    return (
      <>
        {!empty && <Parts money={money} />}
        <NothingYet
          words={empty ? 'Your next tip will be ready here.' : notice.body}
        />
        <Notices model={model} />
      </>
    );
  }
  const byStaff = quote?.state === 'paused' && quote.reason !== 'switched_off';
  const action =
    state.kind === 'needs_check' || state.kind === 'provider_unavailable' ? (
      again
    ) : byStaff ? (
      <Link className="dr-btn dr-btn--quiet" href={HELP}>
        Ask support
      </Link>
    ) : notice.href && notice.linkLabel ? (
      <Link className="dr-btn dr-btn--black" href={notice.href}>
        {notice.linkLabel}
      </Link>
    ) : null;
  return (
    <>
      <Parts money={money} />
      <h2>{notice.title}</h2>
      <p className="dr-soft">
        {byStaff
          ? 'Withdrawals are paused while support checks your account.'
          : notice.body}
      </p>
      {action}
      {state.review && <p className="dr-fine">{state.review}</p>}
    </>
  );
}
