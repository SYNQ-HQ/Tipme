'use client';
import { useId } from 'react';
import Link from 'next/link';
import { Button, Card, InputField, StandingWarning } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { CodeSheet } from '@/components/dashboard-poster/settings/poster-codes';
import { recoveryHeldWords } from '@/lib/email-code-words';
import { whenAt } from '@/lib/redesign-withdraw';
import { ConnectedApps } from './connected-apps';
import { SettingsChapter } from './section';
import {
  useDevices,
  useEmailChange,
  useNumberMove,
  useRecoveryEmail,
  useRemoveRecovery,
} from './use-security';

// Sign-in and security (ScreenSettings): the sign-in email, the recovery email and devices.

/** Someone asked (by email) to move this account to a new number: the owner can stop it. */
export function PendingRecovery() {
  const { pending, cancel } = useNumberMove();
  if (pending.length === 0) return null;
  return (
    <StandingWarning title="Your number is about to change">
      Someone asked to move this account to a number ending{' '}
      {pending[0]?.newPhoneHint} on{' '}
      {new Date(pending[0]?.effectiveAt ?? '').toLocaleString('en-NG', {
        timeZone: 'Africa/Lagos',
      })}
      . If this wasn’t you, cancel it now.{' '}
      <Button variant="secondary" onClick={() => void cancel()}>
        Cancel the change
      </Button>
    </StandingWarning>
  );
}

/** Taking the way back in away needs the sign-in email too, not just a session. */
function RemoveRecoveryEmail({ onRemoved }: { onRemoved: () => void }) {
  const id = useId();
  const {
    poster,
    asked,
    signInCode,
    setSignInCode,
    note,
    setNote,
    sheet,
    setSheet,
    refused,
    setRefused,
    ask,
    remove,
  } = useRemoveRecovery(onRemoved);
  return (
    <div className="settings-form">
      {poster && (
        <CodeSheet
          open={asked && sheet}
          onClose={() => setSheet(false)}
          groups={[
            {
              id: 'sign-in',
              label: 'Code sent to your sign-in email',
              value: signInCode,
              onChange: setSignInCode,
            },
          ]}
          note={refused ? note : 'We sent a code to your sign-in email.'}
          problem={refused}
          busy={false}
          submitLabel="Confirm removal"
          onSubmit={() => void remove()}
          onEdit={() => {
            if (refused) {
              setRefused(false);
              setNote('');
            }
          }}
        />
      )}
      {asked && !poster && (
        <CodeField
          id={`${id}-code`}
          label="Code sent to your sign-in email"
          value={signInCode}
          onChange={setSignInCode}
        />
      )}
      <Button variant="quiet" onClick={() => void (asked ? remove() : ask())}>
        {asked ? 'Confirm removal' : 'Remove recovery email'}
      </Button>
      <p role="status" className="tm-hint">
        {note}
      </p>
    </div>
  );
}

/** The way back in if the sign-in email is lost. */
export function RecoveryEmailCard() {
  const id = useId();
  const {
    noteRef,
    status,
    address,
    setAddress,
    code,
    setCode,
    signInCode,
    setSignInCode,
    step,
    setStep,
    note,
    setNote,
    busy,
    poster,
    sheet,
    setSheet,
    refused,
    setRefused,
    submit,
    removed,
  } = useRecoveryEmail();
  return (
    <Card id="recovery" className="settings-section">
      <h3>Recovery email</h3>
      <p>
        {status?.confirmed
          ? `Recovery email: ${status.hint}`
          : 'Add a second address, so you can get back in if you lose access to your email.'}
      </p>
      {status?.changesFrom && (
        <p>{recoveryHeldWords(whenAt(status.changesFrom))}</p>
      )}
      <form
        className="settings-form"
        onSubmit={(e) => void submit(e)}
        noValidate
        hidden={Boolean(status?.changesFrom)}
      >
        <InputField
          id={`${id}-address`}
          label="Recovery email address"
          type="email"
          autoComplete="off"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          disabled={step === 'code'}
        />
        {step === 'code' && !poster && (
          <CodeField
            id={`${id}-code`}
            label="Code sent to your recovery email"
            value={code}
            onChange={setCode}
          />
        )}
        {step === 'code' && !poster && (
          <CodeField
            id={`${id}-sign-in-code`}
            label="Code sent to your sign-in email"
            value={signInCode}
            onChange={setSignInCode}
          />
        )}
        {poster && (
          <CodeSheet
            open={step === 'code' && sheet}
            onClose={() => setSheet(false)}
            groups={[
              {
                id: 'recovery',
                label: 'Code sent to your recovery email',
                value: code,
                onChange: setCode,
              },
              {
                id: 'sign-in',
                label: 'Code sent to your sign-in email',
                value: signInCode,
                onChange: setSignInCode,
              },
            ]}
            note={note}
            problem={refused}
            busy={busy}
            submitLabel="Confirm recovery email"
            onSubmit={() => void submit()}
            onEdit={() => {
              if (refused) {
                setRefused(false);
                setNote('');
              }
            }}
          />
        )}
        <Button type="submit" variant="secondary" disabled={busy || !status}>
          {step === 'idle'
            ? 'Send a code to each address'
            : 'Confirm recovery email'}
        </Button>
        {step === 'code' && (
          <Button
            variant="quiet"
            onClick={() => {
              setStep('idle');
              setCode('');
              setSignInCode('');
              setNote('');
            }}
          >
            Use a different address
          </Button>
        )}
        <p role="status" className="tm-hint" ref={noteRef} tabIndex={-1}>
          {note}
        </p>
      </form>
      {status?.confirmed && !status.changesFrom && step === 'idle' && (
        <RemoveRecoveryEmail onRemoved={removed} />
      )}
    </Card>
  );
}

