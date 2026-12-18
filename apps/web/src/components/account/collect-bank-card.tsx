'use client';
import { useEffect, useState } from 'react';
import type { CollectStatusView } from '@tipme/contracts';
import { COLLECT_NAME_RECHECK_NOTICE } from '@tipme/contracts/copy';
import { ActionLink, Button, Card } from '@tipme/ui';
import { CollectBankForm } from '@/app/dashboard/withdraw/collect-bank-form';
import { usePayoutBanks } from '@/lib/use-payout-banks';
import type { SavedBankRow } from './get-paid-card';

/**
 * Get paid for a recipient on You collect (plan Task 14, review I2): their bank goes through our
 * payment partner's name check and an email code, never today's form (the API refuses that one for
 * them). Before verification it is the add form; once verified, their bank and Change, which adds
 * another under the same locked name (a different name is `NAME_LOCKED`, in the server's words).
 * Keeps the #get-paid id that Withdraw and the payout emails link to.
 */
export function CollectBankCard({
  collect,
  reload,
  savedRow,
}: {
  collect: CollectStatusView;
  reload: () => Promise<void>;
  /** As GetPaidCard's: how a caller draws the verified bank and Change. */
  savedRow?: SavedBankRow;
}) {
  const { state: bankList, retry: retryBanks } = usePayoutBanks();
  const [changing, setChanging] = useState(false);
  // As GetPaidCard: this card draws after the browser looked for the anchor.
  useEffect(() => {
    if (location.hash === '#get-paid')
      document.getElementById('get-paid')?.scrollIntoView();
  }, []);

  const { bank } = collect;
  // Task 15 fix round 2: after support changed their name, the bank is added again (readdBank).
  const settled =
    collect.verified && !collect.readdBank && bank?.state === 'verified'
      ? bank
      : null;
  // Adding a bank account has one place, Withdraw (owner, 17 Dec 2026): with none saved, Settings
  // links there. A bank being checked, or one to add again after a name change, is still this
  // card's form.
  const noBank = !settled && !collect.readdBank && bank === null;
  return (
    <Card id="get-paid" className="settings-section">
      <h3>Bank account</h3>
      <p className="tm-hint">The bank account your withdrawals go to.</p>
      {settled &&
        !changing &&
        savedRow?.(
          {
            bankName: settled.bankName,
            last4: settled.last4,
            // Only once TipMe's own bank-name check has passed (owner, 13 Dec).
            status: settled.nameCheckPassed ? 'Verified' : '',
            accountName: settled.accountName,
          },
          () => setChanging(true),
        )}
      {settled && !changing && !savedRow && (
        <>
          <p role="status">
            {settled.bankName} ••{settled.last4}
          </p>
          <Button variant="secondary" onClick={() => setChanging(true)}>
            Change bank account
          </Button>
        </>
      )}
      {settled && changing && (
        <>
          <CollectBankForm
            bank={null}
            read={collect}
            bankList={bankList}
            onRetryBanks={retryBanks}
            title="Change bank account"
            onCheckAgain={reload}
            onAdded={() => {
              setChanging(false);
              void reload();
            }}
          />
          <Button variant="secondary" onClick={() => setChanging(false)}>
            Keep my current account
          </Button>
        </>
      )}
      {!settled && collect.readdBank && (
        <p className="collect-bank__recheck" data-testid="name-recheck-line">
          {COLLECT_NAME_RECHECK_NOTICE.formLine}
        </p>
      )}
      {noBank && (
        <ActionLink variant="continue" href="/dashboard/withdraw">
          Add bank account
        </ActionLink>
      )}
      {!settled && !noBank && (
        <CollectBankForm
          bank={collect.readdBank ? null : bank}
          read={collect}
          bankList={bankList}
          onRetryBanks={retryBanks}
          onCheckAgain={reload}
          onAdded={() => void reload()}
        />
      )}
    </Card>
  );
}
