import { useImperativeHandle, useState, type ReactNode, type Ref } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { useEmailCode } from '@/components/account/use-email-code';
import { CODE_EXPIRED_WORDS } from '@/lib/email-code-words';
import { codeFace } from '@/lib/join-face';
import { Field } from '~/ui/field';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { fieldRef, PRESSED, sixDigits } from './form';
import { InviteCode } from './invite-code';
import { JoinActs, JoinCard, JoinLede, JoinLinks, JoinTitle } from './join';

/** The email, then the 6-digit code: the website's steps (useEmailCode), checks, retries and words. */
export function EmailCode({
  title,
  lede,
  top,
  foot,
  referralField = false,
  onSignedIn,
  onStepChange,
}: {
  title: string;
  lede?: string;
  /** Above the title on both steps: where someone is, or a note. */
  top?: ReactNode;
  /** Under the form, on the email step. */
  foot?: ReactNode;
  referralField?: boolean;
  onSignedIn: (result: SignInVerified) => void;
  onStepChange?: (step: 'email' | 'code') => void;
}) {
  const t = useTheme();
  const {
    email,
    setEmail,
    code,
    changeCode,
    step,
    busy,
    error,
    referral,
    setReferral,
    codeField,
    codeForm,
    codeUsed,
    sendCode,
    verify,
    differentEmail,
    masked,
  } = useEmailCode({
    onSignedIn,
    referralField,
    ...(onStepChange ? { onStepChange } : {}),
  });
  // The code last tried: one that can't work leaves only "Send a new code", until another is typed.
  const [tried, setTried] = useState('');
  const spent =
    (codeUsed || error === CODE_EXPIRED_WORDS) && code === tried && code !== '';
  const check = () => {
    if (busy) return;
    setTried(code);
    void verify(PRESSED);
  };
  // A check tapped offline is sent by the hook itself once the connection is back.
  useImperativeHandle(
    codeForm as unknown as Ref<{ requestSubmit: () => void }>,
    () => ({ requestSubmit: check }),
  );

  if (step === 'email')
    return (
      <JoinCard peek={codeFace({ step, busy, error, spent: false })}>
        {top}
        <JoinTitle>{title}</JoinTitle>
        {lede && <JoinLede>{lede}</JoinLede>}
        <Field
          key="email"
          // The hook puts the cursor back here after its security check.
          ref={fieldRef(codeField)}
          label="Email"
          hint="We’ll email you a 6-digit code."
          problem={error}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          submitBehavior="submit"
          value={email}
          onChangeText={setEmail}
          onSubmitEditing={() => busy || void sendCode()}
        />
        {referralField && <InviteCode state={referral} onState={setReferral} />}
        <JoinActs>
          <Button
            label={busy ? 'Sending' : 'Send my code'}
            kind="purple"
            full
            busy={busy}
            onPress={() => void sendCode()}
          />
        </JoinActs>
        {foot}
      </JoinCard>
    );
  return (
    <JoinCard peek={codeFace({ step, busy, error, spent })}>
      {top}
      <JoinTitle>Check your email</JoinTitle>
      <JoinLede>
        {`We sent 6 digits to ${masked}. The code lasts 10 minutes. Look in spam too.`}
      </JoinLede>
      <CodeField
        key="code"
        ref={fieldRef(codeField)}
        label="6-digit code"
        problem={error}
        value={code}
        onChange={changeCode}
        onDone={check}
      />
      <JoinActs>
        {spent ? (
          <Button
            label="Send a new code"
            kind="purple"
            full
            onPress={() => void sendCode()}
          />
        ) : (
          <Button
            label={busy ? 'Checking' : 'Continue'}
            kind="purple"
            full
            busy={busy}
            onPress={check}
          />
        )}
      </JoinActs>
      <JoinLinks>
        {!spent && (
          <TextButton
            label="Send a new code"
            color={t.sheetInk}
            onPress={() => void sendCode()}
          />
        )}
        <TextButton
          label="Use a different email"
          color={t.sheetInk}
          onPress={differentEmail}
        />
      </JoinLinks>
    </JoinCard>
  );
}

/** One field for all six digits, so the phone can fill in the code from the email. */
export function CodeField({
  label,
  problem,
  value,
  onChange,
  onDone,
  ref,
}: {
  label: string;
  problem?: string | null;
  value: string;
  onChange: (digits: string) => void;
  onDone?: () => void;
  ref?: ReturnType<typeof fieldRef>;
}) {
  return (
    <Field
      ref={ref}
      label={label}
      problem={problem ?? null}
      digits
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      value={value}
      onChangeText={(typed) => onChange(sixDigits(typed))}
      onSubmitEditing={onDone}
    />
  );
}
