import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useRecoverFlow } from '@/app/recover/use-recover-flow';
import { maskEmail } from '@/components/account/use-email-code';
import { recoverMoment } from '@/lib/recover-words';
import { followHref } from '~/native/links';
import { Flow, type FlowPage } from '~/shell/flow';
import { ListField, ListRow, Section } from '~/ui/list';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { CodeBoxes } from './code-boxes';
import { EMAIL } from './email-pages';
import { PRESSED, sixDigits } from './form';
import { leaveTo, wayOut } from './leave';
import { Said, UnderCode, useSettled, useSixDigits } from './pieces';

const SUPPORT = 'support@usetipme.xyz';
type At = 'email' | 'code' | 'new' | 'confirm' | 'none' | 'support' | 'moves';
/** What is under each page, to go back to. */
const PATH: Record<At, readonly At[]> = {
  email: ['email'],
  code: ['email', 'code'],
  new: ['email', 'code', 'new'],
  confirm: ['email', 'code', 'new', 'confirm'],
  none: ['email', 'none'],
  support: ['email', 'none', 'support'],
  moves: ['moves'],
};

/**
 * Moving an account to a new email, one thing a page. The requests and words are the website's
 * (useRecoverFlow), which never say whether an email has an account. The recovery code is only read by TipMe
 * together with the new email, so a wrong one is said back on its own page.
 */
export function Recover() {
  const router = useRouter();
  const flow = useRecoverFlow();
  const { busy, error, codeError } = flow;
  const [at, setAt] = useState<At>('email');
  const [sent, setSent] = useState(false);
  useSettled(busy, () => {
    if (codeError) setAt('code');
    else if (error) return;
    else if (at === 'email') setAt('code');
    else if (at === 'new') setAt('confirm');
    else if (at === 'confirm' || at === 'support') {
      setAt('moves');
      buzz.done();
    }
  });
  const go = (to: At) => {
    setSent(false);
    setAt(to);
  };
  const back = () => {
    const path = PATH[at];
    // Back at a full row of boxes there would be nothing to press.
    if (at === 'new') flow.setRecoveryCode('');
    go(path[path.length - 2] ?? 'email');
  };

  const address = (
    label: string,
    value: string,
    onChangeText: (text: string) => void,
    onSubmitEditing?: () => void,
  ) => ({
    ...EMAIL,
    label,
    value,
    onChangeText,
    ...(onSubmitEditing
      ? {
          onSubmitEditing,
          returnKeyType: 'send' as const,
          submitBehavior: 'submit' as const,
        }
      : {}),
  });
  const start = () => busy || void flow.start(PRESSED);
  const propose = () => busy || void flow.propose(PRESSED);
  const confirm = () => busy || void flow.confirm(PRESSED);
  useSixDigits(at === 'confirm' ? flow.newCode : '', confirm);

  const page: Record<At, () => FlowPage> = {
    email: () => ({
      key: 'email',
      title: 'Get back in',
      body: (
        <Screen
          lead="We’ll send a code to your recovery email."
          testID="recover"
          foot={
            <Button
              label="Send code"
              kind="purple"
              full
              busy={busy}
              onPress={start}
            />
          }
        >
          <Section foot={at === 'email' ? error : ''} bad>
            <ListField
              {...address('Sign-in email', flow.email, flow.setEmail, start)}
              placeholder="The one you can’t open"
              autoFocus
            />
          </Section>
          <Button
            label="No recovery email?"
            kind="plain"
            full
            onPress={() => go('none')}
          />
        </Screen>
      ),
    }),
    code: () => ({
      key: 'code',
      title: 'Check your recovery email',
      body: (
        <Screen lead="If that email has an account, the code went to its recovery email.">
          <CodeBoxes
            value={flow.recoveryCode}
            refused={codeError !== '' && flow.recoveryCode.length === 6}
            onChange={(digits) => {
              flow.setRecoveryCode(digits);
              if (digits.length === 6) go('new');
            }}
          />
          <UnderCode
            problem={
              at === 'code' && flow.recoveryCode.length === 6
                ? codeError
                : at === 'code'
                  ? error
                  : ''
            }
            busy={at === 'code' && busy}
            sent={sent}
            onAgain={() => {
              flow.setRecoveryCode('');
              setSent(true);
              start();
            }}
          />
        </Screen>
      ),
    }),
    new: () => ({
      key: 'new',
      title: 'Your new sign-in email',
      body: (
        <Screen
          lead="Your page and money stay yours. For 72 hours after the move, you can’t change your bank or PIN."
          foot={
            <Button
              label="Continue"
              kind="purple"
              full
              busy={busy}
              onPress={propose}
            />
          }
        >
          <Section foot={at === 'new' ? error : ''} bad>
            <ListField
              {...address('Email', flow.newEmail, flow.setNewEmail, propose)}
              autoFocus
            />
          </Section>
        </Screen>
      ),
    }),
    confirm: () => ({
      key: 'confirm',
      title: 'Check your new email',
      held: busy,
      body: (
        <Screen lead={`The code went to ${maskEmail(flow.newEmail)}.`}>
          <CodeBoxes
            value={flow.newCode}
            onChange={flow.setNewCode}
            refused={error !== '' && flow.newCode.length === 6}
            busy={busy}
          />
          <UnderCode
            problem={flow.newCode.length === 6 ? error : ''}
            busy={busy}
          />
        </Screen>
      ),
    }),
    none: () => ({
      key: 'none',
      title: 'No recovery email',
      body: (
        <Screen
          centred
          lead="Write to us from an email you can open. We’ll check it’s you and send a code."
        >
          <Section>
            <ListRow
              title={SUPPORT}
              chev
              onPress={() => followHref(router, `mailto:${SUPPORT}`)}
            />
            <ListRow
              title="I have a code from support"
              chev
              onPress={() => {
                flow.fromSupport();
                go('support');
              }}
            />
          </Section>
        </Screen>
      ),
    }),
    support: () => ({
      key: 'support',
      title: 'Code from support',
      held: busy,
      body: (
        <Screen
          foot={
            <Button
              label="Move my account"
              kind="purple"
              full
              busy={busy}
              onPress={confirm}
            />
          }
        >
          <Section
            foot={
              error ||
              'Codes last 10 minutes. If yours has run out, ask support for a new one.'
            }
            bad={error !== ''}
          >
            <ListField
              {...address('Old email', flow.email, flow.setEmail)}
              autoFocus
            />
            <ListField
              {...address('New email', flow.newEmail, flow.setNewEmail)}
            />
            <ListField
              label="Code"
              placeholder="6 digits"
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              value={flow.newCode}
              onChangeText={(typed) => flow.setNewCode(sixDigits(typed))}
            />
          </Section>
        </Screen>
      ),
    }),
    moves: () => ({
      key: 'moves',
      held: true,
      body: (
        <Said
          icon="clock"
          title="Your account moves in 24 hours"
          testID="moves"
          foot={
            <Button
              label="Done"
              kind="purple"
              full
              onPress={() => leaveTo(router, '/start')}
            />
          }
        >
          {`From ${recoverMoment(flow.effectiveAt)}, sign in with your new email. We’ve told your old address too, in case this wasn’t you.`}
        </Said>
      ),
    }),
  };
  return (
    <Flow
      pages={PATH[at].map((one) => page[one]())}
      onBack={back}
      leave={wayOut(router)}
    />
  );
}
