'use client';
import { useContext, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { ConnectedAppView } from '@tipme/contracts';
import { useConnectedApps } from '@/app/dashboard/settings/sections/use-connected-apps';
import {
  useDevices,
  useEmailChange,
  useRemoveRecovery,
  type useRecoveryEmail,
} from '@/app/dashboard/settings/sections/use-security';
import { RecipientContext } from '@/components/account/recipient-context';
import { recoveryHeldWords } from '@/lib/email-code-words';
import { whenUsed } from '@/lib/developers/developer-words';
import { APP_NEVER, SCOPE_WORDS, siteLabel } from '@/lib/oauth/scope-words';
import type { SettingsSheet } from '@/lib/redesign-settings';
import { whenAt } from '@/lib/redesign-withdraw';
import { Bone } from './parts';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetRow,
  SetSheet,
  Switch,
} from './settings-parts';
import { useWebsiteLock } from '@/components/browser-lock/use-website-lock';
import { useWithdrawalPin, type WithdrawalPin } from './use-withdrawal-pin';
import { DigitsField, PinPanel } from './withdraw-pin';

type Say = (words: string) => void;
type Recovery = ReturnType<typeof useRecoveryEmail>;

/**
 * Every way in, the withdrawal PIN, and where the account is open. A login with no page has its ways
 * in and its devices only: the rest is about a page.
 */
export function SettingsSecurity({
  sheet,
  open,
  say,
  recovery,
}: {
  sheet: SettingsSheet | null;
  open: (sheet: SettingsSheet | null) => void;
  say: Say;
  recovery: Recovery;
}) {
  const profile = useContext(RecipientContext)?.profile;
  const email = useEmailChange();
  const { status } = recovery;
  return (
    <div className="dr-two">
      <div className="dr-setcol">
        <div className="dr-panel dr-setlist">
          <h2>Ways in</h2>
          <SetRow
            title="Email you sign in with"
            now={
              email.signInEmail
                ? `${email.signInEmail}${email.emailVerified ? '' : ', not confirmed'}`
                : 'None yet'
            }
            onClick={() => open('email')}
          />
          <SetRow
            title="Recovery email"
            now={
              !status
                ? ''
                : status.confirmed
                  ? (status.hint ?? 'Added')
                  : 'None. Add one, in case you lose the first'
            }
            after={
              status?.confirmed === false &&
              !status.changesFrom && <i className="dr-need" />
            }
            onClick={() => open('recovery')}
          />
          {profile?.emailVerified && (
            <Switch
              title="Show my email on my page"
              on={profile.emailPublic}
              onChange={async (on) =>
                say(
                  (await email.toggleEmailPublic(on))
                    ? on
                      ? 'Your email shows on your page'
                      : 'Your email is hidden'
                    : 'We couldn’t save that. Please try again.',
                )
              }
            />
          )}
          {profile?.phone && (
            <p className="dr-fine">Phone number on file: {profile.phone}</p>
          )}
        </div>
        {profile && <Pin say={say} />}
        <WebsiteLock say={say} />
      </div>
      <div className="dr-setcol">
        <Devices say={say} />
        {profile && <Apps say={say} />}
      </div>
      {sheet === 'email' && (
        <EmailSheet
          email={email}
          hasPage={Boolean(profile)}
          say={say}
          onClose={() => open(null)}
        />
      )}
      {sheet === 'recovery' && status && (
        <RecoverySheet
          recovery={recovery}
          say={say}
          onClose={() => open(null)}
        />
      )}
    </div>
  );
}

