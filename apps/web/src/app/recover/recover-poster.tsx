'use client';
import { useId } from 'react';
import Link from 'next/link';
import { InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { BusyDots, CardSlip } from '@/components/account-poster/account-poster';
import { recoverMovesOn, useRecoverFlow } from './use-recover-flow';

/** The card's main button (board go): purple, with the dots while a request is out. */
function Go({ busy, children }: { busy: boolean; children: string }) {
  return (
    <button
      type="submit"
      className="ap-go"
      disabled={busy}
      aria-busy={busy || undefined}
    >
      {busy && <BusyDots />}
      {children}
    </button>
  );
}

/**
 * Moving an account to a new email, in the poster style (the account board's A10, approved 15 Dec
 * 2026): the card beside the ink poster. Every request, step and word is today's (useRecoverFlow,
 * shared with recover-flow.tsx); the first answer never says whether the email has an account.
 */
export function RecoverPoster() {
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
      <CardSlip tone="done" title="Your account will move in 24 hours">
        It moves on {recoverMovesOn(effectiveAt)}. We told your old address, in
        case this wasn’t you. After that, sign in with your new email.
      </CardSlip>
    );
  if (step === 'email')
    return (
      <form
        className="ap-form"
        aria-label="Recovery"
        onSubmit={(e) => void start(e)}
        noValidate
      >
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
        <Go busy={busy}>Send recovery code</Go>
        <p className="ap-sw">
          No recovery email? Contact{' '}
          <a href="mailto:support@usetipme.xyz">support@usetipme.xyz</a> and
          we’ll check it’s you. Already spoke to us?{' '}
          <button type="button" className="ap-glink" onClick={fromSupport}>
            Enter the code we sent to your new email
          </button>
          <br />
          <Link href="/sign-in">Back to sign in</Link>
        </p>
      </form>
    );
  if (step === 'code')
    return (
      <form
        className="ap-form"
        aria-label="Recovery code"
        onSubmit={(e) => void propose(e)}
        noValidate
      >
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
        <Go busy={busy}>Send code to new email</Go>
      </form>
    );
  return (
    <form
      className="ap-form"
      aria-label="New email code"
      onSubmit={(e) => void confirm(e)}
      noValidate
    >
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
      <Go busy={busy}>Move my account</Go>
      {fromStaff && (
        <p className="ap-sw">
          Codes last 10 minutes. If yours has run out, ask support to send a new
          one.
        </p>
      )}
    </form>
  );
}
