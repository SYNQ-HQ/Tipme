'use client';
import Link from 'next/link';
import { Button, Skeleton, Slip, StandingWarning } from '@tipme/ui';
import { AuthStage } from '@/components/account/auth-stage';
import { EmailCodeForm } from '@/components/account/email-code-form';
import { RESET_TOO_MANY_TRIES } from '@/lib/account-reset-flow';
import { useResetFlow } from './use-reset-flow';

const TITLE = 'Reset your page?';

/** Today's page. What it does lives in useResetFlow, shared with the poster page. */
export function ResetFlow() {
  const { screen, busy, confirm, decline, retry, signedIn } = useResetFlow();

  const toDashboard = (
    <div className="auth-form reset-flush">
      <Link className="tm-button tm-button--secondary" href="/dashboard">
        Go to your dashboard
      </Link>
    </div>
  );

  if (screen.step === 'checking')
    return (
      <AuthStage title={TITLE} lede="Checking your link.">
        <Skeleton label="Checking your link" />
      </AuthStage>
    );

  if (screen.step === 'unread')
    return (
      <AuthStage
        title={TITLE}
        lede={
          screen.limited
            ? RESET_TOO_MANY_TRIES
            : 'We couldn’t check your link. Please try again.'
        }
      >
        <div className="auth-form reset-flush">
          <Button variant="continue" onClick={retry}>
            Try again
          </Button>
        </div>
      </AuthStage>
    );

  if (screen.step === 'unknown')
    return (
      <AuthStage
        title="We couldn’t tell whether your page was reset"
        lede="Open your dashboard to see where it stands."
      >
        <div className="auth-form reset-flush">
          <Link className="tm-button tm-button--continue" href="/dashboard">
            Go to your dashboard
          </Link>
        </div>
      </AuthStage>
    );

  const { view } = screen;
  switch (view.kind) {
    case 'sign_in':
      return (
        <AuthStage title={view.heading} lede={view.lede}>
          <EmailCodeForm onSignedIn={signedIn} />
        </AuthStage>
      );
    case 'open':
      return (
        <AuthStage title={view.heading} lede={view.lede}>
          <div className="auth-form reset-flush reset-choice">
            <section aria-labelledby="reset-clears">
              <h2 id="reset-clears">{view.clearsHeading}</h2>
              <ul className="reset-list">
                {view.clears.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="reset-keeps">
              <h2 id="reset-keeps">{view.keepsHeading}</h2>
              <ul className="reset-list">
                {view.keeps.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <StandingWarning title={view.alarm.title}>
              {view.alarm.text}
            </StandingWarning>
            {screen.error && (
              <Slip dense tone="error" title="Nothing changed">
                {screen.error}
              </Slip>
            )}
            <div className="reset-choice__actions">
              <Button
                variant="continue"
                onClick={() => void confirm()}
                disabled={busy !== null}
                aria-busy={busy === 'confirm'}
              >
                {view.confirm}
              </Button>
              <Button
                variant="secondary"
                onClick={() => void decline()}
                disabled={busy !== null}
                aria-busy={busy === 'decline'}
              >
                {view.decline}
              </Button>
            </div>
          </div>
        </AuthStage>
      );
    case 'done':
      return (
        <AuthStage title={view.heading}>
          <div className="auth-form reset-flush">
            <Link
              className="tm-button tm-button--continue"
              href={view.action.href}
            >
              {view.action.label}
            </Link>
          </div>
        </AuthStage>
      );
    // Refused, expired, cancelled, declined and invalid: the words, and the way back.
    default:
      return (
        <AuthStage title={view.heading} lede={view.text}>
          {toDashboard}
        </AuthStage>
      );
  }
}
