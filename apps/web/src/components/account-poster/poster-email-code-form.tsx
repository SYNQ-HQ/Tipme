'use client';
import { useEffect } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { ReferralField } from '@/components/account/referral-field';
import { useEmailCode } from '@/components/account/use-email-code';
import { GoButton } from './account-poster';

/**
 * The email, then the 6-digit code (account entry board A1 and A2), in the poster card. The steps
 * are today's (useEmailCode): the same checks, requests, retries, referral extras and words; the
 * code field is today's CodeField (one real input over six drawn cells), restyled. Focus moves to
 * the code field once the code is sent, as today.
 */
export function PosterEmailCodeForm({
  onSignedIn,
  onStepChange,
  referralField = false,
}: {
  onSignedIn: (result: SignInVerified) => void;
  referralField?: boolean;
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
  // The hook moves focus on the next frame; the poster card redraws more around the step change, so
  // focus again once the code step has committed (presentation only: the send is unchanged).
  useEffect(() => {
    if (step === 'code') codeField.current?.focus();
  }, [step, codeField]);

  return step === 'email' ? (
    <form className="acx-form" onSubmit={sendCode} noValidate>
      <InputField
        id={`${id}-email`}
        label="Email address"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="ada@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={error || undefined}
        hint="We’ll email you a 6-digit code. Signing in with a phone number is coming soon."
      />
      {referralField && (
        <ReferralField
          id={`${id}-referral`}
          state={referral}
          onState={setReferral}
        />
      )}
      <GoButton busy={busy} disabled={!hydrated}>
        {busy ? 'Sending…' : 'Send code'}
      </GoButton>
    </form>
  ) : (
    <form className="acx-form" onSubmit={verify} noValidate ref={codeForm}>
      <h2>Check your email.</h2>
      <p className="acx-p1" role="status">
        We sent a 6-digit code to {masked}. It expires in 10 minutes. Check your
        spam folder if it doesn’t arrive.
      </p>
      <CodeField
        id={`${id}-code`}
        ref={codeField}
        label="6-digit code"
        value={code}
        onChange={changeCode}
        error={error || undefined}
      />
      <GoButton busy={busy}>{busy ? 'Checking…' : 'Continue'}</GoButton>
      <div className="acx-q">
        {/* "Code already used": the way on is a new code, so it turns into a black button (today's
            "suggested" style, board A2.10). */}
        <button
          type="button"
          className={codeUsed ? 'acx-pill acx-pill--k' : 'acx-glink'}
          onClick={() => void sendCode()}
        >
          Send a new code
        </button>
        <button type="button" className="acx-glink" onClick={differentEmail}>
          Use a different email
        </button>
      </div>
    </form>
  );
}
