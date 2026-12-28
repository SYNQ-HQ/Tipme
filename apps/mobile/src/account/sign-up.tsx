import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ForkChoice } from '@/app/sign-up/fork';
import { useSignUpFlow } from '@/app/sign-up/use-sign-up-flow';
import { useReleaseFlags } from '@/components/release-flags-context';
import { Choices, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { BusinessSteps } from './business-steps';
import { EmailCode } from './email-code';
import {
  JoinActs,
  JoinCard,
  JoinHint,
  JoinNote,
  JoinSteps,
  JoinSwitch,
  JoinTitle,
  JoinWait,
} from './join';
import { leaveTo } from './leave';
import { Username } from './username';

const HaveAPage = () => (
  <JoinSwitch before="Have a page?" label="Sign in" href="/sign-in" />
);

/**
 * Sign up. The steps are the website's (useSignUpFlow): the session check, the choice, the email and
 * code, then a username, or the two business steps. The welcome is a person's last step.
 */
export function SignUp() {
  const router = useRouter();
  const businessSignup = useReleaseFlags()?.businessSignup === true;
  const {
    step,
    setStep,
    hint,
    business,
    steps,
    current,
    businessClosed,
    choose,
    onCodeStep,
    onSignedIn,
  } = useSignUpFlow({ todayLede: null, businessSignup });

  const progress = (
    <JoinSteps
      label={business ? 'Signing up your business' : 'Creating your page'}
      steps={business ? steps : [...steps, 'About you']}
      current={current}
    />
  );
  if (step === 'checking')
    return <JoinWait label="Checking whether you’re signed in" />;
  if (step === 'fork') return <Fork onChoose={choose} />;
  if (step === 'handle')
    return (
      <Username
        initial={hint}
        onClaimed={() => leaveTo(router, '/dashboard/welcome')}
        top={progress}
      />
    );
  if (step === 'business' || step === 'location')
    return <BusinessSteps onStepChange={setStep} top={progress} />;
  return (
    <EmailCode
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
            <JoinNote tone="info" title="Business accounts aren’t open yet">
              You can make a personal page now.
            </JoinNote>
          )}
        </>
      }
      referralField
      onStepChange={onCodeStep}
      onSignedIn={onSignedIn}
      foot={<HaveAPage />}
    />
  );
}

/** "What brings you to TipMe?" */
function Fork({ onChoose }: { onChoose: (choice: ForkChoice) => void }) {
  const [choice, setChoice] = useState<ForkChoice | null>(null);
  const [missed, setMissed] = useState(false);
  return (
    <JoinCard peek={missed ? 'wonder' : 'glad'}>
      <JoinTitle>What brings you to TipMe?</JoinTitle>
      <Choices
        label="What brings you to TipMe?"
        value={choice}
        onChange={(next) => {
          setChoice(next);
          setMissed(false);
        }}
        options={[
          {
            id: 'tipped',
            label: 'Get tipped',
            small: 'Your own page and QR code.',
          },
          {
            id: 'business',
            label: 'For my business',
            small: 'Codes for your places. Tips reach your staff.',
          },
        ]}
      />
      <Problem>
        {missed ? 'Choose one. You can add the other later.' : null}
      </Problem>
      <JoinActs>
        <Button
          label="Continue"
          kind="purple"
          full
          onPress={() => (choice ? onChoose(choice) : setMissed(true))}
        />
      </JoinActs>
      <HaveAPage />
      <JoinHint>
        Invited to work somewhere? Open the link in your invitation.
      </JoinHint>
    </JoinCard>
  );
}
