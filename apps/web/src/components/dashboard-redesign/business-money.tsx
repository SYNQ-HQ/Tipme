'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import {
  useBusinessMoney,
  type BusinessMoneyModel,
} from '@/app/dashboard/business/sections/use-business-money';
import { GetPaidCard } from '@/components/account/get-paid-card';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useOnline } from '@/components/use-online';

import { businessAmountProblem } from '@/lib/business/money-state';
import { formatNaira } from '@/lib/demo-amount';
import { useBusinessOuts } from '@/lib/business/use-business-outs';
import { groupDigits, wrongPinWords } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Bone, LoadFailedCard, Money, Pair, Sentence, Steps } from './parts';
import { savedRow } from './settings-bank';
import { Main, Problem, Quiet, SetSheet } from './settings-parts';
import { useWithdrawalPin } from './use-withdrawal-pin';
import { WithdrawalSheet, WithdrawHistory } from './withdraw-history';
import { DigitsField, PinPanel } from './withdraw-pin';

/** To the bank below, once the sheet that asked has closed and given its own focus back. */
const toBank = () =>
  requestAnimationFrame(() => {
    const bank = document.getElementById('business-bank');
    bank?.scrollIntoView({ block: 'center' });
    bank?.querySelector('button')?.focus({ preventScroll: true });
  });

/**
 * The business's share of tips, its bank and its withdrawals. Owners only. Every read, rule and
 * request is useBusinessMoney()'s, which today's Business calls too.
 */
export function BusinessMoney({ business }: { business: BusinessDetail }) {
  const money = useBusinessMoney(business.id, business.suspendedReason);
  const online = useOnline();
  const [withdrawing, setWithdrawing] = useState(false);
  const outs = useBusinessOuts(business.id);
  const [open, setOpen] = useState<string | null>(null);
  const { loaded, state, load, payoutSteps } = money;
  if (loaded.kind === 'loading')
    return (
      <div role="status" className="dr-panel dr-bones">
        <span className="sr-only">Loading the business’s balance</span>
        <Bone height={24} width="40%" />
        <Bone height={56} width="70%" />
        <Bone height={56} />
      </div>
    );
  if (loaded.kind === 'failed') return <LoadFailedCard onRetry={load} />;
  if (loaded.kind === 'off')
    return (
      <section className="dr-card">
        <p className="dr-lead">Sharing isn’t open yet</p>
        <p className="dr-quiet">
          The business’s share of tips shows here once it is.
        </p>
      </section>
    );
  const { balance, quote } = loaded;
  const needsAccount =
    balance.payoutAccount === 'needed' ||
    balance.payoutAccount === 'setting_up';
  const onTheWay = BigInt(balance.onTheWayMinor);
  const heldBack = BigInt(balance.heldBackMinor);
  const nothing = balance.balanceMinor === '0';
  const history = {
    rows: outs.rows,
    failed: outs.failed,
    refreshFailed: outs.failed,
    next: outs.next,
    onMore: () => outs.more?.(),
  };
  return (
    <div className="dr-setcol">
      <section className="dr-card" aria-label="Balance">
        <p className="dr-quiet">
          {state.canWithdraw ? 'Ready to withdraw' : 'Balance'}
        </p>
        <p className="dr-biz__big">
          <Money
            minor={
              state.canWithdraw ? state.withdrawableMinor : balance.balanceMinor
            }
          />
        </p>
        {state.canWithdraw ? (
          <button
            type="button"
            className="dr-btn dr-btn--white"
            disabled={!online}
            onClick={() => setWithdrawing(true)}
          >
            Withdraw
          </button>
        ) : nothing ? (
          <p className="dr-quiet">The business’s share of tips shows here.</p>
        ) : (
          // The steps below say what to do about an account or a bank.
          !payoutSteps && (
            <p className="dr-quiet">
              <Sentence text={state.notice.body} />
            </p>
          )
        )}
        {(onTheWay > BigInt(0) || heldBack > BigInt(0)) && (
          <div className="dr-biz__places">
            {onTheWay > BigInt(0) && (
              <div className="dr-row">
                <span className="dr-row__words">
                  <b>On its way in</b>
                  <small>Shares of tips that haven’t arrived yet</small>
                </span>
                <b>
                  <Money minor={onTheWay} />
                </b>
              </div>
            )}
            {heldBack > BigInt(0) && (
              <div className="dr-row">
                <span className="dr-row__words">
                  <b>Held back</b>
                  <small>
                    A tip was refunded after you withdrew its share. It comes
                    out of your next shares.
                  </small>
                </span>
                <b>
                  <Money minor={heldBack} />
                </b>
              </div>
            )}
          </div>
        )}
        {state.extraNotices.map((notice) => (
          <p key={notice.body} className="dr-quiet">
            <Sentence text={notice.body} />
          </p>
        ))}
        {quote?.inReview && (
          <p className="dr-quiet" role="status">
            A withdrawal is being checked by our payment partner.
          </p>
        )}
      </section>
      <WithdrawHistory
        whose="business"
        history={history}
        onReload={() => void outs.reload()}
        onOpen={setOpen}
      />
      {payoutSteps && (
        <section className="dr-panel" aria-label="Before you can be paid">
          <h2>Where should your share go?</h2>
          <Steps
            steps={payoutSteps.map((step) => ({
              label: step.title,
              small: step.body,
              state: step.status === 'done' ? 'done' : 'next',
            }))}
          />
          {needsAccount && (
            <>
              <p className="dr-soft">
                They ask for the business’s registered name and a bank account
                in that name.
              </p>
              <Problem text={money.setupError} />
              <button
                type="button"
                className="dr-btn dr-btn--purple"
                aria-busy={money.settingUp}
                disabled={!online}
                onClick={() => {
                  if (!money.settingUp) void money.setUpAccount();
                }}
              >
                {balance.payoutAccount === 'setting_up'
                  ? 'Finish setting it up'
                  : 'Set up the payout account'}
              </button>
            </>
          )}
        </section>
      )}
      {!needsAccount && (
        <div className="dr-panel dr-bankset">
          <h2>Bank account</h2>
          <GetPaidCard
            destinationPath={`${money.base}/payout-destination`}
            anchor="business-bank"
            title={null}
            intro="The business’s own account, in the business’s name. Changing it takes a code from your email, and withdrawals wait 24 hours after a change."
            savedRow={savedRow}
            nameFromBank
            bankWord={state.bankWord}
            onSaved={() => void load()}
          />
        </div>
      )}
      {open && (
        <WithdrawalSheet
          key={open}
          whose="business"
          history={history}
          payoutId={open}
          onClose={() => setOpen(null)}
          onRetry={() => {
            setOpen(null);
            setWithdrawing(true);
          }}
          changeBank={() => {
            setOpen(null);
            toBank();
          }}
        />
      )}
      {withdrawing && (
        <WithdrawSheet
          money={money}
          online={online}
          onSent={() => void outs.reload()}
          onClose={() => {
            money.setRaw('');
            setWithdrawing(false);
          }}
        />
      )}
    </div>
  );
}