function EmailSheet({
  email,
  hasPage,
  say,
  onClose,
}: {
  email: ReturnType<typeof useEmailChange>;
  hasPage: boolean;
  say: Say;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (event?: FormEvent, again = false) => {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const changed = await email.changeEmail(undefined, again);
    setBusy(false);
    if (!changed) return;
    email.setEmailNote('');
    say('Your email was changed, and other devices were signed out');
    onClose();
  };
  const back = () => {
    email.setEmailStep('idle');
    email.setCode('');
    email.setSignInCode('');
    email.setEmailNote('');
  };
  if (email.emailStep === 'code')
    return (
      <SetSheet
        title={email.both ? 'Check both emails' : 'Check your new email'}
        busy={busy}
        onClose={onClose}
      >
        <p className="dr-soft" role="status">
          {email.both
            ? 'We sent a code to each address, so we know it’s you.'
            : email.refused
              ? `We sent a code to ${email.email.trim()}.`
              : email.emailNote}
        </p>
        <form onSubmit={(event) => void run(event)} noValidate>
          <DigitsField
            label={email.both ? 'Code from your new email' : '6-digit code'}
            length={6}
            value={email.code}
            onChange={(digits) => {
              email.setCode(digits);
              email.setRefused(false);
            }}
            problem={!email.both && email.refused ? email.emailNote : ''}
          />
          {email.both && (
            <DigitsField
              label="Code from your current email"
              length={6}
              value={email.signInCode}
              onChange={(digits) => {
                email.setSignInCode(digits);
                email.setRefused(false);
              }}
              problem={email.refused ? email.emailNote : ''}
            />
          )}
          <Main
            busy={busy}
            disabled={
              email.code.length !== 6 ||
              (email.both && email.signInCode.length !== 6)
            }
          >
            Change email
          </Main>
        </form>
        {email.both && <LostInbox />}
        <div className="dr-pairbtns">
          <Quiet disabled={busy} onClick={() => void run(undefined, true)}>
            New code
          </Quiet>
          <Quiet disabled={busy} onClick={back}>
            Go back
          </Quiet>
        </div>
      </SetSheet>
    );
  return (
    <SetSheet title="Change your email" busy={busy} onClose={onClose}>
      {email.signInEmail && (
        <p className="dr-soft">You sign in with {email.signInEmail}</p>
      )}
      <form onSubmit={(event) => void run(event)} noValidate>
        <Field
          label="New email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email.email}
          onChange={(event) => {
            email.setEmail(event.target.value);
            email.setEmailNote('');
          }}
          error={email.emailNote}
        />
        {hasPage && (
          <p className="dr-slip">
            <b>For 72 hours after</b>
            You can’t change your bank, your withdrawal PIN or your recovery
            email. Withdrawals to your current bank carry on.
          </p>
        )}
        <Main busy={busy} disabled={!email.email.trim()}>
          {email.emailVerified ? 'Send a code to each' : 'Send a code to it'}
        </Main>
      </form>
      {email.emailVerified && <LostInbox />}
    </SetSheet>
  );
}

/** The way out for someone whose current inbox is gone. */
function LostInbox() {
  return (
    <p className="dr-fine">
      Can’t open your current email?{' '}
      <Link href="/recover">Recover your account</Link> instead.
    </p>
  );
}

function RecoverySheet({
  recovery,
  say,
  onClose: shut,
}: {
  recovery: Recovery;
  say: Say;
  onClose: () => void;
}) {
  const { status, replacing, step, busy, note, refused } = recovery;
  const [removing, setRemoving] = useState(false);
  const onClose = () => {
    if (step === 'idle') recovery.setNote('');
    shut();
  };
  const done = (words: string) => {
    recovery.setNote('');
    say(words);
    shut();
  };
  if (removing)
    return (
      <RemoveRecovery
        onKeep={() => setRemoving(false)}
        onClose={onClose}
        onRemoved={() => {
          recovery.removed();
          done('Your recovery email was removed');
        }}
      />
    );
  const run = async (event?: FormEvent, again = false) => {
    event?.preventDefault();
    if (await recovery.submit(undefined, again))
      done('Your recovery email is confirmed');
  };
  if (status?.changesFrom)
    return (
      <SetSheet title="Recovery email" onClose={onClose}>
        <p className="dr-soft">
          {status.confirmed && `Set to ${status.hint}. `}
          {recoveryHeldWords(whenAt(status.changesFrom))}
        </p>
        <Main type="button" onClick={onClose}>
          OK
        </Main>
      </SetSheet>
    );
  if (step === 'code')
    return (
      <SetSheet title="Check both emails" busy={busy} onClose={onClose}>
        <p className="dr-soft" role="status">
          We sent a code to each address, so we know it’s you.
        </p>
        <form onSubmit={(event) => void run(event)} noValidate>
          <DigitsField
            label="Code from your recovery email"
            length={6}
            value={recovery.code}
            onChange={(digits) => {
              recovery.setCode(digits);
              recovery.setRefused(false);
            }}
            problem=""
          />
          <DigitsField
            label="Code from your sign-in email"
            length={6}
            value={recovery.signInCode}
            onChange={(digits) => {
              recovery.setSignInCode(digits);
              recovery.setRefused(false);
            }}
            problem={refused ? note : ''}
          />
          <Main
            busy={busy}
            disabled={
              recovery.code.length !== 6 || recovery.signInCode.length !== 6
            }
          >
            Confirm recovery email
          </Main>
        </form>
        <div className="dr-pairbtns">
          <Quiet disabled={busy} onClick={() => void run(undefined, true)}>
            New code
          </Quiet>
          <Quiet
            disabled={busy}
            onClick={() => {
              recovery.setStep('idle');
              recovery.setCode('');
              recovery.setSignInCode('');
              recovery.setNote('');
            }}
          >
            Go back
          </Quiet>
        </div>
      </SetSheet>
    );
  return (
    <SetSheet title="Recovery email" busy={busy} onClose={onClose}>
      <p className="dr-soft">
        {replacing
          ? `Set to ${status?.hint ?? 'an address you added'}.`
          : 'A second way in, if you lose the first.'}
      </p>
      <form onSubmit={(event) => void run(event)} noValidate>
        <Field
          label={replacing ? 'New recovery email' : 'Recovery email'}
          type="email"
          autoComplete="off"
          placeholder="another@example.com"
          value={recovery.address}
          onChange={(event) => {
            recovery.setAddress(event.target.value);
            recovery.setNote('');
          }}
          error={note}
        />
        <Main busy={busy} disabled={!recovery.address.trim()}>
          Send a code to each
        </Main>
      </form>
      {replacing && (
        <Quiet disabled={busy} onClick={() => setRemoving(true)}>
          Remove it
        </Quiet>
      )}
    </SetSheet>
  );
}

/** Taking the second way in away: a code to the sign-in email first. */
function RemoveRecovery({
  onKeep,
  onClose,
  onRemoved,
}: {
  onKeep: () => void;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const remove = useRemoveRecovery(onRemoved);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    remove.setNote('');
    await job();
    setBusy(false);
  };
  return (
    <SetSheet title="Remove your recovery email?" busy={busy} onClose={onClose}>
      <p className="dr-soft">
        Without one, losing your sign-in email means losing your way in.
      </p>
      {remove.asked ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(remove.remove);
          }}
          noValidate
        >
          <p className="dr-soft" role="status">
            We sent a code to your sign-in email.
          </p>
          <DigitsField
            label="6-digit code"
            length={6}
            value={remove.signInCode}
            onChange={(digits) => {
              remove.setSignInCode(digits);
              remove.setNote('');
            }}
            problem={remove.note}
          />
          <Main busy={busy} disabled={remove.signInCode.length !== 6}>
            Remove it
          </Main>
          <Quiet disabled={busy} onClick={() => void run(remove.ask)}>
            New code
          </Quiet>
        </form>
      ) : (
        <>
          <Problem text={remove.note} />
          <Main type="button" busy={busy} onClick={() => void run(remove.ask)}>
            Email me a code
          </Main>
        </>
      )}
      <Quiet disabled={busy} onClick={onKeep}>
        Keep it
      </Quiet>
    </SetSheet>
  );
}

