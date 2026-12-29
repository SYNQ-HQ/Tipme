import { useState } from 'react';
import {
  useEmailChange,
  useRemoveRecovery,
  type useRecoveryEmail,
} from '@/app/dashboard/settings/sections/use-security';
import { recoveryHeldWords } from '@/lib/email-code-words';
import { whenAt } from '@/lib/redesign-withdraw';
import { CodeField } from '~/account/email-code';
import { Field } from '~/ui/field';
import { Problem, Slip } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import type { Job } from './about-sheet';
import { Acts, Soft } from './parts';

export type Recovery = ReturnType<typeof useRecoveryEmail>;

const EMAIL = {
  keyboardType: 'email-address',
  autoCapitalize: 'none',
  autoCorrect: false,
  returnKeyType: 'send',
  submitBehavior: 'submit',
} as const;

/** The two ways on from a code that didn't come, or went to the wrong place. */
const Again = ({
  busy,
  onNew,
  onBack,
}: {
  busy: boolean;
  onNew: () => void;
  onBack: () => void;
}) => (
  <>
    <Button
      label="New code"
      kind="quiet"
      full
      disabled={busy}
      onPress={onNew}
    />
    <Button
      label="Go back"
      kind="quiet"
      full
      disabled={busy}
      onPress={onBack}
    />
  </>
);

/** Another email to sign in with: the address, then the code sent to it. */
export function EmailSheet({
  email,
  hasPage,
  open,
  onClose,
}: Job & { email: ReturnType<typeof useEmailChange>; hasPage: boolean }) {
  const [busy, setBusy] = useState(false);
  const run = async (again = false) => {
    if (busy) return;
    setBusy(true);
    const changed = await email.changeEmail(undefined, again);
    setBusy(false);
    if (!changed) return;
    email.setEmailNote('');
    say('Your email was changed, and other devices were signed out');
    onClose();
  };
  const coding = email.emailStep === 'code';
  return (
    <Sheet
      open={open}
      title={
        coding
          ? email.both
            ? 'Check both emails'
            : 'Check your new email'
          : 'Change your email'
      }
      busy={busy}
      onClose={onClose}
      testID="email-sheet"
    >
      {coding ? (
        <>
          <Soft>
            {email.both
              ? 'We sent a code to each address, so we know it’s you.'
              : email.refused
                ? `We sent a code to ${email.email.trim()}.`
                : email.emailNote}
          </Soft>
          <CodeField
            key="code"
            label={email.both ? 'Code from your new email' : '6-digit code'}
            value={email.code}
            onChange={(digits) => {
              email.setCode(digits);
              email.setRefused(false);
            }}
            problem={!email.both && email.refused ? email.emailNote : ''}
          />
          {email.both && (
            <CodeField
              label="Code from your current email"
              value={email.signInCode}
              onChange={(digits) => {
                email.setSignInCode(digits);
                email.setRefused(false);
              }}
              problem={email.refused ? email.emailNote : ''}
            />
          )}
          <Acts>
            <Button
              label="Change email"
              full
              busy={busy}
              disabled={
                email.code.length !== 6 ||
                (email.both && email.signInCode.length !== 6)
              }
              onPress={() => void run()}
            />
            <Again
              busy={busy}
              onNew={() => void run(true)}
              onBack={() => {
                email.setEmailStep('idle');
                email.setCode('');
                email.setSignInCode('');
                email.setEmailNote('');
              }}
            />
          </Acts>
        </>
      ) : (
        <>
          {email.signInEmail && (
            <Soft>{`You sign in with ${email.signInEmail}`}</Soft>
          )}
          <Field
            key="address"
            {...EMAIL}
            label="New email"
            textContentType="emailAddress"
            autoComplete="email"
            placeholder="you@example.com"
            value={email.email}
            onChangeText={(value) => {
              email.setEmail(value);
              email.setEmailNote('');
            }}
            onSubmitEditing={() => email.email.trim() && void run()}
            problem={email.emailNote}
          />
          {hasPage && (
            <Slip title="For 72 hours after">
              You can’t change your bank, your withdrawal PIN or your recovery
              email. Withdrawals to your current bank carry on.
            </Slip>
          )}
          <Acts>
            <Button
              label={
                email.emailVerified
                  ? 'Send a code to each'
                  : 'Send a code to it'
              }
              full
              busy={busy}
              disabled={!email.email.trim()}
              onPress={() => void run()}
            />
          </Acts>
        </>
      )}
      {(coding ? email.both : email.emailVerified) && <LostInbox />}
    </Sheet>
  );
}

/** The way out for someone whose current inbox is gone. */
function LostInbox() {
  const t = useTheme();
  return (
    <>
      <Soft>Can’t open your current email?</Soft>
      <TextButton
        label="Recover your account"
        color={t.sheetLink}
        href="/recover"
      />
    </>
  );
}

