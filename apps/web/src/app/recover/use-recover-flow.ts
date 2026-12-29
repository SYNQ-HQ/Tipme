'use client';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useHydrated } from '@/components/account/use-email-code';
import { signedOutRecoveryWords } from '@/lib/email-code-words';
import { apiFetch } from '@/lib/session-client';
import { useTypedEarly } from '@/lib/use-typed-early';

export type RecoverStep = 'email' | 'code' | 'confirm' | 'scheduled';

/**
 * Lost the sign-in email: a code to the recovery email, then a code to the new address, then a
 * 24-hour wait in which the old address is told. Someone staff are helping joins at "confirm". The
 * page's whole logic, shared by today's form and the poster page (the account board's A10, 15 Dec
 * 2026), so both send the same requests and say the same words.
 */
export function useRecoverFlow() {
  const id = useId();
  // Until the page's scripts run, a press would only reload it and lose the email.
  const hydrated = useHydrated();
  const [step, setStep] = useState<RecoverStep>('email');
  const [email, setEmail] = useState('');
  useTypedEarly(`${id}-email`, setEmail);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCode, setNewCode] = useState('');
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(false);
  // Sent here by staff: this form hasn't collected the addresses yet.
  const [fromStaff, setFromStaff] = useState(false);
  const [effectiveAt, setEffectiveAt] = useState('');

  // Codes run out after 10 minutes, and 5 wrong tries pause an address for 15. Only a late code is
  // told apart here (signedOutRecoveryWords): a lock reads as a wrong code.
  /** One request at a time: a double tap would use up codes or the code just sent. */
  const once = (work: () => Promise<void>) => async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setCodeError('');
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const start = once(async () => {
    const result = await apiFetch('/v1/auth/email-recovery/start', {
      method: 'POST',
      body: { email: email.trim() },
    });
    if (result.ok) setStep('code');
    else setError('We couldn’t send that. Please try again in a while.');
  });
  const propose = once(async () => {
    const result = await apiFetch('/v1/auth/email-recovery/propose', {
      method: 'POST',
      body: {
        email: email.trim(),
        code: recoveryCode,
        newEmail: newEmail.trim(),
      },
    });
    if (result.ok) setStep('confirm');
    else if (result.code === 'EMAIL_INVALID')
      setError('Check this address and try again.');
    else if (result.code === 'TOO_MANY_CODES')
      setError(
        'That address can’t get a code right now. Try another, or wait an hour.',
      );
    else setCodeError(signedOutRecoveryWords(result.code));
  });
  const confirm = once(async () => {
    const result = await apiFetch<{ effectiveAt: string }>(
      '/v1/auth/email-recovery/confirm',
      {
        method: 'POST',
        body: { email: email.trim(), newEmail: newEmail.trim(), code: newCode },
      },
    );
    if (result.ok) {
      setEffectiveAt(result.data.effectiveAt);
      setStep('scheduled');
    } else if (result.code === 'EMAIL_TAKEN')
      setError(
        'That address is already on another TipMe account. Start again with a different one.',
      );
    else setError(signedOutRecoveryWords(result.code));
  });

  /** "Already spoke to us?": someone staff are helping starts at the new-email code. */
  const fromSupport = () => {
    setFromStaff(true);
    setStep('confirm');
  };

  return {
    id,
    hydrated,
    step,
    email,
    setEmail,
    recoveryCode,
    setRecoveryCode,
    newEmail,
    setNewEmail,
    newCode,
    setNewCode,
    error,
    codeError,
    busy,
    fromStaff,
    effectiveAt,
    start,
    propose,
    confirm,
    fromSupport,
  };
}

/** When the move happens, in Lagos time, as today's page writes it. */
export const recoverMovesOn = (effectiveAt: string) =>
  new Date(effectiveAt).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' });
