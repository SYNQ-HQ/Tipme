'use client';
import { useState } from 'react';
import {
  GetPaidCard,
  type SavedBankRow,
} from '@/components/account/get-paid-card';
import {
  directGetPaidSteps,
  type DirectBankState,
} from '@/lib/direct-get-paid-steps';
import { DirectSteps } from './direct-steps';
import {
  PaymentAccountConfirm,
  PaymentAccountSetup,
  PaymentAccountUnread,
  usePaymentAccount,
} from './payment-account-card';

/**
 * Getting paid for a direct page (audit #13): 1 Set up your payment account, 2 Add your bank
 * account, 3 Confirm who you are, each done / to do / waiting, only the current one's action out.
 * The same two reads and cards as before (the payment account and GetPaidCard), drawn as steps.
 * Until the payment account is read (or when there is none to set up), the cards are as before.
 */
export function DirectGetPaidSteps({ savedRow }: { savedRow?: SavedBankRow }) {
  const payment = usePaymentAccount();
  const [bank, setBank] = useState<DirectBankState>(null);
  const card = (
    <GetPaidCard title={null} savedRow={savedRow} onBank={setBank} />
  );

  // The bank card waits for the account read, so it mounts once, in its step, and reads once.
  if (payment.load.kind === 'loading')
    return <PaymentAccountUnread payment={payment} />;
  if (payment.load.kind === 'failed')
    return (
      <>
        <PaymentAccountUnread payment={payment} />
        {card}
      </>
    );
  const { account } = payment.load;
  // No payment account to set up on this copy: only the bank, as before.
  if (!account.enabled) return card;

  return (
    <DirectSteps
      steps={directGetPaidSteps({ account, bank })}
      body={(step) =>
        step.n === 1 ? (
          <PaymentAccountSetup payment={payment} account={account} />
        ) : step.n === 2 ? (
          card
        ) : (
          <PaymentAccountConfirm
            payment={payment}
            account={account}
            waiting={step.state === 'waiting'}
          />
        )
      }
    />
  );
}
