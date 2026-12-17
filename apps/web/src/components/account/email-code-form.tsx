'use client';
import type { SignInVerified } from '@tipme/contracts';
import { Button, InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { ReferralField } from '@/components/account/referral-field';
import { useEmailCode } from '@/components/account/use-email-code';

/**
 * Email address, then a 6-digit code sent to it. Used for both signing in and signing up: the
 * first successful code creates the account. The steps live in useEmailCode (shared with the
 * poster form); this is today's markup.
 */
export function EmailCodeForm({
  onSignedIn,
  onStepChange,
  referralField = false,
}: {
  onSignedIn: (result: SignInVerified) => void;
  /** Sign-up only: shows the optional referral code (filled and locked when a link brought them). */
  referralField?: boolean;
  /** Lets a surrounding progress indicator follow the number → code steps. */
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

  return step === 'email' ? (
    <form className="auth-form" onSubmit={sendCode} noValidate>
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
      <Button
        type="submit"
        variant="continue"
        disabled={busy || !hydrated}
        aria-busy={busy}
      >
        {busy ? 'Sending…' : 'Send code'}
      </Button>
    </form>
  ) : (
    <form className="auth-form" onSubmit={verify} noValidate ref={codeForm}>
      <h2 className="auth-step-title">Check your email.</h2>
      <p role="status">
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
      <Button type="submit" variant="continue" disabled={busy} aria-busy={busy}>
        {busy ? 'Checking…' : 'Continue'}
      </Button>
      <div className="auth-form__links">
        <Button
          variant="quiet"
          onClick={() => void sendCode()}
          data-suggested={codeUsed ? 'true' : undefined}
        >
          Send a new code
        </Button>
        <Button variant="quiet" onClick={differentEmail}>
          Use a different email
        </Button>
      </div>
    </form>
  );
}
