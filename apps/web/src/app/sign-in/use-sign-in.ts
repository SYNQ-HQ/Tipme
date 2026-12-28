'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { takeJoinCode } from '@/lib/business/join-link';
import { safeNext, signedInRedirect } from '@/lib/safe-next';
import { apiFetch } from '@/lib/session-client';
import { keepWaiting, SIGN_IN_WAIT_CLASS } from '@/lib/sign-in-gate';
import { signedInLanding } from '@/lib/signed-in-landing';
import { afterCodeWithInvite } from '@/lib/tip-invites/words';

/**
 * /sign-in's session check and where a right code goes, shared by today's view (sign-in-view.tsx)
 * and the poster one (account entry board A1, behind the dashboard_poster switch). Moved out of
 * SignInView unchanged: the same safeNext, landing and invitation hand-off.
 */
export function useSignIn(businessSignup: boolean) {
  const router = useRouter();
  const requested = useSearchParams().get('next');
  // Owner, 15 Dec 2026: someone already signed in is sent on, as /sign-up does: to a safe `next`
  // (safeNext, so never off the site) or the dashboard. With the browser's signed-in note, the
  // page's head script hid the form behind a waiting line before first paint (lib/sign-in-gate).
  // This only ever takes that away: on a 401 (which also clears the note, in session-client), on a
  // failed check, or at once when this isn't that page load's first moments.
  useEffect(() => {
    const root = document.documentElement;
    const reveal = () => root.classList.remove(SIGN_IN_WAIT_CLASS);
    if (!keepWaiting(window as unknown as Record<string, unknown>, Date.now()))
      reveal();
    let live = true;
    void apiFetch('/v1/me/profile').then((profile) => {
      if (!live) return;
      const to = signedInRedirect(profile.status, requested, location.origin);
      if (to) router.replace(to);
      else reveal();
    });
    return () => {
      live = false;
    };
  }, [router, requested]);

  return (result: SignInVerified) => {
    // Invited to get a tip, with a page already: they say yes on the invite, unless they came to sign
    // in for something else.
    const invite = requested ? null : afterCodeWithInvite(result);
    if (invite) return router.replace(invite);
    // Staff may have no page of their own: the admin area never needs one. A business-only
    // login (business sign-up) lands on its business, never /sign-up.
    const next = safeNext(requested, location.origin);
    const landing = signedInLanding(result, next);
    // Business sign-up: an invitation link kept through sign-in goes back to Work, which
    // answers a manager's with no page; staff still choose a handle first (the dashboard
    // sends them to /sign-up, as today).
    const toWork =
      landing === '/sign-up' &&
      next.startsWith('/dashboard/work') &&
      takeJoinCode() !== null &&
      businessSignup;
    router.replace(toWork ? next : landing);
  };
}