function WithdrawSheet({
  money,
  online,
  onSent,
  onClose,
}: {
  money: BusinessMoneyModel;
  online: boolean;
  onSent: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const pin = useWithdrawalPin();
  const hidden = useAmountsHidden();
  const [typedPin, setTypedPin] = useState('');
  const [pinProblem, setPinProblem] = useState('');
  const [sent, setSent] = useState<{
    amount: string;
    to: string | null;
    parts: number;
  } | null>(null);
  const pinInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  // All of it, until they type another amount; never while amounts are hidden.
  const started = useRef(false);
  const start = (node: HTMLFormElement | null) => {
    if (!node || started.current) return;
    started.current = true;
    if (!hidden && money.raw === '') money.everything();
  };
  const { loaded, state, chosen, summary, busy, error } = money;
  const quote =
    loaded.kind === 'ready' && loaded.quote?.state === 'ready'
      ? loaded.quote
      : null;

  if (sent)
    return (
      <SetSheet title="On its way" onClose={onClose}>
        <div role="status">
          <p className="dr-biz__big dr-biz__big--sheet">
            <Sentence text={sent.amount} />
          </p>
          <p className="dr-soft">
            {sent.to ? `To ${sent.to}.` : 'To the business’s bank.'}
            {sent.parts > 1 && ` ${WITHDRAW_SPLIT_COPY.mayArrive(sent.parts)}`}
          </p>
        </div>
        <Main type="button" onClick={onClose}>
          Done
        </Main>
      </SetSheet>
    );
  if (!pin.known)
    return (
      <SetSheet title="Withdraw" onClose={onClose}>
        <div role="status" className="dr-bones">
          <span className="sr-only">Loading</span>
          <Bone height={62} />
          <Bone height={56} />
        </div>
      </SetSheet>
    );
  if (pin.gate !== 'open' || pin.step !== null)
    return <PinSheet pin={pin} onClose={onClose} />;
  // Read again after a refusal, and nothing can go now: the page behind says why.
  if (!quote || !state.canWithdraw)
    return (
      <SetSheet title={state.notice.title} onClose={onClose}>
        <p className="dr-soft">
          <Sentence text={state.notice.body} />
        </p>
        <Main type="button" onClick={onClose}>
          Close
        </Main>
      </SetSheet>
    );

  const problem =
    error ||
    (chosen === null || summary ? '' : businessAmountProblem(quote, chosen));
  const needsPin = pin.state?.required ?? false;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !online) return;
    if (chosen === null)
      return money.setError('Enter an amount, like 1000 or 1,000.50.');
    if (!summary) return;
    if (needsPin && typedPin.length !== 4) {
      setPinProblem('Enter all 4 digits.');
      return pinInput.current?.focus();
    }
    sending.current = true;
    setPinProblem('');
    const to = bankLabel(quote.destination);
    const result = await money.send(needsPin ? typedPin : undefined);
    sending.current = false;
    if (result.kind === 'sent') {
      onSent();
      return setSent({
        amount: result.sent.amount,
        to,
        parts: result.sent.parts?.length ?? 1,
      });
    }
    setTypedPin('');
    if (result.kind === 'refused') return;
    if (result.code !== 'WITHDRAWAL_PIN_WRONG') return void pin.reload();
    setPinProblem(wrongPinWords(result.triesLeft));
    pinInput.current?.focus();
  };
  return (
    <SetSheet title="Withdraw" busy={busy} onClose={onClose}>
      <form ref={start} noValidate onSubmit={(event) => void submit(event)}>
        <label className="dr-amount">
          <span className="money" aria-hidden="true">
            ₦
          </span>
          <input
            inputMode="decimal"
            autoComplete="off"
            aria-label="Amount to withdraw, in naira"
            aria-describedby={`${id}-problem`}
            aria-invalid={problem !== '' || undefined}
            placeholder="0"
            disabled={busy}
            value={money.raw.replace(/^₦\s*/, '')}
            onChange={(event) => {
              const { value, selectionEnd } = event.target;
              // Commas go in only while typing at the end, so the caret never jumps.
              money.setRaw(
                selectionEnd === value.length ? groupDigits(value) : value,
              );
            }}
          />
        </label>
        <Problem id={`${id}-problem`} text={problem} />
        <dl className="dr-pairs">
          <Pair label="To">{bankLabel(quote.destination)}</Pair>
          <Pair label="Bank transfer fee">
            {quote.feePaidBy === 'tipme' ? (
              'TipMe pays it'
            ) : (
              <span className="money">
                {formatNaira(summary?.feeMinor ?? quote.feeMinor)}
              </span>
            )}
          </Pair>
          {summary && (
            <Pair label="You get">
              <Money minor={summary.receiveMinor} />
            </Pair>
          )}
        </dl>
        {needsPin && (
          <DigitsField
            label="Withdrawal PIN"
            length={4}
            secret
            value={typedPin}
            onChange={(digits) => {
              setTypedPin(digits);
              setPinProblem('');
            }}
            problem={pinProblem}
            inputRef={pinInput}
          />
        )}
        <Main busy={busy} disabled={!online}>
          {!online ? (
            'Withdraw when you’re back online'
          ) : busy ? (
            'Sending…'
          ) : chosen === null ? (
            'Withdraw'
          ) : (
            <span>
              Withdraw <Money minor={chosen} />
            </span>
          )}
        </Main>
        <p className="dr-fine">
          Once sent, a withdrawal can’t be cancelled.
          {money.payments > 1 &&
            ` ${WITHDRAW_SPLIT_COPY.mayArrive(money.payments)}`}
        </p>
      </form>
      {needsPin && (
        <Quiet disabled={busy} onClick={() => pin.setStep('forgot')}>
          Forgot PIN
        </Quiet>
      )}
    </SetSheet>
  );
}

/** The same PIN as the person's own withdrawals: set, locked or waiting, it stands first. */
function PinSheet({
  pin,
  onClose,
}: {
  pin: ReturnType<typeof useWithdrawalPin>;
  onClose: () => void;
}) {
  return (
    <SetSheet title="Withdrawal PIN" onClose={onClose}>
      <div className="dr-biz__pin">
        <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
      </div>
    </SetSheet>
  );
}
