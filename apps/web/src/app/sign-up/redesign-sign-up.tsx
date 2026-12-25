'use client';
import { useEffect, useRef } from 'react';
import { JoinCard } from '@/components/pub/join-card';
import { JoinEmailCode } from '@/components/pub/join-email-code';
import { PubNote, PubSkeleton, PubSteps } from '@/components/pub/pub-parts';
import { RedesignBusinessSteps } from './redesign-business-steps';
import { HaveAPage, RedesignFork } from './redesign-fork';
import { RedesignUsername } from './redesign-username';
import { useSignUpFlow } from './use-sign-up-flow';

/** Until the switches and the session are read: the card, still being drawn. */
export function SignUpWait() {
  return (
    <JoinCard>
      <PubSkeleton label="Checking whether you’re signed in" />
    </JoinCard>
  );
}

/**
 * Sign up, redesigned (approved on the review board, 25 Dec 2026), behind the dashboard_redesign
 * switch. The steps are today's (useSignUpFlow): the same session check, choice, email and code,
 * username, business steps and landings. The welcome is a person's last step.
 */
export function RedesignSignUp({
  businessSignup = false,
}: {
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  const {
    step,
    setStep,
    hint,
    business,
    steps,
    current,
    businessClosed,
    choose,
    onClaimed,
    onCodeStep,
    onSignedIn,
  } = useSignUpFlow({ todayLede: null, businessSignup });

  // Each step someone moves to starts at its first field (the business ones do so themselves).
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(step);
  useEffect(() => {
    const from = before.current;
    before.current = step;
    if (from !== step && from !== 'checking')
      if (step === 'email' || step === 'handle')
        box.current?.querySelector<HTMLElement>('form input')?.focus();
  }, [step]);

  const progress = (
    <PubSteps
      label={business ? 'Signing up your business' : 'Creating your page'}
      steps={business ? steps : [...steps, 'About you']}
      current={current}
    />
  );
  return (
    <div ref={box} className="pub-flow">
      {step === 'checking' ? (
        <SignUpWait />
      ) : step === 'fork' ? (
        <RedesignFork onChoose={choose} />
      ) : step === 'handle' ? (
        <RedesignUsername initial={hint} onClaimed={onClaimed} top={progress} />
      ) : step === 'business' || step === 'location' ? (
        <RedesignBusinessSteps onStepChange={setStep} top={progress} />
      ) : (
        <JoinEmailCode
          title={
            business
              ? 'Your business on TipMe'
              : hint
                ? `Get @${hint}`
                : 'Start with your email'
          }
          lede="There’s no password to remember."
          top={
            <>
              {progress}
              {businessClosed && (
                <PubNote tone="info" title="Business accounts aren’t open yet">
                  You can make a personal page now.
                </PubNote>
              )}
            </>
          }
          referralField
          onStepChange={onCodeStep}
          onSignedIn={onSignedIn}
          foot={<HaveAPage />}
        />
      )}
    </div>
  );
}
