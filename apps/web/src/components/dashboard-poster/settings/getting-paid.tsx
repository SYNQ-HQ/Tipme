'use client';
import { GettingPaidSection } from '@/app/dashboard/settings/sections/getting-paid';
import type { SavedBankRow } from '@/components/account/get-paid-card';
import { holderStatusLine } from '@/lib/bank-holder-name';
import { NavIcon } from '../nav-icons';

/**
 * The saved bank as the reference's .bankcard row (#/settings/paid): the bank's icon, its name and
 * last four digits, the account holder's name when one is stored and a word on its state, and Change. Change is today's: it opens the same card's
 * change form. Nothing here is read or decided: the card passes what it already shows.
 */
const bankCardRow: SavedBankRow = (bank, change) => (
  <div className="dpst-bankcard">
    <span className="dpst-bankcard-ic" aria-hidden="true">
      <NavIcon name="bank" />
    </span>
    <span className="dpst-bankcard-txt" role="status">
      <b>
        {bank.bankName} ••{bank.last4}
      </b>
      {holderStatusLine(bank.accountName, bank.status) && (
        <small>{holderStatusLine(bank.accountName, bank.status)}</small>
      )}
    </span>
    {change && (
      <button type="button" className="dpst-link" onClick={change}>
        Change<span className="sr-only"> bank account</span>
      </button>
    )}
  </div>
);

/** Getting paid: today's section, its saved bank drawn as the reference's bank card row. */
export function PosterGettingPaid() {
  return <GettingPaidSection savedRow={bankCardRow} />;
}
