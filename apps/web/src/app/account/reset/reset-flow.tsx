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
  clearResetToken,
  resetViewOf,
  takeResetToken,
  type ResetView,
} from '@/lib/account-reset-flow';
import { apiFetch } from '@/lib/session-client';

type Screen =
  | { step: 'checking' }
  | { step: 'view'; view: ResetView }
  /** The preview couldn't be read: too many tries, or no answer. */
  | { step: 'unread'; limited: boolean }
  /** A confirm whose outcome is unknown, and the link no longer answers "open". */
  | { step: 'unknown' };

/** States where the link can't be used again: the tab forgets the token. */
const FINAL = new Set<ResetView['kind']>([
  'done',
  'declined',
  'expired',
  'cancelled',
  'invalid',
]);

const TITLE = 'Reset your page?';

/**
 * The person's reset link (spec 2026-11-27 §5.4, §7.2). The token comes from the fragment only, is
 * taken out of the address bar at once, and goes to the API only in a POST body. Signed out, they
 * sign in right here, so the link survives sign-in, and the preview is read again.
 */
export function ResetFlow() {
  const [token, setToken] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ step: 'checking' });
  const [busy, setBusy] = useState<'confirm' | 'decline' | null>(null);
  const [error, setError] = useState('');
  const first = useRef(true);

  const show = useCallback((view: ResetView) => {
    if (FINAL.has(view.kind)) clearResetToken();
    setScreen({ step: 'view', view });
  }, []);

  /** Reads the link as it is now. Changes nothing on the server. */
  const look = useCallback(
    async (
      resetToken: string | null,
    ): Promise<AccountResetPreview | 'signed_out' | 'unread' | null> => {
      setError('');
      if (!resetToken) {
        show(resetViewOf(null, true));
        return null;
      }
      const preview = await apiFetch<AccountResetPreview>(
        '/v1/me/account-reset/preview',
        { method: 'POST', body: { token: resetToken } },
      );
      if (preview.ok) {
        show(resetViewOf(preview.data, true));
        return preview.data;
      }
      if (preview.status === 401) {
        show(resetViewOf(null, false));
        return 'signed_out';
      }
      if (preview.status === 400) {
        show(resetViewOf(null, true));
        return null;
      }
      setScreen({ step: 'unread', limited: preview.status === 429 });
      return 'unread';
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
    setError('');
    const result = await apiFetch<AccountResetConfirmResult>(
      '/v1/me/account-reset/confirm',
      { method: 'POST', body: { token } },
    );
    if (result.ok) {
      setBusy(null);
      show(resetViewOf(result.data, true));
      return;
    }
    if (result.status === 401) {
      setBusy(null);
      show(resetViewOf(null, false));
      return;
    }
    // Refused before it ran (rate limit) or no answer: read the link again to see where it stands.
    const now = await look(token);
    setBusy(null);
    if (now === 'signed_out') return;
    if (typeof now === 'object' && now?.state === 'open') {
      setError(
        result.status === 429
          ? 'Too many tries. Please wait a while and try again.'
          : 'We couldn’t reset your page. Please try again.',
      );
      return;
    }
    // A used link reads as invalid, so the reset may have gone through: claim nothing.
    if (now === 'unread' || now === null || now.state === 'invalid')
      setScreen({ step: 'unknown' });
  };

  const decline = async () => {
    if (!token || busy) return;
    setBusy('decline');
    setError('');
    const result = await apiFetch<AccountResetDeclineResult>(
      '/v1/me/account-reset/decline',
      { method: 'POST', body: { token } },
    );
    setBusy(null);
    if (result.ok) show(resetViewOf(result.data, true));
    else if (result.status === 401) show(resetViewOf(null, false));
    else
      setError(
        result.status === 429
          ? 'Too many tries. Please wait a while and try again.'
          : 'We couldn’t do that. Please try again.',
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
            ? 'Too many tries. Please wait a while and try again.'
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
            {error && (
              <Slip dense tone="error" title="Nothing changed">
                {error}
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
    case 'refused':
      return (
        <AuthStage title={view.heading} lede={view.text}>
          {toDashboard}
        </AuthStage>
      );
    default:
      return (
        <AuthStage title={view.heading} lede={view.text}>
          {toDashboard}
        </AuthStage>
      );
  }
}
