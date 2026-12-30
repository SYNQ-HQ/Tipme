import { useState } from 'react';
import type { PhoneAlertChoices } from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import {
  choose,
  FAILED,
  offerNoMore,
  REFUSED,
  turnOff,
  turnOn,
  useAlertsHere,
} from './alerts';

const CHOICES: readonly {
  key: keyof PhoneAlertChoices;
  label: string;
  small: string;
}[] = [
  { key: 'tips', label: 'Tips', small: 'When one arrives.' },
  {
    key: 'withdrawals',
    label: 'Withdrawals',
    small: 'When one lands, or doesn’t go through.',
  },
  {
    key: 'account',
    label: 'Problems with your account',
    small: 'When something stops your tips or withdrawals.',
  },
  {
    key: 'details',
    label: 'Show names and amounts',
    small:
      'On your lock screen, where anyone holding this phone can read them.',
  },
];

/** What this phone tells them, for the page that changes it. Null while TipMe sends none. */
export function useChoices() {
  const { account, accountOnly } = useAccount();
  const { mine, may, busy } = useAlertsHere();
  const [problem, setProblem] = useState<string | null>(null);
  if (!mine?.available || !may) return null;
  const { phone } = mine;
  const on = phone !== null && may === 'yes';
  const all = async (next: boolean) => {
    setProblem(null);
    if (!next) {
      // They know where it is now, so Home doesn't offer it again.
      if (account?.handle) offerNoMore(account.handle);
      if (!(await turnOff()))
        setProblem('We couldn’t turn them off. Please try again.');
      return;
    }
    const result = await turnOn();
    if (result !== 'on') setProblem(result === 'refused' ? REFUSED : FAILED);
  };
  const pick = (key: keyof PhoneAlertChoices, next: boolean) => {
    setProblem(null);
    void choose(key, next).then((done) => {
      if (!done) setProblem('We couldn’t save that. Please try again.');
    });
  };
  return {
    /** The phone itself says no: only its own settings can change that. */
    blocked: may === 'no',
    on,
    all,
    allBusy: busy === 'all',
    problem,
    details: on && phone.details,
    kinds: !on
      ? []
      : CHOICES.filter(({ key }) => key !== 'tips' || !accountOnly).map(
          (one) => ({
            ...one,
            value: phone[one.key],
            busy: busy === one.key,
            onChange: (next: boolean) => pick(one.key, next),
          }),
        ),
  };
}
