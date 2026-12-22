'use client';
import { useState } from 'react';
import { Money } from '@/components/money';
import { proAllows } from '@/lib/business/pro-plan';
import { PosterSheet } from '../poster-sheet';

/**
 * The Business Pro checkout sheet (board BP1.2): for whom, the month's price as the API gave it, what
 * it allows, the renew choice only when the API offers it (never ticked for them), and one key to our
 * payment partner's page.
 */
export function PlanSheet({
  open,
  onClose,
  title,
  businessName,
  amountMinor,
  renewOffered,
  busy,
  online,
  problem,
  onPay,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  businessName: string;
  amountMinor: string;
  renewOffered: boolean;
  busy: boolean;
  online: boolean;
  problem: string;
  onPay: (autoRenew: boolean) => void;
}) {
  const [renew, setRenew] = useState(false);
  return (
    <PosterSheet
      open={open}
      onClose={() => {
        setRenew(false);
        onClose();
      }}
      title={title}
      className="dppro-sheet"
    >
      <dl className="dpbz-kv">
        <div>
          <dt>For</dt>
          <dd>{businessName}</dd>
        </div>
        <div>
          <dt>One month</dt>
          <dd className="dp-num">
            <Money minor={amountMinor} />
          </dd>
        </div>
        <div>
          <dt>Staff and places</dt>
          <dd>{proAllows()}</dd>
        </div>
      </dl>
      {renewOffered && (
        <label className="dpbz-chk">
          <input
            type="checkbox"
            checked={renew}
            disabled={busy}
            onChange={(event) => setRenew(event.target.checked)}
          />
          <span>
            Renew every month
            <small>
              Pays <Money minor={amountMinor} /> from this card a day before
              each month ends. Turn it off any time.
            </small>
          </span>
        </label>
      )}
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
        onClick={() => onPay(renewOffered && renew)}
      >
        {busy ? 'Taking you to payment…' : 'Continue to payment'}
      </button>
      {!online && (
        <p className="dpbz-fine">You’re offline. Paying needs a connection.</p>
      )}
      <p className="dpbz-fine">
        You pay by card or bank transfer on our payment partner’s page, then
        come back here.
        {renewOffered && ' Renewing by itself needs a card.'}
      </p>
    </PosterSheet>
  );
}
