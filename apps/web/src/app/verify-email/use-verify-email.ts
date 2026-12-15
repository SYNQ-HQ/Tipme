'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/session-client';

export type VerifyState = 'checking' | 'confirmed' | 'invalid';

/**
 * Confirming an email from its link: the page's whole logic, shared by today's card and the poster
 * page (the account board's A9, 15 Dec 2026). The link's token is in the fragment (#v=…), so it never
 * reaches a server log; it leaves the address bar at once and goes to the API only in a POST body.
 */
export function useVerifyEmail(): VerifyState {
  const [state, setState] = useState<VerifyState>('checking');
  useEffect(() => {
    const token = new URLSearchParams(location.hash.slice(1)).get('v') ?? '';
    history.replaceState(null, '', location.pathname);
    void apiFetch('/v1/auth/email/confirm', {
      method: 'POST',
      body: { token },
    }).then((result) => setState(result.ok ? 'confirmed' : 'invalid'));
  }, []);
  return state;
}
