import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ForkChoice } from '@/app/sign-up/fork';
import { useSignUpFlow } from '@/app/sign-up/use-sign-up-flow';
import { useReleaseFlags } from '@/components/release-flags-context';
import { Flow, type FlowPage } from '~/shell/flow';
import { ListRow, Section } from '~/ui/list';
import { Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BusinessPages } from './business-pages';
import { useEmailPages } from './email-pages';
import { leaveTo, wayOut } from './leave';
import { StepBars, Wait } from './pieces';
import { UsernamePage } from './username-page';

/**
 * Sign up, a page for each step. The steps are the website's (useSignUpFlow): the session check, the choice, the
 * email and its code, then a username, or the business and its first place. The welcome is a person's last.
 */
export function SignUp() {
  const router = useRouter();
  const businessSignup = useReleaseFlags()?.businessSignup === true;
  const flow = useSignUpFlow({ todayLede: null, businessSignup });
  const { step, hint, business } = flow;
  // The choice stays under what follows it, to go back to.
  const [chose, setChose] = useState(false);
  if (step === 'fork' && !chose) setChose(true);

  const bars = (at: number) => <StepBars at={at} of={business ? 4 : 3} />;
  const email = useEmailPages({
    title: hint ? `Get @${hint}` : 'What’s your email?',
    bars: bars(business && flow.current > 0 ? 2 : 1),
    above: flow.businessClosed ? (
      <Slip title="Business accounts aren’t open yet">
        You can make a personal page now.
      </Slip>
    ) : null,
    referralField: true,
    onSignedIn: flow.onSignedIn,
    onStepChange: flow.onCodeStep,
  });
  const leave = wayOut(router);
  if (step === 'checking')
    return (
      <Flow
        key="checking"
        leave={leave}
        onBack={leave.onPress}
        pages={[
          {
            key: 'checking',
            body: <Wait label="Checking whether you’re signed in" />,
          },
        ]}
      />
    );

  // As a browser's own Back would: the choice is asked again.
  const toChoice = () =>
    window.dispatchEvent({ type: 'popstate', state: null } as never);
  const pages: FlowPage[] = chose
    ? [
        {
          key: 'choose',
          title: 'What brings you to TipMe?',
          body: <Choose onChoose={flow.choose} />,
        },
      ]
    : [];
  if (step === 'email') pages.push(...email.pages);
  else if (step === 'handle')
    pages.push({
      key: 'username',
      title: 'Choose your username',
      middle: bars(2),
      body: (
        <UsernamePage
          initial={hint}
          onClaimed={() => leaveTo(router, '/dashboard/welcome')}
        />
      ),
    });
  else if (step !== 'fork')
    pages.push({
      key: 'business-pages',
      own: true,
      body: (
        <BusinessPages
          onStepChange={flow.setStep}
          leave={chose ? { ...leave, onPress: toChoice } : leave}
        />
      ),
    });
  return (
    <Flow
      key="steps"
      pages={pages}
      leave={leave}
      onBack={() =>
        step === 'email' && email.onCode ? email.back() : toChoice()
      }
    />
  );
}

/** "What brings you to TipMe?": one press, and it goes on. */
function Choose({ onChoose }: { onChoose: (choice: ForkChoice) => void }) {
  const router = useRouter();
  return (
    <Screen
      testID="choose"
      centred
      foot={
        <Button
          label="I already have a page"
          kind="plain"
          full
          onPress={() => router.replace('/sign-in' as never)}
        />
      }
    >
      <Section inset="icon" foot="You can add the other one later.">
        <ListRow
          title="Get tipped"
          small="Your own page and QR code"
          icon="tips"
          roomy
          chev
          onPress={() => onChoose('tipped')}
        />
        <ListRow
          title="For my business"
          small="Codes for your places. Tips reach your staff"
          icon="shop"
          roomy
          chev
          onPress={() => onChoose('business')}
        />
      </Section>
    </Screen>
  );
}
