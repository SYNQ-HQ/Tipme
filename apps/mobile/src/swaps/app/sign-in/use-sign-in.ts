import { useRouter } from 'expo-router';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { takeJoinCode } from '@/lib/business/join-link';
import { safeNext, signedInRedirect } from '@/lib/safe-next';
import { apiFetch } from '@/lib/session-client';
import { signedInLanding } from '@/lib/signed-in-landing';
import { leaveTo } from '~/account/leave';
import { whereTo } from '~/native/links';

/**
 * The website's session check and landing, without the head script that hides the page's form. A place
 * the app has no screen for (the admin area, connecting an app) opens the dashboard: nobody is left on
 * "Welcome back" with a web page closed over it.
 */
export function useSignIn(businessSignup: boolean) {
  const router = useRouter();
  const requested = useSearchParams().get('next');
  useEffect(() => {
    let live = true;
    void apiFetch('/v1/me/profile').then((profile) => {
      if (!live) return;
      const to = signedInRedirect(profile.status, requested, location.origin);
      if (to) leaveTo(router, onPhone(to));
    });
    return () => {
      live = false;
    };
  }, [router, requested]);

  return (result: SignInVerified) => {
    const next = safeNext(requested, location.origin);
    const landing = signedInLanding(result, next);
    const toWork =
      landing === '/sign-up' &&
      next.startsWith('/dashboard/work') &&
      takeJoinCode() !== null &&
      businessSignup;
    leaveTo(router, onPhone(toWork ? next : landing));
  };
}

const onPhone = (path: string) => {
  const { kind, to } = whereTo(path);
  return kind === 'screen' ? to : '/dashboard';
};