/** The second way in: adding one, putting another in its place, or taking it away. */
export function RecoverySheet({
  recovery,
  open,
  onClose: shut,
}: Job & { recovery: Recovery }) {
  const { status, replacing, step, busy, note, refused } = recovery;
  const done = (words: string) => {
    recovery.setNote('');
    say(words);
    shut();
  };
  const [removing, setRemoving] = useState(false);
  const remove = useRemoveRecovery(() => {
    recovery.removed();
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
  const run = async (again = false) => {
    if (await recovery.submit(undefined, again))
      done('Your recovery email is confirmed');
  };
  const coding = step === 'code';
  const ready = recovery.code.length === 6 && recovery.signInCode.length === 6;
  if (status?.changesFrom)
    return (
      <Sheet
        open={open}
        title="Recovery email"
        onClose={shut}
        testID="recovery-sheet"
      >
        <Soft>
          {`${status.confirmed ? `Set to ${status.hint}. ` : ''}${recoveryHeldWords(whenAt(status.changesFrom))}`}
        </Soft>
        <Acts>
          <Button label="OK" full onPress={shut} />
        </Acts>
      </Sheet>
    );
  return (
    <Sheet
      open={open}
      title={
        removing
          ? 'Remove your recovery email?'
          : coding
            ? 'Check both emails'
            : 'Recovery email'
      }
      busy={busy || removeBusy}
      onClose={() => {
        if (step === 'idle') recovery.setNote('');
        shut();
      }}
      testID="recovery-sheet"
    >
      {removing ? (
        <>
          <Soft>
            Without one, losing your sign-in email means losing your way in.
          </Soft>
          {remove.asked ? (
            <>
              <Soft>We sent a code to your sign-in email.</Soft>
              <CodeField
                label="6-digit code"
                value={remove.signInCode}
                onChange={(digits) => {
                  remove.setSignInCode(digits);
                  remove.setNote('');
                }}
                problem={remove.note}
              />
              <Acts>
                <Button
                  label="Remove it"
                  full
                  busy={removeBusy}
                  disabled={remove.signInCode.length !== 6}
                  onPress={() => void runRemove(remove.remove)}
                />
                <Button
                  label="New code"
                  kind="quiet"
                  full
                  disabled={removeBusy}
                  onPress={() => void runRemove(remove.ask)}
                />
              </Acts>
            </>
          ) : (
            <>
              <Problem>{remove.note}</Problem>
              <Acts>
                <Button
                  label="Email me a code"
                  full
                  busy={removeBusy}
                  onPress={() => void runRemove(remove.ask)}
                />
              </Acts>
            </>
          )}
          <Acts>
            <Button
              label="Keep it"
              kind="quiet"
              full
              disabled={removeBusy}
              onPress={() => setRemoving(false)}
            />
          </Acts>
        </>
      ) : coding ? (
        <>
          <Soft>We sent a code to each address, so we know it’s you.</Soft>
          <CodeField
            key="code"
            label="Code from your recovery email"
            value={recovery.code}
            onChange={(digits) => {
              recovery.setCode(digits);
              recovery.setRefused(false);
            }}
            problem=""
          />
          <CodeField
            label="Code from your sign-in email"
            value={recovery.signInCode}
            onChange={(digits) => {
              recovery.setSignInCode(digits);
              recovery.setRefused(false);
            }}
            problem={refused ? note : ''}
          />
          <Acts>
            <Button
              label="Confirm recovery email"
              full
              busy={busy}
              disabled={!ready}
              onPress={() => void run()}
            />
            <Again
              busy={busy}
              onNew={() => void run(true)}
              onBack={() => {
                recovery.setStep('idle');
                recovery.setCode('');
                recovery.setSignInCode('');
                recovery.setNote('');
              }}
            />
          </Acts>
        </>
      ) : (
        <>
          <Soft>
            {replacing
              ? `Set to ${status?.hint ?? 'an address you added'}.`
              : 'A second way in, if you lose the first.'}
          </Soft>
          <Field
            key="address"
            {...EMAIL}
            label={replacing ? 'New recovery email' : 'Recovery email'}
            autoComplete="off"
            placeholder="another@example.com"
            value={recovery.address}
            onChangeText={(value) => {
              recovery.setAddress(value);
              recovery.setNote('');
            }}
            onSubmitEditing={() => recovery.address.trim() && void run()}
            problem={note}
          />
          <Acts>
            <Button
              label="Send a code to each"
              full
              busy={busy}
              disabled={!recovery.address.trim()}
              onPress={() => void run()}
            />
            {replacing && (
              <Button
                label="Remove it"
                kind="quiet"
                full
                disabled={busy}
                onPress={() => setRemoving(true)}
              />
            )}
          </Acts>
        </>
      )}
    </Sheet>
  );
}
