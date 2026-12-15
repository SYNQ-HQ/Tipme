'use client';
import { useRouter } from 'next/navigation';
import { useLayoutEffect } from 'react';
import { signedInRedirect } from '@/lib/safe-next';
import { apiFetch } from '@/lib/session-client';
import { beginSignInWait, SIGN_IN_WAIT_CLASS } from '@/lib/sign-in-gate';
import { readSignedInHint } from '@/lib/signed-in-hint';

/**
 * Owner, 15 Dec 2026: someone already signed in is sent on, as /sign-up does: to a safe `next`
 * (safeNext, so never off the site) or the dashboard. Mounted once per visit, beside the form, so
 * one check decides. With the browser's signed-in note the form waits hidden (lib/sign-in-gate);
 * a 401 (which also clears the note, in session-client), a failed check or the time limit shows
 * it. A layout effect, so a client navigation sets the waiting state before its first paint.
 * Leaving the page takes the waiting state off <html>.
 */
export function SignInGate() {
  const router = useRouter();
  useLayoutEffect(() => {
    const root = document.documentElement;
    const reveal = () => root.classList.remove(SIGN_IN_WAIT_CLASS);
    const left = beginSignInWait(
      window as unknown as Record<string, unknown>,
      root,
      readSignedInHint(),
      Date.now(),
    );
    const limit = window.setTimeout(reveal, left);
    const requested = new URLSearchParams(location.search).get('next');
    let live = true;
    void apiFetch('/v1/me/profile').then((profile) => {
      if (!live) return;
      const to = signedInRedirect(profile.status, requested, location.origin);
      if (to) router.replace(to);
      else reveal();
    });
    return () => {
      live = false;
      window.clearTimeout(limit);
      reveal();
    };
  }, [router]);
  return null;
}
