'use client';
import Link from 'next/link';
import { JoinCard } from '@/components/pub/join-card';
import { JoinEmailCode } from '@/components/pub/join-email-code';
import {
  PubButton,
  pubButton,
  PubNote,
  PubSkeleton,
} from '@/components/pub/pub-parts';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { RESET_TOO_MANY_TRIES } from '@/lib/account-reset-flow';
import { resetFace } from '@/lib/join-face';
import { asLine, asTitle } from '@/lib/recover-words';
import { useResetFlow } from './use-reset-flow';

const ToDashboard = () => (
  <div className="pub-acts">
    <Link className={pubButton('go')} href="/dashboard">
      Go to my dashboard
    </Link>
  </div>
);

/**
 * The person's own reset link, redesigned (approved on the review board, 25 Dec 2026), behind the
 * dashboard_redesign switch. Every read, request and answer is today's (useResetFlow and
 * account-reset-flow.ts): nothing changes until they confirm. No heart on the question itself.
 */
export function RedesignReset() {
  const { screen, busy, confirm, decline, retry, signedIn } = useResetFlow();

  if (screen.step === 'checking')
    return (
      <JoinCard>
        <PubSkeleton label="Checking your link" />
      </JoinCard>
    );
  if (screen.step === 'unread')
    return (
      <JoinCard inside={screen.limited ? undefined : 'oops'}>
        <h1>We couldn’t check your link</h1>
        <p className="pub-lede">
          {screen.limited ? RESET_TOO_MANY_TRIES : 'Please try again.'}
        </p>
        <div className="pub-acts">
          <PubButton kind="go" onClick={retry}>
            Try again
          </PubButton>
        </div>
      </JoinCard>
    );
  if (screen.step === 'unknown')
    return (
      <JoinCard inside="wonder">
        <h1>We couldn’t tell whether your page was reset</h1>
        <p className="pub-lede">Your dashboard shows where it stands.</p>
        <ToDashboard />
      </JoinCard>
    );

  const { view } = screen;
  switch (view.kind) {
    case 'sign_in':
      return (
        <JoinEmailCode
          title={view.heading}
          lede={view.lede}
          onSignedIn={signedIn}
        />
      );
    case 'open':
      return (
        <JoinCard wide>
          <h1>{view.heading}</h1>
          <p className="pub-lede">{asLine(view.lede)}</p>
          <h2 className="pub-small" id="reset-clears">
            This clears
          </h2>
          <ul className="pub-ticks" aria-labelledby="reset-clears">
            {view.clears.map((line) => (
              <li key={line}>
                <NavIcon name="x" />
                {asLine(line)}
              </li>
            ))}
          </ul>
          <h2 className="pub-small" id="reset-keeps">
            {view.keepsHeading}
          </h2>
          <ul className="pub-ticks" aria-labelledby="reset-keeps">
            {view.keeps.map((line) => (
              <li key={line}>
                <NavIcon name="check" />
                {asLine(line)}
              </li>
            ))}
          </ul>
          <PubNote tone="warn" title={asTitle(view.alarm.title)} />
          {screen.error && (
            <PubNote tone="bad" title="Nothing changed">
              {screen.error}
            </PubNote>
          )}
          <div className="pub-two">
            <PubButton
              kind="danger"
              onClick={() => void confirm()}
              disabled={busy !== null}
              busy={busy === 'confirm'}
            >
              {busy === 'confirm' ? 'Resetting' : view.confirm}
            </PubButton>
            <PubButton
              onClick={() => void decline()}
              disabled={busy !== null}
              busy={busy === 'decline'}
            >
              {asLine(view.decline)}
            </PubButton>
          </div>
        </JoinCard>
      );
    case 'done':
      return (
        <JoinCard inside="glad">
          <h1>{view.heading}</h1>
          <div className="pub-acts">
            <Link className={pubButton('go')} href={view.action.href}>
              Set up my page
            </Link>
          </div>
        </JoinCard>
      );
    // Refused, expired, cancelled, declined and invalid: the words, and the way back.
    default:
      return (
        <JoinCard inside={resetFace(view.kind)}>
          <h1>{asTitle(view.heading)}</h1>
          {view.text && <p className="pub-lede">{asLine(view.text)}</p>}
          <ToDashboard />
        </JoinCard>
      );
  }
}
