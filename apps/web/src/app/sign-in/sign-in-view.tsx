'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { EmailCodeForm } from '@/components/account/email-code-form';
import { takeJoinCode } from '@/lib/business/join-link';
import { safeNext, signedInRedirect } from '@/lib/safe-next';
import { apiFetch } from '@/lib/session-client';
import { SIGN_IN_WAIT_CLASS, SIGN_IN_WAIT_MS } from '@/lib/sign-in-gate';
import { readSignedInHint } from '@/lib/signed-in-hint';
import { signedInLanding } from '@/lib/signed-in-landing';

export function SignInView({
  businessSignup = false,
}: {
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  const router = useRouter();
  const requested = useSearchParams().get('next');
  // Owner, 15 Dec 2026: someone already signed in is sent on, as /sign-up does: to a safe `next`
  // (safeNext, so never off the site) or the dashboard. With the browser's signed-in note the card
  // waits instead of showing the form (sign-in-gate: set before first paint by the page's head
  // script, and here again on a client navigation, where that script doesn't run). A 401 (which
  // also clears the note, in session-client) or a failed check shows the form; so does the time
  // limit, if the check never answers. Without the note the form shows at once, as before.
  useEffect(() => {
    const root = document.documentElement;
    const reveal = () => root.classList.remove(SIGN_IN_WAIT_CLASS);
    root.classList.toggle(SIGN_IN_WAIT_CLASS, readSignedInHint());
    const limit = window.setTimeout(reveal, SIGN_IN_WAIT_MS);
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
    };
  }, [router, requested]);
  return (
    <>
      <EmailCodeForm
        onSignedIn={(result) => {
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
        }}
      />
      <p className="auth-switch">
        New to TipMe? <Link href="/sign-up">Create your page</Link>
        <br />
        <Link href="/recover">Can’t get into your email?</Link>
      </p>
    </>
  );
}
