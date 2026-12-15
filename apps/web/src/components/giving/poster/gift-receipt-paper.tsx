import type { CSSProperties, ReactNode } from 'react';
import type { GiftReceipt } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import {
  receiptAmountMeasure,
  receiptMark,
  receiptStamped,
} from '@/lib/poster-giving-receipt';
import './gift-receipt-paper.css';

// The poster Gift receipt's paper (the Giving board's G7, approved 15 Dec 2026: board rcpt), shared
// by the organisation's printable copy in the dashboard and the giver's own page. Presentational:
// every word is today's (GIVING_COPY.receipt), and every value today's receipt read's. Success words
// and "Paid via TipMe for {Organisation}" only for a gift the server has read back as successful
// (§8); the receipt never shows the giver's contact. Paper is a fixed material: cream with ink in
// either theme (gift-receipt-paper.css, under .gkp).

const COPY = GIVING_COPY.receipt;

/** The board's "Checking" tag on a pending gift: the heading under it says the same, so drawn only. */
const CHECKING = 'Checking';
/** The board's printed stamp on a confirmed gift: the Status row says the same, so drawn only. */
const CONFIRMED = 'CONFIRMED';

export function GiftReceiptPaper({
  receipt,
  date,
  logoSrc,
  children,
}: {
  receipt: GiftReceipt;
  /** The gift's time, formatted by the caller (today's dateTimeOf). */
  date: string;
  /** The organisation's logo, ready (givingImageSource), or null for its initial. */
  logoSrc: string | null;
  /** What follows the receipt on the paper (the giver's actions). */
  children?: ReactNode;
}) {
  const { status, organisation } = receipt;
  const mark = receiptMark(status);
  const formatted = formatNaira(receipt.amountMinor);
  return (
    <article className="gkp" data-status={status}>
      <p className="gkp-org">
        <BusinessLogoTile
          name={organisation.name}
          src={logoSrc}
          className="gkp-tile"
        />
        <b>{organisation.name}</b>
      </p>
      {/* One live region from "checking" to "confirmed": only its words change (as today's card). */}
      <div
        role="status"
        aria-live="polite"
        className="gkp-live"
        data-status-live
      >
        {mark === 'tick' && (
          <span className="gkp-tick" aria-hidden="true">
            ✓
          </span>
        )}
        {mark === 'checking' && (
          <span className="gkp-tag" aria-hidden="true">
            <i />
            {CHECKING}
          </span>
        )}
        {status === 'pending' && (
          <>
            <h1>{COPY.pendingTitle}</h1>
            <p>{COPY.pendingLine}</p>
            <p>{COPY.pendingNote}</p>
          </>
        )}
        {status === 'successful' && (
          <>
            <h1>{COPY.successTitle(organisation.name)}</h1>
            <p>{COPY.successLine}</p>
          </>
        )}
        {status === 'failed' && (
          <>
            <h1>{COPY.failedTitle}</h1>
            <p>{COPY.failedLine(organisation.name)}</p>
            <p>{COPY.failedNote}</p>
          </>
        )}
        {status === 'refunded' && (
          <>
            <h1>{COPY.refundedTitle}</h1>
            <p>{COPY.refundedLine(organisation.name)}</p>
          </>
        )}
      </div>
      <div className="gkp-amt">
        <p
          className="gkp-big"
          data-testid="gift-receipt-amount"
          style={{ '--n': receiptAmountMeasure(formatted) } as CSSProperties}
        >
          <span aria-hidden="true">
            <span className="gkp-cur">₦</span>
            {formatted.replace(/^₦/, '')}
          </span>
          <Money minor={receipt.amountMinor} className="gkp-sr" />
        </p>
        {receiptStamped(status) && (
          <span className="gkp-stamp" aria-hidden="true">
            {CONFIRMED}
          </span>
        )}
      </div>
      <section className="gkp-sum" aria-labelledby="gkp-title">
        <h2 id="gkp-title">{COPY.detailsTitle}</h2>
        <dl>
          <div>
            <dt>{COPY.organisationLabel}</dt>
            <dd>{organisation.name}</dd>
          </div>
          {receipt.branch && (
            <div>
              <dt>{COPY.branchLabel}</dt>
              <dd>{receipt.branch}</dd>
            </div>
          )}
          <div>
            <dt>{COPY.categoryLabel}</dt>
            <dd>{receipt.category}</dd>
          </div>
          <div>
            <dt>{COPY.amountLabel}</dt>
            <dd>
              <Money minor={receipt.amountMinor} />
            </dd>
          </div>
          <div>
            <dt>{COPY.dateLabel}</dt>
            <dd>{date}</dd>
          </div>
          <div>
            <dt>{COPY.referenceLabel}</dt>
            <dd className="gkp-ref">{receipt.reference}</dd>
          </div>
          <div>
            <dt>{COPY.statusLabel}</dt>
            <dd>{COPY.status[status]}</dd>
          </div>
        </dl>
      </section>
      {status === 'successful' && <p className="gkp-via">{receipt.paidVia}</p>}
      {children}
    </article>
  );
}
