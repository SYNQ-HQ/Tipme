'use client';
import { useId } from 'react';
import type { FormEvent } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import {
  FEE_WAIVER_RECIPIENT_COPY,
  WITHDRAW_SPLIT_COPY,
} from '@tipme/contracts/copy';
import { withdrawalMinimumMinor } from '@tipme/domain';
import { Button, InputField, Skeleton, Slip } from '@tipme/ui';
import { GetPaidCard } from '@/components/account/get-paid-card';
import { PIN_NOT_ASKED_HERE } from '@/lib/withdraw-state';
import { ExtraNotices, PartList } from '@/components/dashboard/withdraw-parts';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { useBusinessMoney } from './use-business-money';

/**
 * Business release 2, PR R2-B: the business's own balance (its share of tips), its bank, and
 * withdrawals of it. Owners only (the registry's `needs: 'owner'`). The reads and the request are
 * useBusinessMoney()'s, shared with the redesigned dashboard.
 */
export function MoneyCard({ business }: { business: BusinessDetail }) {
  const id = useId();
  const money = useBusinessMoney(business.id, business.suspendedReason);
  const { base, loaded, state, amount, summary, payments, payoutSteps } = money;
  const { raw, error, busy, done, settingUp, setupError } = money;

  if (loaded.kind === 'loading')
    return <Skeleton label="Loading the business’s balance" />;
  if (loaded.kind === 'off')
    return (
      <p className="tm-hint">
        The business’s balance shows here once staff share tips with it.
      </p>
    );
  if (loaded.kind === 'failed')
    return (
      <LoadFailed
        title="We couldn’t load the business’s balance"
        onRetry={money.load}
      >
        Please reload the page.
      </LoadFailed>
    );

  const { balance, quote } = loaded;
  const withdrawable = state.withdrawableMinor;
  const onTheWay = BigInt(balance.onTheWayMinor);
  const heldBack = BigInt(balance.heldBackMinor);
  const needsAccount =
    balance.payoutAccount === 'needed' ||
    balance.payoutAccount === 'setting_up';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await money.send();
    // Only the redesigned dashboard can ask for the withdrawal PIN.
    if (result.kind === 'pin') money.setError(PIN_NOT_ASKED_HERE);
  };

  return (
    <div className="business-money">
      <p>
        Balance:{' '}
        <strong data-testid="business-balance">
          <Money minor={balance.balanceMinor} />
        </strong>
      </p>
      <p className="tm-hint">
        The business’s share of tips its people agreed to share. Only owners see
        this.
      </p>
      {onTheWay > BigInt(0) && (
        <p data-testid="business-on-the-way">
          On its way:{' '}
          <strong>
            <Money minor={onTheWay} />
          </strong>
          .{' '}
          <span className="tm-hint">
            Each share reaches the business once our payment partner has settled
            its tip.
          </span>
        </p>
      )}
      {heldBack > BigInt(0) && (
        <Slip title="Held back from the next shares">
          A tip was refunded after its share had been withdrawn.{' '}
          <Money minor={heldBack} /> will be taken from the business’s next
          shares and returned to the staff member.
        </Slip>
      )}
      {payoutSteps && (
        <ol
          className="business-waiting__steps business-money__steps"
          aria-label="Before you can be paid"
          data-testid="business-payout-steps"
        >
          {payoutSteps.map((step) => (
            <li
              key={step.title}
              data-done={step.status === 'done' ? 'true' : undefined}
              aria-current={step.status === 'current' ? 'step' : undefined}
            >
              <strong>
                {step.title}
                {step.status === 'done' && (
                  <span className="sr-only"> (done)</span>
                )}
              </strong>
              <span>{step.body}</span>
            </li>
          ))}
        </ol>
      )}
      {needsAccount && (
        <div className="business-money__setup">
          <Button
            type="button"
            variant="secondary"
            onClick={money.setUpAccount}
            disabled={settingUp}
            aria-busy={settingUp}
          >
            {balance.payoutAccount === 'setting_up'
              ? 'Finish setting up the payout account'
              : 'Set up the payout account'}
          </Button>
          <p className="tm-hint">
            Our payment partner asks for the business’s registered name and a
            bank account in that name. It only receives money: it never takes
            card payments.
          </p>
          {setupError && (
            <Slip tone="error" title="Not set up yet">
              {setupError}
            </Slip>
          )}
        </div>
      )}
      <Slip title={state.notice.title}>
        {state.notice.body}
        {state.notice.href && state.notice.linkLabel && (
          <>
            {' '}
            <a href={state.notice.href}>{state.notice.linkLabel}</a>
          </>
        )}
      </Slip>
      <ExtraNotices notices={state.extraNotices} />
      {quote?.inReview && (
        <Slip title="Being checked">
          A withdrawal is being checked by our payment partner.
        </Slip>
      )}
      {done && (
        <Slip tone="done" title="Withdrawal requested">
          <span className="money">{done.amount}</span> is on its way to the
          business’s bank.
          {done.parts && (
            <>
              <span className="withdraw__split">
                {WITHDRAW_SPLIT_COPY.mayArrive(done.parts.length)}
              </span>
              <PartList parts={done.parts} />
            </>
          )}
        </Slip>
      )}
      <form className="withdraw__form" onSubmit={submit} noValidate>
        <InputField
          id={`${id}-amount`}
          className="money"
          label="Amount (NGN)"
          inputMode="decimal"
          autoComplete="off"
          value={raw}
          disabled={!state.canWithdraw}
          onChange={(event) => money.setRaw(event.target.value)}
          error={error || undefined}
        />
        {state.canWithdraw && (
          <Button
            type="button"
            variant="secondary"
            aria-pressed={money.chosen === withdrawable}
            onClick={money.everything}
          >
            Everything
          </Button>
        )}
        <Button
          type="submit"
          variant="continue"
          disabled={busy || !state.canWithdraw || (amount !== null && !summary)}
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
        {summary && (
          <p className="tm-hint" data-testid="business-you-receive">
            {summary.feePaidBy === 'user' && summary.feeMinor > BigInt(0) ? (
              <>
                Transfer fee: <Money minor={summary.feeMinor} />, charged by our
                payment partner. It comes off the amount: the business receives{' '}
                <Money minor={summary.receiveMinor} />. If the fee is different,
                the difference is settled on the business’s balance.
              </>
            ) : summary.feePaidBy === 'tipme' ? (
              // TipMe pays the transfer fee (a fee waiver, or a free top-up): spec 2026-11-23 §7.
              <>
                {FEE_WAIVER_RECIPIENT_COPY.businessTransferFree}{' '}
                {FEE_WAIVER_RECIPIENT_COPY.businessReceives}{' '}
                <Money minor={summary.receiveMinor} />.
              </>
            ) : (
              <>
                No transfer fee comes off it: the business receives{' '}
                <Money minor={summary.receiveMinor} />.
              </>
            )}
          </p>
        )}
        {payments > 1 && (
          <p className="tm-hint" data-testid="business-split-hint">
            {WITHDRAW_SPLIT_COPY.mayArrive(payments)}
          </p>
        )}
        <p className="tm-hint">
          Once sent, a withdrawal can’t be cancelled. The smallest withdrawal
          for a business is <Money minor={withdrawalMinimumMinor()} />, or
          everything it has.
        </p>
      </form>
      <GetPaidCard
        destinationPath={`${base}/payout-destination`}
        anchor="business-bank"
        intro="The business’s own bank account its withdrawals go to, in the business’s name. Changing it takes a code from your email, and withdrawals wait 24 hours after a change."
        nameFromBank
        bankWord={state.bankWord}
        onSaved={() => void money.load()}
      />
    </div>
  );
}
