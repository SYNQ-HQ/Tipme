'use client';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Skeleton, Slip } from '@tipme/ui';
import {
  mockOnboardingChoose,
  mockOnboardingState,
  type MockAccountState,
} from '@/lib/api-client';
import { onboardingReturnPath } from '@/lib/mock-onboarding-return';

const choices = [
  {
    outcome: 'finish',
    label: 'Finish set-up',
    hint: 'The account is ready to take payments.',
  },
  {
    outcome: 'leave',
    label: 'Leave unfinished',
    hint: 'The account stays in set-up.',
  },
  {
    outcome: 'restrict',
    label: 'Restrict',
    hint: 'More is needed before the account can take payments.',
  },
] as const;

const stateWords: Record<MockAccountState, string> = {
  onboarding: 'This account is still being set up.',
  active: 'This account is ready to take payments.',
  restricted: 'This account needs more before it can take payments.',
};

const describeFailure = (status: number) =>
  status === 404
    ? 'This account doesn’t exist.'
    : 'The test set-up page is unavailable. Please try again.';

/** A stand-in for a third party's account set-up page. Deliberately not TipMe-branded. */
export function MockOnboardingView() {
  const reference = useParams<{ reference: string }>().reference;
  const returnTo = onboardingReturnPath(useSearchParams().get('return'));
  const [state, setState] = useState<MockAccountState | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void mockOnboardingState(reference).then((result) => {
      if (result.ok) setState(result.data.state);
      else setFailed(describeFailure(result.status));
    });
  }, [reference]);

  const choose = async (outcome: (typeof choices)[number]['outcome']) => {
    setBusy(true);
    const result = await mockOnboardingChoose(reference, outcome);
    if (result.ok) {
      location.assign(returnTo);
      return;
    }
    setBusy(false);
    setFailed(describeFailure(result.status));
  };

  return (
    <section className="mock-provider" aria-labelledby="mock-provider-title">
      <p className="mock-provider__label">Test set-up page · no real money</p>
      <h1 id="mock-provider-title">Set up the account</h1>
      {failed && (
        <Slip tone="error" title="Set-up unavailable">
          {failed}
        </Slip>
      )}
      {!state && !failed && <Skeleton label="Loading the account" />}
      {state && (
        <>
          <p aria-live="polite">{stateWords[state]}</p>
          <fieldset className="mock-provider__outcomes" disabled={busy}>
            <legend>Choose what happens</legend>
            {choices.map(({ outcome, label, hint }) => (
              <button
                key={outcome}
                type="button"
                className="mock-provider__button"
                onClick={() => void choose(outcome)}
              >
                <strong>{label}</strong>
                <span>{hint}</span>
              </button>
            ))}
          </fieldset>
        </>
      )}
    </section>
  );
}
