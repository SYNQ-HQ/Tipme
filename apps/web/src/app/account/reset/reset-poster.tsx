'use client';
import { EmailCodeForm } from '@/components/account/email-code-form';
import {
  AccountStage,
  BusyDots,
  CardSkeleton,
  CardSlip,
  GoLink,
  ICON,
  Icon,
  type PosterProps,
} from '@/components/account-poster/account-poster';
import { RESET_TOO_MANY_TRIES } from '@/lib/account-reset-flow';
import { useResetFlow } from './use-reset-flow';

const CHIP = 'Reset your page';
/** The ink poster of a reset still to be decided (board RESETP). */
const ink = (lede?: string, title = 'Reset your page?'): PosterProps => ({
  ink: true,
  chip: CHIP,
  title,
  highlight: title === 'Reset your page?' ? 'page?' : undefined,
  lede,
});

/**
 * The person's reset link, in the poster style (the account board's A11, approved 15 Dec 2026): ink,
 * the two lists, the alarm, and “Reset my page” in red beside the outlined “Don’t reset”. Every read,
 * request, focus move and word is today's (useResetFlow and account-reset-flow.ts, shared with
 * reset-flow.tsx): nothing changes until they confirm, and a failed confirm never claims a reset it
 * can't prove.
 */
export function ResetPoster() {
  const { screen, busy, confirm, decline, retry, signedIn } = useResetFlow();

  if (screen.step === 'checking')
    return (
      <AccountStage poster={ink('Checking your link.')}>
        <CardSkeleton label="Checking your link" />
      </AccountStage>
    );

  if (screen.step === 'unread')
    return (
      <AccountStage
        poster={ink(
          screen.limited
            ? RESET_TOO_MANY_TRIES
            : 'We couldn’t check your link. Please try again.',
        )}
      >
        <button type="button" className="ap-go" onClick={retry}>
          Try again
        </button>
      </AccountStage>
    );

  if (screen.step === 'unknown')
    return (
      <AccountStage
        poster={ink(
          'Open your dashboard to see where it stands.',
          'We couldn’t tell whether your page was reset',
        )}
      >
        <GoLink href="/dashboard">Go to your dashboard</GoLink>
      </AccountStage>
    );

  const { view } = screen;
  switch (view.kind) {
    case 'sign_in':
      return (
        <AccountStage poster={ink(view.lede, view.heading)}>
          <EmailCodeForm onSignedIn={signedIn} />
        </AccountStage>
      );
    case 'open':
      return (
        <AccountStage poster={ink(view.lede, view.heading)}>
          <section className="ap-sec" aria-labelledby="reset-clears">
            <h2 id="reset-clears" className="ap-sec__h">
              {view.clearsHeading}
            </h2>
            <ul className="ap-list">
              {view.clears.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
          <section className="ap-sec" aria-labelledby="reset-keeps">
            <h2 id="reset-keeps" className="ap-sec__h">
              {view.keepsHeading}
            </h2>
            <ul className="ap-list">
              {view.keeps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
          {/* Today's StandingWarning is a status; the board's alarm keeps that role. */}
          <div className="ap-alarm" role="status">
            <span className="ap-alarm__ic">
              <Icon d={ICON.warn} />
            </span>
            <span className="ap-alarm__txt">
              <b>{view.alarm.title}</b>
              <span>{view.alarm.text}</span>
            </span>
          </div>
          {screen.error && (
            <CardSlip tone="error" title="Nothing changed">
              {screen.error}
            </CardSlip>
          )}
          <div className="ap-row2">
            <button
              type="button"
              className="ap-go ap-go--red"
              onClick={() => void confirm()}
              disabled={busy !== null}
              aria-busy={busy === 'confirm'}
            >
              {busy === 'confirm' && <BusyDots />}
              {view.confirm}
            </button>
            <button
              type="button"
              className="ap-go ap-go--sec"
              onClick={() => void decline()}
              disabled={busy !== null}
              aria-busy={busy === 'decline'}
            >
              {busy === 'decline' && <BusyDots />}
              {view.decline}
            </button>
          </div>
        </AccountStage>
      );
    case 'done':
      return (
        <AccountStage
          poster={{
            chip: CHIP,
            done: true,
            title: view.heading,
            highlight: 'again',
          }}
        >
          <GoLink href={view.action.href}>{view.action.label}</GoLink>
        </AccountStage>
      );
    // Refused, expired, cancelled, declined and invalid: the words, and the way back.
    default:
      return (
        <AccountStage poster={ink(view.text, view.heading)}>
          <GoLink href="/dashboard" secondary>
            Go to your dashboard
          </GoLink>
        </AccountStage>
      );
  }
}
