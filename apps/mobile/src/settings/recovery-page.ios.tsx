import { useState } from 'react';
import { Alert } from 'react-native';
import {
  useRecoveryEmail,
  useRemoveRecovery,
} from '@/app/dashboard/settings/sections/use-security';
import { recoveryHeldWords } from '@/lib/email-code-words';
import { whenAt } from '@/lib/redesign-withdraw';
import { EMAIL } from '~/account/email-pages';
import type { FlowPage } from '~/shell/flow';
import { ListField, ListRow, Section, ValueRow } from '~/ui/list';
import { Notice, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { codePage } from './code-pages';

/** The second way in: adding one, putting another in its place, or taking it away. */
export function useRecoveryPages(onDone: () => void) {
  const recovery = useRecoveryEmail();
  const { status, step, note, refused, replacing } = recovery;
  const coding = step === 'code';
  const [second, setSecond] = useState(false);
  const done = (words: string) => {
    recovery.setNote('');
    buzz.done();
    say(words);
    onDone();
  };
  const run = async (again = false) => {
    if (!(await recovery.submit(undefined, again))) return;
    setSecond(false);
    done('Your recovery email is confirmed');
  };
  // Its code has been asked for, and is waited for.
  const [removing, setRemoving] = useState(false);
  const remove = useRemoveRecovery(() => {
    recovery.removed();
    setRemoving(false);
    done('Your recovery email was removed');
  });
  const [removeBusy, setRemoveBusy] = useState(false);
  const runRemove = async (job: () => Promise<unknown>) => {
    if (removeBusy) return;
    setRemoveBusy(true);
    remove.setNote('');
    await job();
    setRemoveBusy(false);
  };
  const [asking, setAsking] = useState(false);
  if (asking && !removeBusy) {
    setAsking(false);
    if (remove.asked && remove.note === '') setRemoving(true);
  }
  // The address was refused: the next two codes start at the first.
  if (second && !coding) setSecond(false);
  const busy = recovery.busy || removeBusy;
  const empty = () => {
    recovery.setCode('');
    recovery.setSignInCode('');
    recovery.setRefused(false);
    setSecond(false);
  };
  const back = () => {
    if (removing) {
      setRemoving(false);
      remove.setSignInCode('');
      remove.setNote('');
      return true;
    }
    empty();
    if (second) return true;
    recovery.setNote('');
    if (!coding) return false;
    recovery.setStep('idle');
    return true;
  };
  const again = () => {
    empty();
    void run(true);
  };
  const wrong = coding && refused ? note : '';
  const said = coding ? '' : note || (removing ? '' : remove.note);
  const pages: FlowPage[] = [
    {
      key: 'recovery',
      title: 'Recovery email',
      small: true,
      held: busy && !coding && !removing,
      body: !status ? (
        <Screen>
          <Section>
            <RowBones rows={1} label="Loading your recovery email" />
          </Section>
        </Screen>
      ) : status.changesFrom ? (
        <Screen>
          {status.confirmed && (
            <Section>
              <ValueRow label="Now">{status.hint}</ValueRow>
            </Section>
          )}
          <Notice
            quiet
            icon="clock"
            body={recoveryHeldWords(whenAt(status.changesFrom))}
          />
        </Screen>
      ) : (
        <Screen
          foot={
            <Button
              label="Send code"
              kind="purple"
              full
              busy={recovery.busy && !coding}
              disabled={!recovery.address.trim()}
              onPress={() => void run()}
            />
          }
        >
          <Section
            foot={said || 'A second way in, if you lose the first.'}
            bad={said !== ''}
          >
            {replacing && (
              <ValueRow label="Now">{status.hint ?? 'Added'}</ValueRow>
            )}
            <ListField
              {...EMAIL}
              autoComplete="off"
              textContentType="none"
              label={replacing ? 'New' : 'Email'}
              placeholder="another@example.com"
              autoFocus={!replacing}
              returnKeyType="send"
              submitBehavior="submit"
              value={recovery.address}
              onChangeText={(value) => {
                recovery.setAddress(value);
                recovery.setNote('');
              }}
              onSubmitEditing={() => recovery.address.trim() && void run()}
            />
          </Section>
          {replacing && (
            <Section>
              <ListRow
                title="Remove recovery email"
                ink="bad"
                busy={removeBusy}
                onPress={() =>
                  Alert.alert(
                    'Remove your recovery email?',
                    'Without one, losing your sign-in email means losing your way in. We’ll email you a code first.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Remove',
                        style: 'destructive',
                        onPress: () => {
                          setAsking(true);
                          void runRemove(remove.ask);
                        },
                      },
                    ],
                  )
                }
              />
            </Section>
          )}
        </Screen>
      ),
    },
  ];
  if (removing)
    pages.push(
      codePage({
        key: 'recovery-remove',
        title: 'Check your email',
        lead: 'Enter the code we sent to your sign-in email to remove it.',
        value: remove.signInCode,
        onChange: (digits) => {
          remove.setSignInCode(digits);
          remove.setNote('');
        },
        onFull: () => void runRemove(remove.remove),
        problem: remove.note,
        busy: removeBusy,
        onAgain: () => {
          remove.setSignInCode('');
          void runRemove(remove.ask);
        },
      }),
    );
  if (coding)
    pages.push(
      codePage({
        key: 'recovery-new',
        title: 'Check your recovery email',
        label: 'Code from your recovery email',
        lead: 'Enter the code to use it as your second way in.',
        value: recovery.code,
        onChange: (digits) => {
          recovery.setCode(digits);
          recovery.setRefused(false);
        },
        onFull: () => setSecond(true),
        problem: second ? '' : wrong,
        busy: recovery.busy && !second,
        onAgain: again,
      }),
    );
  if (coding && second)
    pages.push(
      codePage({
        key: 'recovery-now',
        title: 'Check your sign-in email',
        label: 'Code from your sign-in email',
        lead: 'Enter the other code, so we know it’s you.',
        value: recovery.signInCode,
        onChange: (digits) => {
          recovery.setSignInCode(digits);
          recovery.setRefused(false);
        },
        onFull: () => void run(),
        problem: wrong,
        busy: recovery.busy,
        onAgain: again,
      }),
    );
  return { status, pages, busy, back };
}
