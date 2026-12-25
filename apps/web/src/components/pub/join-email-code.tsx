'use client';
import { useEffect, useState, type ReactNode } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { ReferralField } from '@/components/account/referral-field';
import { useEmailCode } from '@/components/account/use-email-code';
import { CODE_EXPIRED_WORDS } from '@/lib/email-code-words';
import { codeFace } from '@/lib/join-face';
import { JoinCard } from './join-card';
import { PubButton } from './pub-parts';

/**
 * The email, then the 6-digit code, as the redesign draws them (approved on the review board, 25 Dec
 * 2026). The steps are today's (useEmailCode): the same checks, requests, retries, referral extras
 * and words, and the same one real input under the six cells.
 */
export function JoinEmailCode({
  title,
  lede,
  top,
  foot,
  referralField = false,
  onSignedIn,
  onStepChange,
}: {
  title: string;
  lede?: ReactNode;
  /** Above the title on both steps: where someone is, or a note. */
  top?: ReactNode;
  /** Under the form, on the email step. */
  foot?: ReactNode;
  referralField?: boolean;
  onSignedIn: (result: SignInVerified) => void;
  onStepChange?: (step: 'email' | 'code') => void;
}) {
  const {
    id,
    email,
    setEmail,
    code,
    changeCode,
    step,
    busy,
    hydrated,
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
  } = useEmailCode({ onSignedIn, onStepChange, referralField });
  // The code last tried: one that can't work leaves only "Send a new code", until another is typed.
  const [tried, setTried] = useState('');
  const spent =
    (codeUsed || error === CODE_EXPIRED_WORDS) && code === tried && code !== '';
  useEffect(() => {
    if (step === 'code') codeField.current?.focus();
  }, [step, codeField]);

  if (step === 'email')
    return (
      <JoinCard peek={codeFace({ step, busy, error, spent: false })}>
        {top}
        <form className="pub-form" onSubmit={sendCode} noValidate>
          <h1>{title}</h1>
          {lede && <p className="pub-lede">{lede}</p>}
          <InputField
            id={`${id}-email`}
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error || undefined}
            hint="We’ll email you a 6-digit code."
          />
          {referralField && (
            <ReferralField
              id={`${id}-referral`}
              state={referral}
              onState={setReferral}
            />
          )}
          <PubButton kind="go" type="submit" busy={busy} disabled={!hydrated}>
            {busy ? 'Sending' : 'Send my code'}
          </PubButton>
        </form>
        {foot}
      </JoinCard>
    );
  return (
    <JoinCard peek={codeFace({ step, busy, error, spent })}>
      {top}
      <form
        className="pub-form"
        ref={codeForm}
        onSubmit={(event) => {
          setTried(code);
          void verify(event);
        }}
        noValidate
      >
        <h1>Check your email</h1>
        <p className="pub-lede" role="status">
          We sent 6 digits to {masked}. The code lasts 10 minutes. Look in spam
          too.
        </p>
        <CodeField
          id={`${id}-code`}
          ref={codeField}
          label="6-digit code"
          value={code}
          onChange={changeCode}
          error={error || undefined}
        />
        {spent ? (
          <PubButton kind="go" onClick={() => void sendCode()}>
            Send a new code
          </PubButton>
        ) : (
          <PubButton kind="go" type="submit" busy={busy}>
            {busy ? 'Checking' : 'Continue'}
          </PubButton>
        )}
        <div className="pub-links">
          {!spent && (
            <button type="button" onClick={() => void sendCode()}>
              Send a new code
            </button>
          )}
          <button type="button" onClick={differentEmail}>
            Use a different email
          </button>
        </div>
      </form>
    </JoinCard>
  );
}