export function ContactDetails() {
  const id = useId();
  const {
    profile,
    signInEmail,
    emailVerified,
    email,
    setEmail,
    emailNote,
    setEmailNote,
    code,
    setCode,
    both,
    signInCode,
    setSignInCode,
    emailStep,
    setEmailStep,
    poster,
    sheet,
    setSheet,
    refused,
    setRefused,
    changeEmail,
    toggleEmailPublic,
  } = useEmailChange();
  return (
    <Card id="contact" className="settings-section">
      <h3>Your email</h3>
      <p>
        You sign in with:{' '}
        <strong>
          {signInEmail
            ? `${signInEmail}${emailVerified ? '' : ' (not confirmed)'}`
            : 'no email yet'}
        </strong>
      </p>
      <form
        className="settings-form"
        onSubmit={(e) => void changeEmail(e)}
        noValidate
      >
        <InputField
          id={`${id}-email`}
          label="New email address"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={emailStep === 'code'}
        />
        {poster && (
          <CodeSheet
            open={emailStep === 'code' && sheet}
            onClose={() => setSheet(false)}
            groups={[
              {
                id: 'new-email',
                label: 'Code sent to the new address',
                value: code,
                onChange: setCode,
              },
              ...(both
                ? [
                    {
                      id: 'current-email',
                      label: 'Code sent to your current email',
                      value: signInCode,
                      onChange: setSignInCode,
                    },
                  ]
                : []),
            ]}
            note={emailNote}
            problem={refused}
            busy={false}
            submitLabel="Change email"
            onSubmit={() => void changeEmail()}
            onEdit={() => {
              if (refused) {
                setRefused(false);
                setEmailNote('');
              }
            }}
          />
        )}
        {emailStep === 'code' && !poster && (
          <CodeField
            id={`${id}-email-code`}
            label="Code sent to the new address"
            value={code}
            onChange={setCode}
          />
        )}
        {emailStep === 'code' && both && !poster && (
          <CodeField
            id={`${id}-current-email-code`}
            label="Code sent to your current email"
            value={signInCode}
            onChange={setSignInCode}
          />
        )}
        <Button type="submit" variant="secondary">
          {emailStep === 'idle' ? 'Send code to new address' : 'Change email'}
        </Button>
        {emailStep === 'code' && (
          <Button
            variant="quiet"
            onClick={() => {
              setEmailStep('idle');
              setCode('');
              setSignInCode('');
              setEmailNote('');
            }}
          >
            Use a different address
          </Button>
        )}
        <p role="status" className="tm-hint">
          {emailNote}
        </p>
      </form>
      {emailVerified && (
        <p className="tm-hint">
          To change it, we send a code to your current email too. Can’t open
          that inbox? <Link href="/recover">Recover your account</Link> instead.
        </p>
      )}
      {profile?.phone && (
        <p className="tm-hint">Phone number on file: {profile.phone}</p>
      )}
      {profile?.emailVerified && (
        <label className="tip-remember" htmlFor={`${id}-email-public`}>
          <input
            id={`${id}-email-public`}
            type="checkbox"
            checked={profile.emailPublic}
            onChange={(e) => void toggleEmailPublic(e.target.checked)}
          />
          <span>Show my email on my page</span>
        </label>
      )}
    </Card>
  );
}

export function Devices() {
  const { sessions, revoke, others } = useDevices();
  return (
    <Card className="settings-section">
      <h3>Devices</h3>
      <ul className="device-list">
        {(sessions ?? []).map((session) => (
          <li key={session.id}>
            <span>
              {session.deviceLabel}
              {session.current && <strong> · This device</strong>}
              <small>
                Last used {new Date(session.lastSeenAt).toLocaleString('en-NG')}
              </small>
            </span>
            {!session.current && (
              <Button variant="quiet" onClick={() => void revoke(session.id)}>
                Sign out<span className="sr-only"> {session.deviceLabel}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {(sessions?.length ?? 0) > 1 && (
        <Button variant="secondary" onClick={() => void others()}>
          Sign out of all other devices
        </Button>
      )}
    </Card>
  );
}

/** Sign-in and security (ScreenSettings): email, recovery and devices. */
export function SecuritySection() {
  return (
    <SettingsChapter id="security">
      <ContactDetails />
      <RecoveryEmailCard />
      <Devices />
      {/* Public API step 8 (board A5): while oauth_apps is on, or to anyone with a connection. */}
      <ConnectedApps />
    </SettingsChapter>
  );
}
