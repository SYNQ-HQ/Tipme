'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Skeleton, Slip } from '@tipme/ui';
import { AuthProgress, AuthStage } from '@/components/account/auth-stage';
import { HandleClaim } from '@/components/account/handle-claim';
import { EmailCodeForm } from '@/components/account/email-code-form';
import { useSiteHost } from '@/lib/site-host';
import { BusinessSteps } from './business-steps';
import { SignUpFork } from './fork';
import { HandleHint } from './handle-hint';
import { useSignUpFlow } from './use-sign-up-flow';

const PROMISES = [
  'No card or bank account to start',
  'You’ll add your bank account before your first withdrawal',
  'Your email stays private',
  'Skip anything and finish later',
] as const;

/**
 * Sign-up: the stage and the card. The steps live in useSignUpFlow (shared with the poster flow);
 * this is today's markup.
 */
export function SignUpFlow({
  todayLede,
  businessSignup = false,
}: {
  todayLede: ReactNode;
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
    intro,
    businessClosed,
    choose,
    onClaimed,
    onCodeStep,
    onSignedIn,
  } = useSignUpFlow({ todayLede, businessSignup });
  const host = useSiteHost();

  return (
    <AuthStage
      title={intro.title}
      lede={intro.lede}
      promises={PROMISES}
      // From the landing claim (?handle=): the link to come, while they do the email and the code,
      // as the poster sign-up shows it (audit #23).
      after={
        hint && !business && step === 'email' ? (
          <HandleHint host={host} handle={hint} />
        ) : undefined
      }
    >
      {step === 'checking' ? (
        <Skeleton label="Checking whether you’re signed in" />
      ) : step === 'fork' ? (
        <SignUpFork onChoose={choose} />
      ) : (
        <>
          <AuthProgress
            label={business ? 'Signing up your business' : 'Creating your page'}
            steps={steps}
            current={current}
          />
          {businessClosed && (
            <Slip dense title="Business accounts aren’t open yet.">
              You can make a personal page now.
            </Slip>
          )}
          {step === 'handle' ? (
            // A new page lands on the welcome: greeting first, setup second.
            <HandleClaim initial={hint} onClaimed={onClaimed} />
          ) : step === 'business' || step === 'location' ? (
            <BusinessSteps onStepChange={setStep} />
          ) : (
            <>
              <EmailCodeForm
                referralField
                onStepChange={onCodeStep}
                onSignedIn={onSignedIn}
              />
              <p className="auth-switch">
                Already have a page? <Link href="/sign-in">Sign in</Link>
              </p>
            </>
          )}
        </>
      )}
    </AuthStage>
  );
}
