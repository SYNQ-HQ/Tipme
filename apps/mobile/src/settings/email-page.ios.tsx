import { useState } from 'react';
import { useEmailChange } from '@/app/dashboard/settings/sections/use-security';
import { maskEmail } from '@/components/account/use-email-code';
import { EMAIL } from '~/account/email-pages';
import type { FlowPage } from '~/shell/flow';
import { ListField, Section, ValueRow } from '~/ui/list';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { codePage } from './code-pages';

/** Another email to sign in with: the address, then a code from each, checked together. */
export function useEmailChangePages(hasPage: boolean, onDone: () => void) {
  const email = useEmailChange();
  const [busy, setBusy] = useState(false);
  // The first code is in, and the second is asked for.
  const [second, setSecond] = useState(false);
  const { emailStep, emailNote, refused, both, signInEmail } = email;
  const coding = emailStep === 'code';
  // The address was refused: the next two codes start at the first.
  if (second && !coding) setSecond(false);
  const run = async (again = false) => {
    if (busy) return;
    setBusy(true);
    const changed = await email.changeEmail(undefined, again);
    setBusy(false);
    if (!changed) return;
    setSecond(false);
    email.setEmailNote('');
    buzz.done();
    say('Your email was changed, and other devices were signed out');
    onDone();
  };
  const again = () => {
    email.setCode('');
    email.setSignInCode('');
    setSecond(false);
    void run(true);
  };
  const back = () => {
    if (coding && second) {
      email.setSignInCode('');
      email.setCode('');
      email.setRefused(false);
      setSecond(false);
      return true;
    }
    email.setCode('');
    email.setEmailNote('');
    if (!coding) return false;
    email.setEmailStep('idle');
    return true;
  };
  const wrong = coding && refused ? emailNote : '';
  const pages: FlowPage[] = [
    {
      key: 'email',
      title: 'Change email',
      small: true,
      held: busy && !coding,
      body: (
        <Screen
          foot={
            <Button
              label="Send code"
              kind="purple"
              full
              busy={busy && !coding}
              disabled={!email.email.trim()}
              onPress={() => void run()}
            />
          }
        >
          <Section
            foot={
              coding || !emailNote
                ? hasPage
                  ? 'For 72 hours after, you can’t change your bank, PIN or recovery email.'
                  : undefined
                : emailNote
            }
            bad={!coding && emailNote !== ''}
          >
            {signInEmail && (
              <ValueRow label="Now">{maskEmail(signInEmail)}</ValueRow>
            )}
            <ListField
              {...EMAIL}
              label="New"
              autoFocus
              returnKeyType="send"
              submitBehavior="submit"
              value={email.email}
              onChangeText={(value) => {
                email.setEmail(value);
                email.setEmailNote('');
              }}
              onSubmitEditing={() => email.email.trim() && void run()}
            />
          </Section>
          {email.emailVerified && (
            <Button
              label="Can’t open your current email?"
              kind="plain"
              full
              href="/recover"
            />
          )}
        </Screen>
      ),
    },
  ];
  if (coding)
    pages.push(
      codePage({
        key: 'email-new',
        title: 'Check your new email',
        label: 'Code from your new email',
        lead: 'Enter the code to use it for signing in.',
        value: email.code,
        onChange: (digits) => {
          email.setCode(digits);
          email.setRefused(false);
        },
        onFull: () => (both ? setSecond(true) : void run()),
        problem: second ? '' : wrong,
        busy: busy && !second,
        onAgain: again,
      }),
    );
  if (coding && second)
    pages.push(
      codePage({
        key: 'email-now',
        title: 'Check your current email',
        label: 'Code from your current email',
        lead: 'Enter the other code, so we know it’s you.',
        value: email.signInCode,
        onChange: (digits) => {
          email.setSignInCode(digits);
          email.setRefused(false);
        },
        onFull: () => void run(),
        problem: wrong,
        busy,
        onAgain: again,
      }),
    );
  return {
    ...email,
    pages,
    busy,
    /** One page back; false when there is nothing left of it but its first. */
    back,
  };
}
