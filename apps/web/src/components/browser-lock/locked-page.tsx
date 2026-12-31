'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { InputField } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { JoinCard } from '@/components/pub/join-card';
import { PubFrame } from '@/components/pub/pub-frame';
// With this page's own code, never fetched after it: it may be drawn with no connection.
import '@/components/pub/pub-sheet';
import { PubButton } from '@/components/pub/pub-parts';
import { LOCK_DROPPED_WORDS } from '@/lib/browser-lock-words';
import { useLocked } from './use-locked';

const PIN_LENGTH = 4;
const CODE_LENGTH = 6;
const digits = (value: string, length: number) =>
  value.replace(/\D/g, '').slice(0, length);

/**
 * The website, locked after 15 minutes away (approved on the review board, batch 48, 31 Dec 2026):
 * the frame of signing in, whose account it is, and the PIN or an emailed code. No heart: a face on a
 * page that shuts someone out could look careless.
 */
export function LockedPage() {
  const id = useId();
  const lock = useLocked();
  const { view, step, busy, error } = lock;
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const known = view !== null && view !== 'failed';
  const withPin = known && view.pin === 'ready';

  // Each new screen is said, or starts in its one field.
  useEffect(() => {
    (field.current ?? heading.current)?.focus();
  }, [known, withPin, step]);
  // A PIN that was refused is typed again from the start.
  useEffect(() => {
    if (!error) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer just came back
    if (step === 'pin') setPin('');
    field.current?.focus();
  }, [error, step]);

  const signOut = (
    <button
      type="button"
      disabled={busy !== ''}
      onClick={() => void lock.signOut()}
    >
      {busy === 'out' ? 'Signing out' : 'Sign out'}
    </button>
  );
  const title = (
    <h1 ref={heading} tabIndex={-1}>
      TipMe is locked
    </h1>
  );

  if (!known)
    return (
      <Frame>
        <div className="pub-form" aria-busy={view === null}>
          {title}
          <p className="pub-lede" role="status">
            {view === null ? 'One moment.' : LOCK_DROPPED_WORDS}
          </p>
          {view === 'failed' && (
            <PubButton kind="go" onClick={lock.retry}>
              Try again
            </PubButton>
          )}
        </div>
      </Frame>
    );

  if (step === 'code')
    return (
      <Frame>
        <form
          className="pub-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (code.length === CODE_LENGTH)
              void lock.open({ emailCode: code });
            else lock.say('Enter the 6-digit code from the email.');
          }}
        >
          <h1 ref={heading} tabIndex={-1}>
            Check your email
          </h1>
          <p className="pub-lede" role="status">
            We sent {lock.sent > 1 ? 'a new code' : '6 digits'} to your email.
            The code lasts 10 minutes. Look in spam too.
          </p>
          <CodeField
            id={`${id}-code`}
            ref={field}
            label="6-digit code"
            value={code}
            onChange={setCode}
            error={error || undefined}
          />
          <PubButton kind="go" type="submit" busy={busy === 'open'}>
            {busy === 'open' ? 'Unlocking' : 'Unlock'}
          </PubButton>
          <div className="pub-links">
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => {
                setCode('');
                void lock.sendCode();
              }}
            >
              Send a new code
            </button>
            {withPin ? (
              <button type="button" onClick={lock.usePin}>
                Use my PIN
              </button>
            ) : (
              signOut
            )}
          </div>
        </form>
      </Frame>
    );

  if (!withPin)
    return (
      <Frame>
        <div className="pub-form">
          {title}
          <p className="pub-lede">{view.who}</p>
          {view.pin === 'locked' && (
            <p className="pub-lede" role="alert">
              Too many wrong PINs. Unlock it with a code from your email.
              Withdrawals need a new PIN too.
            </p>
          )}
          {error && (
            <p className="tm-field-error" role="alert">
              {error}
            </p>
          )}
          <PubButton
            kind="go"
            busy={busy === 'code'}
            onClick={() => void lock.sendCode()}
          >
            {busy === 'code' ? 'Sending' : 'Email me a code'}
          </PubButton>
          <div className="pub-links">{signOut}</div>
        </div>
      </Frame>
    );

  return (
    <Frame>
      <form
        className="pub-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (pin.length === PIN_LENGTH) void lock.open({ pin });
          else lock.say('Enter your 4-digit PIN.');
        }}
      >
        {title}
        <p className="pub-lede">{view.who}</p>
        <InputField
          id={`${id}-pin`}
          ref={field}
          label="Withdrawal PIN"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          // A password manager must not offer to save a withdrawal PIN.
          data-1p-ignore
          data-lpignore
          value={pin}
          onChange={(event) => setPin(digits(event.target.value, PIN_LENGTH))}
          error={error || undefined}
        />
        <PubButton kind="go" type="submit" busy={busy === 'open'}>
          {busy === 'open' ? 'Unlocking' : 'Unlock'}
        </PubButton>
        <div className="pub-links">
          <button
            type="button"
            disabled={busy !== ''}
            onClick={() => void lock.sendCode()}
          >
            {busy === 'code' ? 'Sending' : 'Email me a code'}
          </button>
          {signOut}
        </div>
      </form>
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <PubFrame tone="join" label="locked" linked>
      <JoinCard>{children}</JoinCard>
    </PubFrame>
  );
}
