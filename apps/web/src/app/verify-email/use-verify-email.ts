'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/session-client';

export type VerifyState = 'checking' | 'confirmed' | 'invalid';

/**
 * Confirming an email from its link: the page's whole logic, shared by today's card, the poster page
 * (the account board's A9, 15 Dec 2026) and the redesign. The link's token is in the fragment (#v=…),
 * so it never reaches a server log; it leaves the address bar at once and goes to the API only in a
 * POST body. It stays in this page's memory, so a check that got no answer can be sent again.
 */
export function useVerifyLink(): {
  /** `unreached`: TipMe gave no answer about the link, so nothing is known about it. */
  state: VerifyState | 'unreached';
  again: () => void;
} {
  const [state, setState] = useState<VerifyState | 'unreached'>('checking');
  const token = useRef('');
  const check = useCallback(() => {
    void apiFetch('/v1/auth/email/confirm', {
      method: 'POST',
      body: { token: token.current },
    }).then((result) =>
      setState(
        result.ok
          ? 'confirmed'
          : result.code === 'NETWORK' ||
              result.status === 429 ||
              result.status >= 500
            ? 'unreached'
            : 'invalid',
      ),
    );
  }, []);
  useEffect(() => {
    token.current = new URLSearchParams(location.hash.slice(1)).get('v') ?? '';
    history.replaceState(null, '', location.pathname);
    check();
  }, [check]);
  const again = () => {
    setState('checking');
    check();
  };
  return { state, again };
}

/** Today's card and the poster page know three states: no answer reads as a link that doesn't work. */
export function useVerifyEmail(): VerifyState {
  const { state } = useVerifyLink();
  return state === 'unreached' ? 'invalid' : state;
}
