import type {
  BachsPaymentAccountStatus,
  PayoutDestinationView,
} from '@tipme/contracts';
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
 * done / to do / waiting (someone else is checking) / later (an earlier step must come first) /
 * checking (not read yet, so nothing is said) / failed (the read failed: the card says so).
 */
export type DirectStepState =
  'done' | 'todo' | 'waiting' | 'later' | 'checking' | 'failed';

export interface DirectStep {
  n: 1 | 2 | 3;
  title: (typeof DIRECT_STEP_TITLES)[number];
  state: DirectStepState;
  /** For a later step: the step it waits for ("After step N"). */
  after?: number;
  /**
   * A later step whose card stays out anyway: step 3 waiting only for the bank keeps its
   * (secondary) Continue setup, where Home's reminder sends (G2 #3, review I2).
   */
  keepOpen?: true;
}

/**
 * The saved bank as GetPaidCard read it: its status, 'none' when there is none, 'failed' when the
 * read failed, null until it has answered.
 */
export type DirectBankState =
  PayoutDestinationView['status'] | 'none' | 'failed' | null;

type Account = Pick<
  BachsPaymentAccountStatus,
  'status' | 'chargesEnabled' | 'requirementsDue'
>;

/** The one step whose action is out: the first still to do. */
export const currentStep = (steps: readonly DirectStep[]) =>
  steps.find((step) => step.state === 'todo');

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
      : bank === 'failed'
        ? 'failed'
        : bank === 'usable'
          ? 'done'
          : bank === 'pending_review'
            ? 'waiting'
            : 'todo';
  // Step 3 needs the account (step 1) and nothing else: an account that exists always keeps its
  // Continue setup in sight (review I2), whatever the bank's state.
  const three: DirectStepState = active
    ? 'done'
    : one !== 'done'
      ? 'later'
      : onboardingRequirements(account.requirementsDue).length > 0
        ? 'todo'
        : // Nothing more to give here: our payment partner is finishing its check.
          'waiting';
  // G2 #3 (owner, 18 Dec 2026): with nothing left to give but the bank (still to add, or being
  // checked), step 3 says "After step 2", not "Waiting"; its card stays out.
  const afterBank =
    three === 'waiting' && (two === 'todo' || two === 'waiting');

  return [
    { n: 1, title: DIRECT_STEP_TITLES[0], state: one },
    two === 'todo' && one === 'todo'
      ? // Before the payment account, the bank waits (a saved one still shows as done).
        { n: 2, title: DIRECT_STEP_TITLES[1], state: 'later', after: 1 }
      : { n: 2, title: DIRECT_STEP_TITLES[1], state: two },
    three === 'later'
      ? { n: 3, title: DIRECT_STEP_TITLES[2], state: 'later', after: 1 }
      : afterBank
        ? {
            n: 3,
            title: DIRECT_STEP_TITLES[2],
            state: 'later',
            after: 2,
            keepOpen: true,
          }
        : { n: 3, title: DIRECT_STEP_TITLES[2], state: three },
  ];
}
