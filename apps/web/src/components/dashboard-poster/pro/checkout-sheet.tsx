'use client';
import { Money } from '@/components/money';
import { keepPercent, payLabel } from '@/lib/poster-pro';
import { PosterSheet } from '../poster-sheet';

/**
 * The checkout sheet (SCREENS §14, an L1 sheet): the month, what it costs, what changes and how it
 * is paid, then one purple key. Presentation only: the key calls the page's `onPay`, which is
 * today's startPurchase() (the hosted checkout, and back to Settings). The words are /pro's and
 * Settings' own; the fee line shows only from the live plan fees, never from a coded rate.
 */
export function CheckoutSheet({
  open,
  onClose,
  amountMinor,
  nextMonth,
  grace,
  fees,
  busy,
  online,
  problem,
  onPay,
}: {
  open: boolean;
  onClose: () => void;
  amountMinor: string;
  /** A month already paid: this one is for the next. */
  nextMonth: boolean;
  /** The paid month has ended and the days to pay have not. */
  grace: boolean;
  fees: { freePercent: number; proPercent: number } | null;
  busy: boolean;
  online: boolean;
  problem: string;
  onPay: () => void;
}) {
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title={payLabel({ onPro: nextMonth, grace })}
      className="dppro-sheet"
    >
      <div className="dppro-sum">
        <span className="dppro-mute">TipMe Pro</span>
        <div className="dppro-sum-amt">
          <Money minor={amountMinor} />
          <span className="dppro-sum-per"> a month</span>
        </div>
      </div>
      <ul className="dppro-kv">
        {fees && (
          <li>
            TipMe keeps <b>{fees.proPercent}%</b> of each tip instead of{' '}
            {fees.freePercent}%. You keep {keepPercent(fees.proPercent)}%.
          </li>
        )}
        <li>
          Cancel any time. Pro stays on until the end of the month you paid for.
        </li>
        <li>
          Pay by card or bank transfer, through our payment partner. You finish
          on their page, then come back to Settings.
        </li>
      </ul>
      {problem && (
        <p className="dppro-alert" role="alert">
          {problem}
        </p>
      )}
      <button
        type="button"
        className="dppro-go"
        aria-busy={busy || undefined}
        disabled={busy || !online}
        title={online ? undefined : 'You’re offline'}
        onClick={onPay}
      >
        {busy ? 'Taking you to payment…' : 'Continue to payment'}
      </button>
      {!online && (
        <p className="dppro-note">You’re offline. Paying needs a connection.</p>
      )}
      <p className="dppro-note">
        The amount is the price you see now. If it has changed by the time you
        pay, we’ll tell you before anything is taken.
      </p>
    </PosterSheet>
  );
}
