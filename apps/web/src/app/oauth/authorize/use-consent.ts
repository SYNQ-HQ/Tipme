'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthorizeCheck } from '@tipme/contracts';
import { forgetAllPendingInvites } from '@/lib/business/pending-invite';
import { clearDashboardTickets } from '@/lib/dashboard-tickets';
import { refusal, type Refused } from '@/lib/developers/developer-words';
import { apiFetch } from '@/lib/session-client';

type Shown =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'check'; check: AuthorizeCheck };

/** The live key gates' refusals, in the developer pages' words (fix round 1, I-1); else null. */
const CODE_REFUSALS = new Set([
  'CODE_INVALID',
  'CODE_EXPIRED',
  'SIGN_IN_LOCKED',
  'TOO_MANY_CODES',
  'LIVE_KEY_HELD',
  'EMAIL_VERIFICATION_REQUIRED',
  'RATE_LIMITED',
]);
function codeRefusal(r: Refused): string | null {
  return CODE_REFUSALS.has(r.code) ? refusal(r) : null;
}

/** This exact request, for the sign-in link's `next` (safeNext keeps /oauth/authorize and its query). */
function hereNext(): string {
  return `/oauth/authorize${location.search}`;
}

/**
 * The consent page's whole logic, shared by today's page and the redesign: the API's check of the
 * link, Allow and Cancel, the emailed code, and signing out.
 */
export function useConsent() {
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [busy, setBusy] = useState<'' | 'allow' | 'cancel'>('');
  const [failedDecide, setFailedDecide] = useState(false);
  // Your own app into your own live account (fix round 1, I-1): the emailed live key code.
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState<'' | 'sending' | 'sent' | 'failed'>(
    '',
  );
  const [codeError, setCodeError] = useState('');
  const [next, setNext] = useState('/oauth/authorize');
  const leaving = useRef(false);
  const allowNow = useRef<(() => void) | null>(null);
  // Step 9 (review I-1): the token of the fee on the screen, sent back with Allow, so only the fee
  // the person saw is stored. A fee changed meanwhile brings the screen back with the new one.
  const feeToken = useRef<string | null>(null);

  const go = useCallback((check: AuthorizeCheck) => {
    if (check.view === 'auto' && check.redirect) {
      leaving.current = true;
      location.assign(check.redirect);
      return;
    }
    // Nothing new to ask (decision 7): Allow is posted at once, with no screen. The check wrote nothing.
    if (check.view === 'again') {
      setShown({ kind: 'loading' });
      allowNow.current?.();
      return;
    }
    feeToken.current = check.view === 'ask' ? (check.feeToken ?? null) : null;
    setShown({ kind: 'check', check });
  }, []);

  const read = useCallback(() => {
    setShown({ kind: 'loading' });
    void apiFetch<AuthorizeCheck>(
      `/v1/oauth/authorize/check${location.search}`,
    ).then((result) => {
      if (result.ok) go(result.data);
      // While Connect with TipMe is off (404) the link can't be used: the plain bad-link page.
      else if (result.status === 404) go({ view: 'bad' });
      else setShown({ kind: 'failed' });
    });
  }, [go]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the request is read after hydration
    setNext(hereNext());
    read();
  }, [read]);

  const decide = useCallback(
    async (decision: 'allow' | 'cancel', emailCode?: string) => {
      setBusy(decision);
      setFailedDecide(false);
      setCodeError('');
      const result = await apiFetch<AuthorizeCheck>(
        '/v1/oauth/authorize/decide',
        {
          method: 'POST',
          body: {
            query: location.search.replace(/^\?/, ''),
            decision,
            ...(emailCode ? { emailCode } : {}),
            ...(decision === 'allow' && feeToken.current
              ? { feeToken: feeToken.current }
              : {}),
          },
        },
      );
      if (result.ok) {
        go(result.data);
        if (result.data.view !== 'auto' || !result.data.redirect) setBusy('');
        return;
      }
      // The live key's gates (I-1): a wrong or used code, too many tries, or held after an email change.
      const refused = codeRefusal(result);
      if (refused) {
        setBusy('');
        setCodeError(refused);
        return;
      }
      // Signed out, or locked, meanwhile: the sign-in state, then back here.
      if (result.status === 401 || result.status === 423) {
        read();
        setBusy('');
        return;
      }
      setBusy('');
      setFailedDecide(true);
    },
    [go, read],
  );

  useEffect(() => {
    allowNow.current = () => void decide('allow');
  }, [decide]);

  const sendCode = async () => {
    setCodeSent('sending');
    const result = await apiFetch<{ sent: true }>(
      '/v1/me/developer/keys/code',
      { method: 'POST', body: {} },
    );
    setCodeSent(result.ok ? 'sent' : 'failed');
    if (!result.ok) setCodeError(refusal(result));
  };

  const signOut = async () => {
    forgetAllPendingInvites();
    await apiFetch('/v1/auth/sign-out', { method: 'POST', body: {} });
    // As the dashboard's own Sign out: no ticket of theirs left for the next person.
    void clearDashboardTickets();
    read();
  };

  return {
    shown,
    busy,
    failedDecide,
    code,
    setCode,
    codeSent,
    codeError,
    next,
    read,
    decide,
    sendCode,
    signOut,
  };
}