/** The withdrawal PIN: only while the server asks for one. */
function Pin({ say }: { say: Say }) {
  const pin = useWithdrawalPin();
  const [opened, setOpened] = useState(false);
  if (!pin.state?.required) return null;
  const { gate, held, step } = pin;
  const row =
    gate === 'intro'
      ? ['Set a withdrawal PIN', '4 digits you enter each time you withdraw']
      : gate === 'lock'
        ? ['Set a new PIN', 'Withdrawals are locked after too many wrong tries']
        : [
            'Change withdrawal PIN',
            gate === 'wait' && pin.state.withdrawalsFrom
              ? `New PIN set. Withdrawals open ${whenAt(pin.state.withdrawalsFrom)}`
              : held && pin.state.resetFrom
                ? `You can change it from ${whenAt(pin.state.resetFrom)}`
                : 'You enter it each time you withdraw',
          ];
  const close = () => {
    pin.setStep(null);
    setOpened(false);
  };
  // "Keep my PIN" and a saved one that opens withdrawals leave nothing to show.
  const nothing = gate === 'open' && step === null && !held;
  return (
    <div className="dr-panel dr-setlist">
      <h2>Withdrawal PIN</h2>
      <SetRow
        title={row[0]!}
        now={row[1]}
        onClick={() => {
          if (gate === 'open' && !held) pin.setStep('forgot');
          setOpened(true);
        }}
      />
      {opened && !nothing && (
        <SetSheet title="Withdrawal PIN" onClose={close}>
          <PinJob pin={pin} onSaved={() => say('PIN saved')} onClose={close} />
        </SetSheet>
      )}
    </div>
  );
}

