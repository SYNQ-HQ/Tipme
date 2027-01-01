'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BrowserLockOpen, BrowserLockView } from '@tipme/contracts';
import { noteOff, noteOpen } from '@/lib/browser-lock';
import { unlockRefusal } from '@/lib/browser-lock-words';
import { clearDashboardTickets } from '@/lib/dashboard-tickets';
import { apiFetch, type SessionResult } from '@/lib/session-client';
import { forgetAllPendingInvites } from '@/lib/business/pending-invite';

const LOCK = '/v1/me/browser-lock';

/** Left the way the dashboard's own Sign out leaves: nothing of this person's kept for the next one. */
async function leave(to: string): Promise<void> {
  forgetAllPendingInvites();
  await clearDashboardTickets();
  location.replace(to);
}

/** The locked page's work: whose account it is, the PIN, the emailed code and signing out. */
export function useLocked() {
  /** Null while the server is asked, `failed` when it didn't answer. */
  const [view, setView] = useState<BrowserLockView | 'failed' | null>(null);
  const [step, setStep] = useState<'pin' | 'code'>('pin');
  const [busy, setBusy] = useState<'' | 'open' | 'code' | 'out'>('');
  const [error, setError] = useState('');
  /** Codes sent on this visit: the second one is said to be new. */
  const [sent, setSent] = useState(0);
  const working = useRef(false);

  const read = useCallback(async () => {
    const answer = await apiFetch<BrowserLockView>(LOCK);
    if (answer.ok) {
      if (!answer.data.on) noteOff();
      else if (!answer.data.locked) noteOpen();
      else setView(answer.data);
    } else if (answer.status === 404) noteOff();
    else if (answer.status === 401)
      await leave(
        `/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`,
      );
    else setView('failed');
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server is asked once, on arrival
    void read();
    // Another tab was unlocked: this browser is one session, so this tab is open too.
    const elsewhere = () => void read();
    window.addEventListener('storage', elsewhere);
    // The connection is back: whose account it is can be asked again.
    window.addEventListener('online', elsewhere);
    return () => {
      window.removeEventListener('storage', elsewhere);
      window.removeEventListener('online', elsewhere);
    };
  }, [read]);

  /** One job at a time; a refusal is put into words, and says when a PIN can't open it any more. */
  const run = async <T>(
    job: 'open' | 'code' | 'out',
    send: () => Promise<SessionResult<T>>,
    done: () => void | Promise<void>,
  ) => {
    if (working.current) return;
    working.current = true;
    setBusy(job);
    setError('');
    const answer = await send();
    if (answer.ok) await done();
    else if (answer.status === 404) noteOff();
    else if (answer.status === 401) await read();
    else {
      const refusal = unlockRefusal(answer);
      if ('error' in refusal) setError(refusal.error);
      else
        setView((now) =>
          now && now !== 'failed' ? { ...now, pin: refusal.pin } : now,
        );
    }
    working.current = false;
    setBusy('');
  };

  return {
    view,
    step,
    busy,
    error,
    say: setError,
    sent,
    retry: () => {
      setView(null);
      void read();
    },
    open: (body: BrowserLockOpen) =>
      run(
        'open',
        () => apiFetch(`${LOCK}/open`, { method: 'POST', body }),
        () => noteOpen(),
      ),
    sendCode: () =>
      run(
        'code',
        () => apiFetch(`${LOCK}/code`, { method: 'POST', body: {} }),
        () => {
          setSent((n) => n + 1);
          setStep('code');
        },
      ),
    usePin: () => {
      setError('');
      setStep('pin');
    },
    signOut: () =>
      run(
        'out',
        () => apiFetch('/v1/auth/sign-out', { method: 'POST', body: {} }),
        () => leave('/sign-in'),
      ),
  };
}
