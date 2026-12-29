'use client';
import { DirectGetPaidSteps } from '@/app/dashboard/settings/direct-get-paid-steps';
import { CollectBankCard } from '@/components/account/collect-bank-card';
import type { SavedBankRow } from '@/components/account/get-paid-card';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { holderName } from '@/lib/bank-holder-name';
import { Bone } from './parts';

/** The saved bank as this design draws it, here and in a business's Money. */
export const savedRow: SavedBankRow = (bank, change) => {
  const holder = holderName(bank.accountName);
  return (
    <>
      <div className="dr-bank" role="status">
        <i aria-hidden="true">
          <NavIcon name="bank" />
        </i>
        <span>
          <b>
            {bank.bankName} ••{bank.last4}
          </b>
          {holder && <small>{holder}</small>}
        </span>
        {bank.status && (
          <span
            className={`dr-tag ${bank.waiting ? 'dr-tag--wait' : 'dr-tag--good'}`}
          >
            {bank.status}
          </span>
        )}
      </div>
      {change && (
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          onClick={change}
        >
          Change bank account
        </button>
      )}
    </>
  );
};

/**
 * Where withdrawals go. Everything about the bank (the forms, the name check, the codes, the waits,
 * the direct page's three steps) is today's own cards, only styled here: money logic stays put.
 */
export function SettingsBank({
  status: { collect, known, failed, reload },
}: {
  /** Read once for all of Settings: opening this part asks for nothing twice. */
  status: ReturnType<typeof useCollectStatus>;
}) {
  return (
    <div className="dr-panel dr-bankset">
      <h2>Your bank account</h2>
      {failed ? (
        <div role="alert">
          <p className="dr-soft">
            We couldn’t load it. Your money is safe. Check your connection and
            try again.
          </p>
          <button
            type="button"
            className="dr-btn dr-btn--black"
            onClick={() => void reload()}
          >
            Try again
          </button>
        </div>
      ) : !known ? (
        <div className="dr-bones" role="status">
          <span className="sr-only">Loading your bank account</span>
          <Bone height={72} />
          <Bone height={56} />
        </div>
      ) : collect ? (
        <CollectBankCard
          collect={collect}
          reload={reload}
          savedRow={savedRow}
        />
      ) : (
        <DirectGetPaidSteps savedRow={savedRow} />
      )}
    </div>
  );
}
