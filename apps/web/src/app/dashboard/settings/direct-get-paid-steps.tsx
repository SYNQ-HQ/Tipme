'use client';
import { useEffect, useState } from 'react';
import {
  GetPaidCard,
  type SavedBankRow,
} from '@/components/account/get-paid-card';
import {
  currentStep,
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

/** Before the account is read: steps drawn plain (no heads), so nothing about it is said yet. */
const UNREAD = {
  status: null,
  chargesEnabled: false,
  requirementsDue: [] as string[],
};

/**
 * Getting paid for a direct page (audit #13): 1 Set up your payment account, 2 Add your bank
 * account, 3 Confirm who you are, each done / to do / waiting, only the current one's action out.
 * The same two reads and cards as before (the payment account and GetPaidCard), drawn as steps.
 * Until the payment account is read, when its first read fails, or when there is none to set up,
 * the same tree is drawn plain: the cards as before. The bank card has one place in every case, so
 * it mounts once and reads once (review M5).
 */
export function DirectGetPaidSteps({ savedRow }: { savedRow?: SavedBankRow }) {
  const payment = usePaymentAccount();
  const [bank, setBank] = useState<DirectBankState>(null);
  // A #get-paid link (Withdraw, the payout emails) opens the bank card even before step 1
  // (review M6). Read after mounting: the server has no hash.
  const [bankLinked, setBankLinked] = useState(false);
  useEffect(() => {
    const read = () => setBankLinked(location.hash === '#get-paid');
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);

  const account = payment.load.kind === 'ready' ? payment.load.account : null;
  const plain = !account?.enabled;
  const steps = directGetPaidSteps({ account: account ?? UNREAD, bank });
  const current = currentStep(steps);

  return (
    <DirectSteps
      steps={steps}
      plain={plain}
      open={(step) => step.n === 2 && bankLinked}
      body={(step) =>
        step.n === 2 ? (
          <GetPaidCard title={null} savedRow={savedRow} onBank={setBank} />
        ) : !account ? (
          step.n === 1 && <PaymentAccountUnread payment={payment} />
        ) : plain ? null : step.n === 1 ? (
          <PaymentAccountSetup payment={payment} account={account} />
        ) : (
          <PaymentAccountConfirm
            payment={payment}
            account={account}
            waiting={step.state === 'waiting'}
            primary={current?.n === 3}
          />
        )
      }
    />
  );
}