/** This browser's own lock (board batch 48). Nothing here while its switch is off. */
function WebsiteLock({ say }: { say: Say }) {
  const { on, turn } = useWebsiteLock();
  if (on === null) return null;
  return (
    <div className="dr-panel dr-setlist">
      <h2>Lock when you’re away</h2>
      <Switch
        title="Lock this browser"
        small="After 15 minutes. Your PIN or a code from your email opens it"
        on={on}
        onChange={async (next) =>
          say(
            (await turn(next))
              ? next
                ? 'This browser locks when you’re away'
                : 'This browser stays open'
              : 'We couldn’t save that. Please try again.',
          )
        }
      />
    </div>
  );
}

function PinJob({
  pin,
  onSaved,
  onClose,
}: {
  pin: WithdrawalPin;
  onSaved: () => void;
  onClose: () => void;
}) {
  if (pin.gate === 'open' && pin.step === null)
    return (
      <>
        <p className="dr-soft">{pin.held} Your current PIN still works.</p>
        <Main type="button" onClick={onClose}>
          OK
        </Main>
      </>
    );
  return (
    <>
      <PinPanel pin={pin} onSaved={onSaved} />
      {pin.gate === 'wait' && pin.step === null && !pin.held && (
        <Quiet onClick={() => pin.setStep('forgot')}>Change it again</Quiet>
      )}
    </>
  );
}

