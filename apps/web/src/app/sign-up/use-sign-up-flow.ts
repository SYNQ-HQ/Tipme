'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { takeJoinCode } from '@/lib/business/join-link';
import { handleFromSearch } from '@/lib/handle-hint';
import { apiFetch } from '@/lib/session-client';
import { businessAskedWhileClosed, signUpPath } from '@/lib/sign-up-path';
import { afterCodeWithInvite } from '@/lib/tip-invites/words';
import type { ForkChoice } from './fork';

const tippedSteps = ['Your email', 'The code', 'Your username'] as const;
const businessSteps = [
  'Your email',
  'The code',
  'Your business',
  'First location',
] as const;

export type SignUpStep =
  'checking' | 'fork' | 'email' | 'handle' | 'business' | 'location';

/**
 * Sign-up's steps, shared by today's flow (sign-up-flow.tsx) and the poster one (account entry
 * board A3–A5, behind the dashboard_poster switch). Moved out of SignUpFlow unchanged: with
 * business sign-up off (or not yet known) it is today's three steps exactly: signed out → email and
 * code; signed in without a page → the handle; with a page → the dashboard. With it on (Task D3),
 * the card first asks "Get tipped" or "For businesses" unless the link already says
 * (`?for=business`, the home claim's handle, an invitation's `#join=`), and "For businesses" runs
 * four steps with no handle.
 */
export function useSignUpFlow({
  todayLede,
  businessSignup,
}: {
  todayLede: ReactNode;
  businessSignup: boolean;
}) {
  const router = useRouter();
  const [step, setStep] = useState<SignUpStep>('checking');
  const [path, setPath] = useState<ForkChoice>('tipped');
  const [signup, setSignup] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  // Business sign-up is off but the link asked for a business: the views say so above the card.
  const [businessClosed, setBusinessClosed] = useState(false);
  // Home's claim field sends the handle in the link. It is read once and kept in state, so it is
  // still here when the email and code steps are done and the handle step opens.
  const [hint] = useState(() =>
    typeof window === 'undefined'
      ? ''
      : handleFromSearch(window.location.search),
  );

  useEffect(() => {
    let live = true;
    void apiFetch('/v1/me/profile').then((profile) => {
      if (!live) return;
      if (!businessSignup) {
        // Today's flow, exactly, with a note when the link asked for a business (audit #16).
        setBusinessClosed(businessAskedWhileClosed(window.location.search));
        if (profile.ok) router.replace('/dashboard');
        else setStep(profile.status === 404 ? 'handle' : 'email');
        return;
      }
      setSignup(true);
      // An invitation link kept through sign-in counts as one in the address bar.
      const asked = signUpPath(
        window.location.search,
        window.location.hash || (takeJoinCode() ? '#join=' : ''),
      );
      const chosen: ForkChoice = asked === 'business' ? 'business' : 'tipped';
      setPath(chosen);
      if (profile.ok) {
        // Someone with a page adding a business uses the dashboard's own form.
        router.replace(
          chosen === 'business' ? '/dashboard/business/apply' : '/dashboard',
        );
        return;
      }
      const hasLogin = profile.status === 404;
      setSignedIn(hasLogin);
      if (asked === 'ask') setStep('fork');
      else if (!hasLogin) setStep('email');
      else setStep(chosen === 'business' ? 'business' : 'handle');
    });
    return () => {
      live = false;
    };
  }, [router, businessSignup]);

  const choose = (choice: ForkChoice) => {
    setPath(choice);
    if (!signedIn) setStep('email');
    else setStep(choice === 'business' ? 'business' : 'handle');
  };

  const business = signup && path === 'business';
  const steps = business ? businessSteps : tippedSteps;
  const current =
    step === 'handle' || step === 'business'
      ? 2
      : step === 'location'
        ? 3
        : codeSent
          ? 1
          : 0;
  const intro = business
    ? {
        title: 'Your business on TipMe.',
        lede: 'One QR code for each place. Tips reach your staff, and you see what customers say.',
      }
    : signup
      ? {
          title: 'Your page, in a minute.',
          lede: 'Or your business. Pick one now; you can add the other later on the same login.',
        }
      : { title: 'Your page, in a minute.', lede: todayLede };

  // A new page lands on the welcome: greeting first, setup second.
  const onClaimed = () => router.replace('/dashboard/welcome');
  const onCodeStep = (next: 'email' | 'code') => setCodeSent(next === 'code');
  const onSignedIn = (result: SignInVerified) => {
    if (business) setStep('business');
    // Invited to get a tip, with a page already: they say yes on the invite itself.
    else if (result.hasProfile)
      router.replace(afterCodeWithInvite(result) ?? '/dashboard');
    else setStep('handle');
  };

  return {
    step,
    setStep,
    hint,
    business,
    steps,
    current,
    intro,
    businessClosed,
    choose,
    onClaimed,
    onCodeStep,
    onSignedIn,
  };
}
