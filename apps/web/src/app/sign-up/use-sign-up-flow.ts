'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { takeJoinCode } from '@/lib/business/join-link';
import { handleFromSearch } from '@/lib/handle-hint';
import { apiFetch } from '@/lib/session-client';
import { businessAskedWhileClosed, signUpPath } from '@/lib/sign-up-path';
import {
  forgetSignUpPlace,
  keepSignUpPlace,
  signUpPlace,
} from '@/lib/sign-up-place';
import { afterCodeWithInvite } from '@/lib/tip-invites/words';
import type { ForkChoice } from './fork';

const tippedSteps = ['Your email', 'The code', 'Your username'] as const;
const businessSteps = [
  'Your email',
  'The code',
  'Your business',
  'First location',
] as const;

/** On the browser's history entry for the steps after the choice, so Back returns to the choice. */
const CHOSEN = 'tipmeSignUpChosen';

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
 *
 * A reload (a phone does it while they read the code in another app) comes back to the same step, and
 * the browser's Back returns to the choice instead of leaving TipMe (28 Dec 2026).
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

  /** The email step, or the code's when this tab was waiting for one. */
  const openEmail = () => {
    setCodeSent(signUpPlace()?.codeSent === true);
    setStep('email');
  };

  useEffect(() => {
    let live = true;
    void apiFetch('/v1/me/profile').then((profile) => {
      if (!live) return;
      if (profile.ok) forgetSignUpPlace();
      if (!businessSignup) {
        // Today's flow, exactly, with a note when the link asked for a business (audit #16).
        setBusinessClosed(businessAskedWhileClosed(window.location.search));
        if (profile.ok) router.replace('/dashboard');
        else if (profile.status === 404) setStep('handle');
        else openEmail();
        return;
      }
      setSignup(true);
      // An invitation link kept through sign-in counts as one in the address bar.
      const asked = signUpPath(
        window.location.search,
        window.location.hash || (takeJoinCode() ? '#join=' : ''),
      );
      // The link says, or what they chose before this page reloaded.
      const before = asked === 'ask' ? (signUpPlace()?.path ?? null) : null;
      const chosen: ForkChoice =
        asked === 'business' ? 'business' : (before ?? 'tipped');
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
      if (asked === 'ask' && !before) setStep('fork');
      else if (!hasLogin) openEmail();
      else setStep(chosen === 'business' ? 'business' : 'handle');
    });
    return () => {
      live = false;
    };
  }, [router, businessSignup]);

  const open = (choice: ForkChoice) => {
    setPath(choice);
    if (!signedIn) openEmail();
    else setStep(choice === 'business' ? 'business' : 'handle');
  };
  const choose = (choice: ForkChoice) => {
    keepSignUpPlace({ path: choice });
    window.history.pushState({ ...window.history.state, [CHOSEN]: true }, '');
    open(choice);
  };
  // Back from the steps after the choice shows the choice; Forward goes on with the last one.
  const travel = useRef<(state: unknown) => void>(() => {});
  useEffect(() => {
    travel.current = (state) => {
      if (!signup || step === 'checking') return;
      if ((state as Record<string, unknown> | null)?.[CHOSEN] === true)
        open(path);
      else if (signUpPath(window.location.search, '') === 'ask') {
        keepSignUpPlace({ path: null });
        setStep('fork');
      }
    };
  });
  useEffect(() => {
    const onPop = (event: PopStateEvent) => travel.current(event.state);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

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
  const onClaimed = () => {
    forgetSignUpPlace();
    router.replace('/dashboard/welcome');
  };
  const onCodeStep = (next: 'email' | 'code') => setCodeSent(next === 'code');
  const onSignedIn = (result: SignInVerified) => {
    setSignedIn(true);
    if (business) setStep('business');
    else if (result.hasProfile) {
      forgetSignUpPlace();
      // Invited to get a tip, with a page already: they say yes on the invite itself.
      router.replace(afterCodeWithInvite(result) ?? '/dashboard');
    } else setStep('handle');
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
