import { useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { useEmailCode } from '@/components/account/use-email-code';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import type { FlowPage } from '~/shell/flow';
import { ListField, Section } from '~/ui/list';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { CodeBoxes } from './code-boxes';
import { fieldRef, PRESSED } from './form';
import { InviteCode } from './invite-code';
import { UnderCode, useSixDigits } from './pieces';

export const EMAIL = {
  placeholder: 'you@example.com',
  keyboardType: 'email-address',
  textContentType: 'emailAddress',
  autoComplete: 'email',
  autoCapitalize: 'none',
  autoCorrect: false,
} as const;

/** The code never got an answer: it may still be right, so it can be sent once more as it is. */
const UNHEARD: readonly string[] = [
  CONNECTION_COPY.signInDropped,
  CONNECTION_COPY.ourSide,
  'We couldn’t check the code. Please try again.',
];

/**
 * The email, then its code: two pages, with the website's checks, retries and words (useEmailCode). The code is
 * checked as soon as all six digits are there.
 */
export function useEmailPages({
  title,
  lead = 'You’ll get a 6-digit code. No password.',
  bars,
  above,
  below,
  referralField = false,
  onSignedIn,
  onStepChange,
}: {
  title: string;
  lead?: string;
  bars?: ReactNode;
  above?: ReactNode;
  below?: ReactNode;
  referralField?: boolean;
  onSignedIn: (result: SignInVerified) => void;
  onStepChange?: (step: 'email' | 'code') => void;
}): { pages: FlowPage[]; onCode: boolean; back: () => void } {
  const [through, setThrough] = useState(false);
  const [sent, setSent] = useState(false);
  const given = useEmailCode({
    onSignedIn: (result) => {
      setThrough(true);
      onSignedIn(result);
    },
    referralField,
    ...(onStepChange ? { onStepChange } : {}),
  });
  const { email, code, step, error, masked, codeForm } = given;
  const busy = given.busy || through;

  const again = () => {
    if (busy) return;
    setSent(false);
    void given.verify(PRESSED);
  };
  useSixDigits(step === 'code' ? code : '', again);
  // A check made offline is sent by the hook itself once the connection is back.
  useImperativeHandle(
    codeForm as unknown as Ref<{ requestSubmit: () => void }>,
    () => ({ requestSubmit: again }),
  );
  const send = () => {
    if (busy) return;
    given.changeCode('');
    setSent(true);
    void given.sendCode();
  };

  const unheard = UNHEARD.includes(error);
  const pages: FlowPage[] = [
    {
      key: 'email',
      title,
      middle: bars,
      body: (
        <Screen
          lead={lead}
          testID="email"
          foot={
            <Button
              label="Email me a code"
              kind="purple"
              full
              busy={step === 'email' && busy}
              onPress={() => void given.sendCode()}
            />
          }
        >
          {above}
          <Section foot={step === 'email' ? error : ''} bad>
            <ListField
              // The hook puts the cursor back here after its security check.
              ref={step === 'email' ? fieldRef(given.codeField) : undefined}
              {...EMAIL}
              label="Email"
              autoFocus={step === 'email'}
              returnKeyType="send"
              submitBehavior="submit"
              value={email}
              onChangeText={given.setEmail}
              onSubmitEditing={() => busy || void given.sendCode()}
            />
          </Section>
          {referralField && (
            <InviteCode state={given.referral} onState={given.setReferral} />
          )}
          {below}
        </Screen>
      ),
    },
  ];
  if (step === 'code')
    pages.push({
      key: 'code',
      title: 'Check your email',
      middle: bars,
      body: (
        <Screen
          lead={`The code went to ${masked}.`}
          testID="code"
          foot={
            unheard && !busy ? (
              <Button label="Continue" kind="purple" full onPress={again} />
            ) : undefined
          }
        >
          <CodeBoxes
            ref={fieldRef(given.codeField)}
            value={code}
            onChange={given.changeCode}
            refused={error !== '' && !unheard && code.length === 6}
            busy={busy && code.length === 6}
          />
          <UnderCode
            problem={code.length === 6 || code === '' || unheard ? error : ''}
            busy={busy}
            sent={sent}
            onAgain={send}
          />
        </Screen>
      ),
    });
  return {
    pages,
    onCode: step === 'code',
    back: () => {
      setSent(false);
      given.differentEmail();
    },
  };
}