function Devices({ say }: { say: Say }) {
  const { sessions, revoke, others } = useDevices();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (job: () => Promise<boolean>, words: string) => {
    if (busy) return;
    setBusy(true);
    const ok = await job();
    setBusy(false);
    say(ok ? words : 'That didn’t go through. Please try again.');
    if (ok) setAsking(false);
  };
  return (
    <div className="dr-panel">
      <h2>Where you’re signed in</h2>
      {!sessions && (
        <div className="dr-bones" role="status">
          <span className="sr-only">Loading your devices</span>
          <Bone height={48} />
        </div>
      )}
      <ul className="dr-setlinks">
        {(sessions ?? []).map((session) => (
          <li key={session.id}>
            <span>
              <b>{session.deviceLabel}</b>
              <small>
                {session.current
                  ? 'This device'
                  : `Last used ${whenAt(session.lastSeenAt)}`}
              </small>
            </span>
            {!session.current && (
              <button
                type="button"
                className="dr-panel__link"
                onClick={() => void run(() => revoke(session.id), 'Signed out')}
              >
                Sign out<span className="sr-only"> {session.deviceLabel}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {(sessions?.length ?? 0) > 1 && (
        <Quiet onClick={() => setAsking(true)}>Sign out everywhere else</Quiet>
      )}
      {asking && (
        <SetSheet
          title="Sign out everywhere else?"
          busy={busy}
          onClose={() => setAsking(false)}
        >
          <p className="dr-soft">
            Every other phone and computer will need a new code to get in. This
            one stays signed in.
          </p>
          <Main
            type="button"
            busy={busy}
            onClick={() => void run(others, 'Signed out everywhere else')}
          >
            Sign out the others
          </Main>
          <Quiet disabled={busy} onClick={() => setAsking(false)}>
            Cancel
          </Quiet>
        </SetSheet>
      )}
    </div>
  );
}

function Apps({ say }: { say: Say }) {
  const apps = useConnectedApps();
  const { read, busy, error } = apps;
  if (read.kind === 'off' || read.kind === 'loading') return null;
  if (read.kind === 'failed')
    return (
      <div className="dr-panel" role="alert">
        <h2>Connected apps</h2>
        <p className="dr-soft">They didn’t load. This is usually brief.</p>
        <Quiet onClick={apps.reload}>Try again</Quiet>
      </div>
    );
  const asked = read.apps.find((app) => app.grant === apps.asking);
  const take = async (app: ConnectedAppView) => {
    if (!busy && (await apps.revoke(app)))
      say(
        app.suspended
          ? `${app.appName} removed`
          : `${app.appName} can’t reach your account any more`,
      );
  };
  return (
    <div className="dr-panel">
      <h2>Connected apps</h2>
      <p className="dr-soft">
        {read.apps.length === 0
          ? 'None yet. When an app asks to connect, you’ll see what it wants first.'
          : APP_NEVER.replace(/^It/, 'They')}
      </p>
      <ul className="dr-setlinks">
        {read.apps.map((app) => (
          <li key={app.grant}>
            <span>
              <b>
                {app.appName}{' '}
                {app.suspended ? (
                  <span className="dr-tag dr-tag--bad">Stopped</span>
                ) : (
                  !app.reviewed && (
                    <span className="dr-tag dr-tag--plain">Not reviewed</span>
                  )
                )}
                {app.mode === 'test' && (
                  <span className="dr-tag dr-tag--plain">Test</span>
                )}
              </b>
              <small>{siteLabel(app.website)}</small>
              <small>
                {app.suspended
                  ? 'TipMe stopped this app. It can’t reach your account.'
                  : app.scopes
                      .map((scope) => SCOPE_WORDS[scope].title)
                      .join(', ')}
              </small>
              <small>
                Allowed {whenAt(app.allowedAt)}.{' '}
                {app.lastUsedAt
                  ? `Last used ${whenUsed(app.lastUsedAt)}`
                  : 'Not used yet'}
              </small>
            </span>
            <button
              type="button"
              className="dr-panel__link"
              disabled={busy}
              onClick={() => {
                apps.setError('');
                if (app.suspended) void take(app);
                else apps.setAsking(app.grant);
              }}
            >
              {app.suspended ? 'Remove' : 'Disconnect'}
              <span className="sr-only"> {app.appName}</span>
            </button>
          </li>
        ))}
      </ul>
      {!asked && <Problem text={error} />}
      {asked && (
        <SetSheet
          title={`Disconnect ${asked.appName}?`}
          busy={busy}
          onClose={() => apps.setAsking(null)}
        >
          <p className="dr-soft">
            It loses access at once, and we tell the app. Tips it already sent
            you stay yours. To use it again, connect it from the app.
          </p>
          <Problem text={error} />
          <Main type="button" busy={busy} onClick={() => void take(asked)}>
            Disconnect
          </Main>
          <Quiet disabled={busy} onClick={() => apps.setAsking(null)}>
            Keep it
          </Quiet>
        </SetSheet>
      )}
    </div>
  );
}
