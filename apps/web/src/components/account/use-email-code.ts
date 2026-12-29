'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { FormEvent } from 'react';
import type { SignInVerified } from '@tipme/contracts';
import { NO_REFERRAL_FIELD } from '@/components/account/referral-field';
import { useSignInCheck } from '@/components/account/sign-in-check';
import { keepOwnDashboardTickets } from '@/lib/dashboard-tickets';
import { apiFetch, deviceLabel } from '@/lib/session-client';
import { onReconnect, sendWithOneRetry } from '@/lib/connection';
import { CONNECTION_COPY } from '@/lib/connection-copy';
import { signInCodeWords, signInVerifyWords } from '@/lib/email-code-words';
import type { CheckCause } from '@/lib/sign-in-check/turnstile';
import { getDeviceSignals, getReferralConfig } from '@/lib/referral-client';
import { referralVerifyFields } from '@/lib/referral-flow';
import { keepSignUpPlace, signUpPlace } from '@/lib/sign-up-place';
import { useTypedEarly } from '@/lib/use-typed-early';

/** a•••@example.com: enough to recognise the address, not to read it over a shoulder. */
export const maskEmail = (email: string) => {
  const [name = '', domain = ''] = email.trim().split('@');
  return `${name.slice(0, 1)}•••@${domain}`;
};

export interface EmailCodeOptions {
  onSignedIn: (result: SignInVerified) => void;
  /** Sign-up only: shows the optional referral code (filled and locked when a link brought them). */
  referralField?: boolean;
  /** Lets a surrounding progress indicator follow the number → code steps. */
  onStepChange?: (step: 'email' | 'code') => void;
}

const noSubscription = () => () => {};

/**
 * Whether this page has hydrated: false in the server's HTML and while hydrating, true once React
 * runs on the client. Until then "Send code" is disabled: a press before hydration submitted the
 * form natively (GET /sign-in?), which dropped `next`, so the person lost where they were going (CI
 * on #531; a tap on a slow phone does the same).
 */
export const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

/**
 * The email-code sign-in's state and steps, shared by today's form (email-code-form.tsx) and the
 * poster one (account entry board A1/A2, behind the dashboard_poster switch). Moved out of
 * EmailCodeForm unchanged: the same checks, requests, retries, referral extras and words.
 */
