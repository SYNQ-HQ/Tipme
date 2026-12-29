'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { JoinCard } from '@/components/pub/join-card';
import { PubButton } from '@/components/pub/pub-parts';
import { recoverFace } from '@/lib/join-face';
import { recoverMoment } from '@/lib/recover-words';
import { useRecoverFlow } from './use-recover-flow';

const BackToSignIn = () => (
  <p className="pub-switch">
    <Link className="pub-link" href="/sign-in">
      Back to sign in
    </Link>
  </p>
);

/**
 * Moving an account to a new email, redesigned (approved on the review board, 25 Dec 2026), behind
 * the public_redesign switch. Every request and step is today's (useRecoverFlow); the first answer
 * still never says whether the email has an account.
 */
export function RedesignRecover() {
  const {
    id,
    hydrated,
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
  // Each step starts at its first field, or its heading when there is none.
  const box = useRef<HTMLDivElement>(null);
  const before = useRef(step);
  useEffect(() => {
    if (before.current === step) return;
    before.current = step;
    (
      box.current?.querySelector<HTMLElement>('form input') ??
      box.current?.querySelector<HTMLElement>('h1')
    )?.focus();
  }, [step]);
  const peek = recoverFace({ step, busy, error: error || codeError });
  return (
    <div ref={box} className="pub-flow">
      {step === 'scheduled' ? (
        <JoinCard inside="busy">
          <h1 tabIndex={-1}>Your account moves in 24 hours</h1>
          <p className="pub-lede" role="status">
            From {recoverMoment(effectiveAt)}, sign in with your new email.
            We’ve told your old address too, in case this wasn’t you.
          </p>
          <BackToSignIn />
        </JoinCard>
      ) : step === 'email' ? (
        <JoinCard peek={peek}>
          <form
            className="pub-form"
            onSubmit={(event) => void start(event)}
            noValidate
          >
            <h1>Can’t get into your email?</h1>
            <p className="pub-lede">
              We’ll send a code to your recovery email, so you can move your
              account to a new address.
            </p>
            <InputField
              id={`${id}-email`}
              label="Your sign-in email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={error || undefined}
              hint="The one you can’t get into."
            />
            <PubButton kind="go" type="submit" busy={busy} disabled={!hydrated}>
              {busy ? 'Sending' : 'Send recovery code'}
            </PubButton>
          </form>
          <h2 className="pub-small">No recovery email?</h2>
          <p className="pub-lede">
            Write to{' '}
            <a className="pub-inline" href="mailto:support@usetipme.xyz">
              support@usetipme.xyz
            </a>{' '}
            and we’ll check it’s you.
          </p>
          <button type="button" className="pub-link" onClick={fromSupport}>
            I have a code from support
          </button>
          <BackToSignIn />
        </JoinCard>
      ) : step === 'code' ? (
        <JoinCard peek={peek}>
          <form
            className="pub-form"
            onSubmit={(event) => void propose(event)}
            noValidate
          >
            <h1>Check your recovery email</h1>
            <p className="pub-lede" role="status">
              If that email matches an account, a code is on its way to its
              recovery email. It lasts 10 minutes.
            </p>
            <CodeField
              id={`${id}-recovery-code`}
              label="6-digit code"
              value={recoveryCode}
              onChange={setRecoveryCode}
              error={codeError || undefined}
            />
            <InputField
              id={`${id}-new-email`}
              label="Your new sign-in email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              error={error || undefined}
            />
            <PubButton kind="go" type="submit" busy={busy}>
              {busy ? 'Sending' : 'Send a code to my new email'}
            </PubButton>
          </form>
          <p className="pub-hint pub-hint--middle">
            Nothing arrived? You may have asked too many times. Try again in an
            hour.
          </p>
        </JoinCard>
      ) : (
        <JoinCard peek={peek}>
          <form
            className="pub-form"
            onSubmit={(event) => void confirm(event)}
            noValidate
          >
            <h1>
              {fromStaff
                ? 'Enter the code from support'
                : 'Check your new email'}
            </h1>
            {fromStaff && (
              <>
                <InputField
                  id={`${id}-old`}
                  label="Your old sign-in email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <InputField
                  id={`${id}-new`}
                  label="Your new sign-in email"
                  type="email"
                  value={newEmail}
                  onChange={(event) => setNewEmail(event.target.value)}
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
            {fromStaff && (
              <p className="pub-hint">
                Codes last 10 minutes. If yours has run out, ask support for a
                new one.
              </p>
            )}
            <PubButton kind="go" type="submit" busy={busy}>
              {busy ? 'Moving your account' : 'Move my account'}
            </PubButton>
          </form>
        </JoinCard>
      )}
    </div>
  );
}
