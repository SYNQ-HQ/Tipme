'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type {
  ClaimLinkPreview,
  MyProfile,
  UsernameClaimed,
} from '@tipme/contracts';
import {
  claimPreviewWords,
  claimRefusalWords,
  clearClaimLink,
  stateAfterRefusedClaim,
  takeClaimCode,
} from '@/lib/claim-link';
import { markClaimed } from '@/lib/claim-moment';
import { apiFetch } from '@/lib/session-client';

// The link's end, in Lagos time ("2 December 2026").
export const claimLinkDay = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'Africa/Lagos',
});

export type ClaimClosed =
  Exclude<ClaimLinkPreview['state'], 'open'> | 'limited';
export type ClaimScreen =
  | { step: 'checking' }
  | { step: 'closed'; state: ClaimClosed }
  | { step: 'sign-in'; name: string; expiresAt: string }
  | {
      step: 'confirm';
      name: string;
      expiresAt: string;
      /** The person's username now; null when they have no page yet. */
      current: string | null;
    }
  | { step: 'claimed'; name: string; previous: string | null };

/** A link that can't be used, in plain words (too many tries from here included). */
export function claimClosedWords(state: ClaimClosed): {
  title: string;
  text: string;
} {
  return state === 'limited'
    ? {
        title: 'Too many tries from here',
        text: 'There have been a lot of tries from this connection. Wait an hour, then open the link again.',
      }
    : claimPreviewWords(state);
}

/**
 * Claiming a username someone at TipMe kept for you (handover): the whole of the page's logic,
 * shared by today's view and the poster one (the account board's A8, 15 Dec 2026), so both read the
 * code, ask the API and react exactly alike. The link is checked before anything else, so a used,
 * expired or cancelled one says so at once. Then the person signs up or signs in (one email form
 * does both), confirms, and the name moves to their page, or becomes their page. The code comes
 * from the fragment only (takeClaimCode) and travels to the API only in a POST body.
 */
export function useClaimLink() {
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [view, setView] = useState<ClaimScreen>({ step: 'checking' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  /** What the link is now, and where this person is: signed out, without a page, or with one. */
  const look = useCallback(async (claimCode: string | null) => {
    if (!claimCode) {
      setView({ step: 'closed', state: 'invalid' });
      return;
    }
    const preview = await apiFetch<ClaimLinkPreview>(
      '/v1/handles/claim-link/preview',
      { method: 'POST', body: { code: claimCode } },
    );
    if (!preview.ok) {
      setView({
        step: 'closed',
        state: preview.status === 429 ? 'limited' : 'invalid',
      });
      return;
    }
    const link = preview.data;
    if (link.state !== 'open') {
      clearClaimLink();
      setView({ step: 'closed', state: link.state });
      return;
    }
    const me = await apiFetch<MyProfile>('/v1/me/profile');
    if (me.ok)
      setView({
        step: 'confirm',
        name: link.name,
        expiresAt: link.expiresAt,
        current: me.data.handle,
      });
    else if (me.status === 404)
      setView({
        step: 'confirm',
        name: link.name,
        expiresAt: link.expiresAt,
        current: null,
      });
    else
      setView({ step: 'sign-in', name: link.name, expiresAt: link.expiresAt });
  }, []);

  useEffect(() => {
    const read = () => {
      const taken = takeClaimCode();
      setCode(taken);
      setError('');
      void look(taken);
    };
    read();
    // Another link pasted into this tab changes only the fragment: read it as a new one.
    const another = () => {
      if (!location.hash) return;
      setView({ step: 'checking' });
      read();
    };
    window.addEventListener('hashchange', another);
    return () => window.removeEventListener('hashchange', another);
  }, [look]);

  const claim = async () => {
    if (!code || view.step !== 'confirm') return;
    setBusy(true);
    setError('');
    const result = await apiFetch<UsernameClaimed>('/v1/me/username-claim', {
      method: 'POST',
      body: { code },
    });
    setBusy(false);
    if (result.ok) {
      clearClaimLink();
      if (result.data.created) {
        // A new page: the same welcome as any sign-up, with its one-time moment.
        markClaimed(result.data.handle);
        router.replace('/dashboard/welcome');
        return;
      }
      setView({
        step: 'claimed',
        name: result.data.handle,
        previous: result.data.previous,
      });
      return;
    }
    if (result.code === 'CLAIM_LINK_INVALID') {
      // Show what the link is now, but never offer Claim again for this refusal: an "open" answer
      // here still can't be claimed, so it reads as cancelled (no loop).
      const now = await apiFetch<ClaimLinkPreview>(
        '/v1/handles/claim-link/preview',
        { method: 'POST', body: { code } },
      );
      clearClaimLink();
      setView({
        step: 'closed',
        state: now.ok ? stateAfterRefusedClaim(now.data.state) : 'invalid',
      });
      return;
    }
    setError(claimRefusalWords(result.code, result.status));
  };

  /** Signed in from the page's own email form: the link is read again. */
  const signedIn = () => void look(code);
  /** The claimed page's way on. */
  const toDashboard = () => router.push('/dashboard');

  return { view, busy, error, claim, signedIn, toDashboard };
}