export function useEmailCode({
  onSignedIn,
  onStepChange,
  referralField = false,
}: EmailCodeOptions) {
  const id = useId();
  const hydrated = useHydrated();
  // Sign-up only: what this tab kept, so a reload doesn't start it again.
  const [kept] = useState(() =>
    referralField && typeof window !== 'undefined' ? signUpPlace() : null,
  );
  const [email, setEmail] = useState(kept?.email ?? '');
  useTypedEarly(`${id}-email`, setEmail);
  // Where the code went: the next screen, a new code and the check all use it, whatever the field says.
  const [sentTo, setSentTo] = useState(kept?.codeSent ? kept.email : '');
  const [code, setCode] = useState('');
  const [step, setStepState] = useState<'email' | 'code'>(
    kept?.codeSent ? 'code' : 'email',
  );
  const setStep = (next: 'email' | 'code') => {
    setStepState(next);
    onStepChange?.(next);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [referral, setReferral] = useState(
    kept?.referral
      ? { code: kept.referral, locked: false, loaded: true }
      : NO_REFERRAL_FIELD,
  );
  const codeField = useRef<HTMLInputElement>(null);
  const codeForm = useRef<HTMLFormElement>(null);
  // The bot check on sign-in codes; null while it is off, and sending is as it always was.
  const check = useSignInCheck();
  const checking = useRef(false);
  // Each send, and "Use a different email", takes the next number: an older send's answer is dropped.
  const attempt = useRef(0);
  // The first check may have used the code before its answer was lost (states plan, Task 16): the
  // API then calls it invalid, before counting it as a wrong code, so a new code is the way on.
  const [codeUsed, setCodeUsed] = useState(false);
  // A check tapped offline goes when the connection is back; a new code or email cancels it.
  const armed = useRef<(() => void) | null>(null);
  const disarm = () => {
    armed.current?.();
    armed.current = null;
  };
  useEffect(() => disarm, []);
  // Read the referral switches as the form opens, so sign-in does not wait for them in series.
  useEffect(() => {
    void getReferralConfig();
  }, []);

  // Once the code step is drawn: the frame after a send can come before React has drawn the field, and
  // focus then stayed on the page body (after a visible bot check, whose own frame had held it).
  useEffect(() => {
    if (step === 'code') codeField.current?.focus();
  }, [step]);

  /** The check's card took focus and has gone: back to the field on screen. */
  const backToField = () =>
    requestAnimationFrame(() =>
      (codeField.current ?? document.getElementById(`${id}-email`))?.focus(),
    );

  const sendCode = async (event?: FormEvent) => {
    event?.preventDefault();
    const address = step === 'code' ? sentTo : email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) {
      setError('Enter your email address, for example ada@example.com.');
      return;
    }
    // "Send a new code" stays pressable: a second press must not restart a check in progress.
    if (checking.current) return;
    disarm();
    const mine = ++attempt.current;
    setBusy(true);
    setError('');
    setCodeUsed(false);
    let checkToken: string | null = null;
    let why: CheckCause | undefined;
    if (check) {
      checking.current = true;
      const outcome = await check.getToken();
      if (mine !== attempt.current) return;
      checking.current = false;
      if (outcome === 'cancelled') {
        setBusy(false);
        backToField();
        return;
      }
      // None could be had: the API is asked anyway, since it lets codes go while Cloudflare is down.
      if ('token' in outcome) checkToken = outcome.token;
      else why = outcome.why;
    }
    // Never retried quietly: a second code replaces the first.
    const result = await apiFetch('/v1/auth/code', {
      method: 'POST',
      body: {
        email: address,
        ...(checkToken ? { checkToken } : {}),
      },
    });
    if (mine !== attempt.current) return;
    setBusy(false);
    if (!result.ok) {
      // Locked, or three codes this hour: nothing was sent, and the words say for how long.
      setError(signInCodeWords(result, why));
      if (check) backToField();
      return;
    }
    setSentTo(address);
    if (referralField)
      keepSignUpPlace({
        email: address,
        sentAt: Date.now(),
        referral: referral.locked ? '' : referral.code,
      });
    setStep('code');
    // "Send a new code": the field is already there. The first time, the effect above does it.
    requestAnimationFrame(() => codeField.current?.focus());
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6 digits from the email.');
      return;
    }
    disarm();
    if (!navigator.onLine) {
      setError('We couldn’t check the code. Please try again.');
      armed.current = onReconnect(window, () => {
        armed.current = null;
        codeForm.current?.requestSubmit();
      });
      return;
    }
    setBusy(true);
    setError('');
    // Referral extras (spec §5): the typed code only, and device signals only while device
    // matching is on. Nothing is added while referrals are off.
    const extras = await referralVerifyFields({
      config: await getReferralConfig(),
      field: referralField ? referral : null,
      collect: getDeviceSignals,
    });
    const body = {
      email: sentTo,
      code,
      deviceLabel: deviceLabel(),
      ...extras,
    };
    const { result, firstWasNetwork } = await sendWithOneRetry(
      'sign-in-verify',
      () =>
        apiFetch<SignInVerified>('/v1/auth/verify', { method: 'POST', body }),
    );
    // Before any page is drawn for them: whoever used this browser last may have left theirs.
    if (result.ok) await keepOwnDashboardTickets();
    setBusy(false);
    if (result.ok) {
      if (referralField)
        keepSignUpPlace({ email: '', sentAt: null, referral: '' });
      onSignedIn(result.data);
      return;
    }
    const used = firstWasNetwork && result.code === 'CODE_INVALID';
    setCodeUsed(used);
    setError(
      used
        ? CONNECTION_COPY.signInCodeUsed
        : (signInVerifyWords(result) ??
            (result.code === 'NETWORK'
              ? CONNECTION_COPY.signInDropped
              : CONNECTION_COPY.ourSide)),
    );
  };

  /** The code field's change: a typed code cancels a check waiting for the connection. */
  const changeCode = (next: string) => {
    disarm();
    setCode(next);
  };

  /** "Use a different email": back to the email step, the code and its error cleared, a new code dropped. */
  const differentEmail = () => {
    disarm();
    attempt.current += 1;
    checking.current = false;
    check?.cancel();
    setBusy(false);
    if (referralField) keepSignUpPlace({ sentAt: null });
    setStep('email');
    setCode('');
    setError('');
    setCodeUsed(false);
  };

  return {
    id,
    email,
    setEmail,
    code,
    changeCode,
    step,
    busy,
    hydrated,
    error,
    referral,
    setReferral,
    referralField,
    codeField,
    codeForm,
    codeUsed,
    sendCode,
    verify,
    differentEmail,
    masked: maskEmail(sentTo),
  };
}
