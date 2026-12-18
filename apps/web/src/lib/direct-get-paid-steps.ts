import type { BachsPaymentAccountStatus } from '@tipme/contracts';
import { onboardingRequirements } from './owner-attention.ts';

/**
 * Getting paid for a direct page (audit #13, owner 17 Dec 2026): three numbered steps in plain words
 * instead of a payment account card, a bank card and the partner's page apart. Layout and words
 * only: each step's state comes from what the two cards already read.
 */
export const DIRECT_STEP_TITLES = [
  'Set up your payment account',
  'Add your bank account',
  'Confirm who you are',
] as const;

/**
 * done / to do / waiting (someone else is checking) / later (an earlier step is still to do) /
 * checking (not read yet, so nothing is said).
 */
export type DirectStepState =
  'done' | 'todo' | 'waiting' | 'later' | 'checking';

export interface DirectStep {
  n: 1 | 2 | 3;
  title: (typeof DIRECT_STEP_TITLES)[number];
  state: DirectStepState;
  /** For a later step: the step it waits for ("After step N"). */
  after?: number;
}

/** The saved bank as GetPaidCard read it; null until it has. */
export type DirectBankState =
  'none' | 'usable' | 'pending_review' | 'rejected' | null;

type Account = Pick<
  BachsPaymentAccountStatus,
  'status' | 'chargesEnabled' | 'requirementsDue'
>;

export function directGetPaidSteps(input: {
  account: Account;
  bank: DirectBankState;
}): DirectStep[] {
  const { account, bank } = input;
  const { status } = account;
  const active = status === 'ACTIVE' && account.chargesEnabled;

  const one: DirectStepState =
    status === null || status === 'FAILED'
      ? 'todo'
      : status === 'CREATING' || status === 'UNKNOWN'
        ? 'waiting'
        : 'done';
  const two: DirectStepState =
    bank === null
      ? 'checking'
      : bank === 'usable'
        ? 'done'
        : bank === 'pending_review'
          ? 'waiting'
          : 'todo';
  const three: DirectStepState = active
    ? 'done'
    : one !== 'done'
      ? 'todo'
      : onboardingRequirements(account.requirementsDue).length > 0
        ? 'todo'
        : // Nothing more to give but the bank: once it is in, our payment partner finishes its check.
          bank === 'usable' || bank === 'pending_review'
          ? 'waiting'
          : 'todo';

  // A step waits for the first earlier one still to do (or not read yet), so only one step at a
  // time has its action out.
  const raw = [one, two, three];
  return raw.map((state, index) => {
    const n = (index + 1) as 1 | 2 | 3;
    const blocker = raw
      .slice(0, index)
      .findIndex((earlier) => earlier === 'todo' || earlier === 'checking');
    const title = DIRECT_STEP_TITLES[index]!;
    if (
      state === 'done' ||
      state === 'waiting' ||
      state === 'checking' ||
      blocker === -1
    )
      return { n, title, state };
    return { n, title, state: 'later', after: blocker + 1 };
  });
}
