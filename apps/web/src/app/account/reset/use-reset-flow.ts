'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AccountResetConfirmResult,
  AccountResetDeclineResult,
  AccountResetPreview,
} from '@tipme/contracts';
import {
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
 * shows is decided in `account-reset-flow.ts`, where it is unit-tested. The page's whole logic,
 * shared by today's view and the poster page (the account board's A11, 15 Dec 2026).
 */
export function useResetFlow() {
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

  /** "Try again" on a link that couldn't be read. */
  const retry = () => {
    setScreen({ step: 'checking' });
    void look(token);
  };
  /** Signed in from the page's own email form: the link is read again. */
  const signedIn = () => void look(token);

  return { screen, busy, confirm, decline, retry, signedIn };
}
