'use client';
import { useId } from 'react';
import Link from 'next/link';
import { Button, InputField, Slip } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { recoverMovesOn, useRecoverFlow } from './use-recover-flow';

/** Today's form. What it does lives in useRecoverFlow, shared with the poster page. */
export function RecoverFlow() {
  const id = useId();
  const {
    step,
    email,
    setEmail,
    recoveryCode,
    setRecoveryCode,
    newEmail,
    setNewEmail,
    newCode,
    setNewCode,
    error,
    codeError,
    busy,
    fromStaff,
    effectiveAt,
    start,
    propose,
    confirm,
    fromSupport,
  } = useRecoverFlow();

  if (step === 'scheduled')
    return (
      <Slip tone="done" title="Your account will move in 24 hours">
        It moves on {recoverMovesOn(effectiveAt)}. We told your old address, in
        case this wasn’t you. After that, sign in with your new email.
      </Slip>
    );
  if (step === 'email')
    return (
      <form className="auth-form" onSubmit={(e) => void start(e)} noValidate>
        <InputField
          id={`${id}-email`}
          label="Your sign-in email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error || undefined}
          hint="The one you can’t get into. If it has a recovery email, we’ll send a code there."
        />
        <Button type="submit" variant="continue" disabled={busy}>
          Send recovery code
        </Button>
        <p className="auth-switch">
          No recovery email? Contact{' '}
          <a href="mailto:support@usetipme.xyz">support@usetipme.xyz</a> and
          we’ll check it’s you. Already spoke to us?{' '}
          <Button variant="quiet" onClick={fromSupport}>
            Enter the code we sent to your new email
          </Button>
        </p>
        <p className="auth-switch">
          <Link href="/sign-in">Back to sign in</Link>
        </p>
      </form>
    );
  if (step === 'code')
    return (
      <form className="auth-form" onSubmit={(e) => void propose(e)} noValidate>
        <p role="status">
          If that email matches an account, the next step is on its way. A code
          sent to a recovery email expires in 10 minutes. If nothing arrives,
          you may have asked too many times: try again in an hour. Your balance
          stays safe meanwhile.
        </p>
        <CodeField
          id={`${id}-recovery-code`}
          label="Code sent to your recovery email"
          value={recoveryCode}
          onChange={setRecoveryCode}
          error={codeError || undefined}
        />
        <InputField
          id={`${id}-new-email`}
          label="New sign-in email"
          type="email"
          autoComplete="email"
          value={newEmail}
          onChange={(e) => setNewEmail(e.target.value)}
          error={error || undefined}
        />
        <Button type="submit" variant="continue" disabled={busy}>
          Send code to new email
        </Button>
      </form>
    );
  return (
    <form className="auth-form" onSubmit={(e) => void confirm(e)} noValidate>
      {fromStaff && (
        <>
          <InputField
            id={`${id}-old`}
            label="Your old sign-in email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <InputField
            id={`${id}-new`}
            label="New sign-in email"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
        </>
      )}
      <CodeField
        id={`${id}-new-code`}
        label="Code sent to your new email"
        value={newCode}
        onChange={setNewCode}
        error={error || undefined}
      />
      <Button type="submit" variant="continue" disabled={busy}>
        Move my account
      </Button>
      {fromStaff && (
        <p className="auth-switch">
          Codes last 10 minutes. If yours has run out, ask support to send a new
          one.
        </p>
      )}
    </form>
  );
}
