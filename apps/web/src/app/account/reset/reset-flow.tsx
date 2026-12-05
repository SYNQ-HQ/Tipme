'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AccountResetConfirmResult,
  AccountResetDeclineResult,
  AccountResetPreview,
} from '@tipme/contracts';
import { Button, Skeleton, Slip, StandingWarning } from '@tipme/ui';
import { AuthStage } from '@/components/account/auth-stage';
import { EmailCodeForm } from '@/components/account/email-code-form';
import {
  RESET_TOO_MANY_TRIES,
  clearResetToken,
  resetViewOf,
  screenAfterFailedConfirm,
  screenAfterFailedDecline,
  screenAfterPreview,
  takeResetToken,
  type PreviewRead,
  type ResetScreen,
  type ResetView,
} from '@/lib/account-reset-flow';
import { apiFetch } from '@/lib/session-client';

/** States where the link can't be used again: the tab forgets the token. */
const FINAL = new Set<ResetView['kind']>([
  'done',
  'declined',
  'expired',
  'cancelled',
  'invalid',
]);

const TITLE = 'Reset your page?';

/** Reads the link as it is now. Changes nothing on the server. */
async function readPreview(token: string): Promise<PreviewRead> {
  const preview = await apiFetch<AccountResetPreview>(
    '/v1/me/account-reset/preview',
    { method: 'POST', body: { token } },
  );
  return preview.ok
    ? { ok: true, preview: preview.data }
    : { ok: false, status: preview.status };
}

/**
 * The person's reset link (spec 2026-11-27 §5.4, §7.2). The token comes from the fragment only, is
 * taken out of the address bar at once, and goes to the API only in a POST body. Signed out, they
 * sign in right here, so the link survives sign-in, and the preview is read again. What each answer
 * shows is decided in `account-reset-flow.ts`, where it is unit-tested.
 */
export function ResetFlow() {
  const [token, setToken] = useState<string | null>(null);
  const [screen, setScreen] = useState<ResetScreen>({ step: 'checking' });
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null);
  const first = useRef(true);

  const show = useCallback((next: ResetScreen) => {
    if (next.step === 'view' && FINAL.has(next.view.kind)) clearResetToken();
    setScreen(next);
  }, []);

  const look = useCallback(
    async (resetToken: string | null) => {
      show(
        resetToken
          ? screenAfterPreview(await readPreview(resetToken))
          : { step: 'view', view: resetViewOf(null, true) },
      );
    },
    [show],
  );

  useEffect(() => {
    const read = () => {
      const taken = takeResetToken();
      setToken(taken);
      void look(taken);
    };
    read();
    // Another link pasted into this tab changes only the fragment: read it as a new one.
    const another = () => {
      if (!location.hash) return;
      setScreen({ step: 'checking' });
      read();
    };
    window.addEventListener('hashchange', another);
    return () => window.removeEventListener('hashchange', another);
  }, [look]);

  // Keyboard and screen reader users land on the new state, never on a button that has gone.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (screen.step !== 'checking') document.getElementById('main')?.focus();
  }, [screen]);

  const confirm = async () => {
    if (!token || busy) return;
    setBusy('confirm');
    const result = await apiFetch<AccountResetConfirmResult>(
      '/v1/me/account-reset/confirm',
      { method: 'POST', body: { token } },
    );
    if (result.ok) {
      setBusy(null);
      show({ step: 'view', view: resetViewOf(result.data, true) });
      return;
    }
    const known = screenAfterFailedConfirm(result.status);
    const next =
      known === 'reread'
        ? screenAfterFailedConfirm(result.status, await readPreview(token))
        : known;
    setBusy(null);
    // Only the second call ever answers 'reread'; this keeps the types honest.
    if (next !== 'reread') show(next);
  };

  const decline = async () => {
    if (!token || busy) return;
    setBusy('decline');
    const result = await apiFetch<AccountResetDeclineResult>(
      '/v1/me/account-reset/decline',
      { method: 'POST', body: { token } },
    );
    setBusy(null);
    if (result.ok) {
      show({ step: 'view', view: resetViewOf(result.data, true) });
      return;
    }
    const failed = screenAfterFailedDecline(result.status);
    if ('screen' in failed) show(failed.screen);
    else
      setScreen((current) =>
        current.step === 'view' ? { ...current, error: failed.error } : current,
      );
  };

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
          <Button
            variant="continue"
            onClick={() => {
              setScreen({ step: 'checking' });
              void look(token);
            }}
          >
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
          <EmailCodeForm onSignedIn={() => void look(token)} />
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
