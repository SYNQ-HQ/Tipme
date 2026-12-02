import type { ReactNode } from 'react';
import type { GiftReceipt, GiftReceiptStatus } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Surface } from '@tipme/ui';

/** A gift that will not change on its own: the receipt stops asking. */
export const GIFT_FINAL: ReadonlySet<GiftReceiptStatus> = new Set([
  'successful',
  'failed',
  'refunded',
]);

/**
 * The giver's receipt (spec §6.1 "Receipts"): one tree for every state, so the live region stays
 * mounted from "checking" to "confirmed" and only its words change. Success words and "Paid via
 * TipMe for {Organisation}" appear only for a gift the server has read back as `successful` (§8); a
 * pending gift says it is being confirmed. Presentational: the amount, date and logo arrive made.
 */
export function GiftReceiptCard({
  receipt,
  amount,
  date,
  logo,
  children,
}: {
  receipt: GiftReceipt;
  /** The amount as the page shows money (the `money` face). */
  amount: ReactNode;
  /** The gift's time, formatted by the caller. */
  date: string;
  logo?: ReactNode;
  /** The actions under the receipt. */
  children?: ReactNode;
}) {
  const copy = GIVING_COPY.receipt;
  const { status, organisation } = receipt;
  const done = status === 'successful';
  return (
    <Surface
      material={done ? 'canvas' : 'instrument'}
      className={`gift-receipt__card gift-receipt__card--${status}`}
    >
      <p className="gift-receipt__who">
        {logo}
        <span>{organisation.name}</span>
      </p>
      <div
        role="status"
        aria-live="polite"
        className="gift-receipt__live"
        data-status-live
      >
        {status === 'pending' && (
          <>
            <span className="tm-pulse" data-pulse aria-hidden="true" />
            <h1>{copy.pendingTitle}</h1>
            <p>{copy.pendingLine}</p>
            <p>{copy.pendingNote}</p>
          </>
        )}
        {done && (
          <>
            <span className="gift-receipt__tick" aria-hidden="true">
              ✓
            </span>
            <h1>{copy.successTitle(organisation.name)}</h1>
            <p>{copy.successLine}</p>
          </>
        )}
        {status === 'failed' && (
          <>
            <h1>{copy.failedTitle}</h1>
            <p>{copy.failedLine(organisation.name)}</p>
            <p>{copy.failedNote}</p>
          </>
        )}
        {status === 'refunded' && (
          <>
            <h1>{copy.refundedTitle}</h1>
            <p>{copy.refundedLine(organisation.name)}</p>
          </>
        )}
      </div>
      <p className="gift-receipt__amount">{amount}</p>
      <section
        className="gift-receipt__details"
        aria-labelledby="gift-receipt-title"
      >
        <h2 id="gift-receipt-title">{copy.detailsTitle}</h2>
        <dl>
          <dt>{copy.organisationLabel}</dt>
          <dd>{organisation.name}</dd>
          {receipt.branch && (
            <>
              <dt>{copy.branchLabel}</dt>
              <dd>{receipt.branch}</dd>
            </>
          )}
          <dt>{copy.categoryLabel}</dt>
          <dd>{receipt.category}</dd>
          <dt>{copy.amountLabel}</dt>
          <dd>{amount}</dd>
          <dt>{copy.dateLabel}</dt>
          <dd>{date}</dd>
          <dt>{copy.referenceLabel}</dt>
          <dd className="gift-receipt__reference">{receipt.reference}</dd>
          <dt>{copy.statusLabel}</dt>
          <dd>{copy.status[status]}</dd>
        </dl>
        {done && <p className="gift-receipt__paid-via">{receipt.paidVia}</p>}
      </section>
      {children}
    </Surface>
  );
}
