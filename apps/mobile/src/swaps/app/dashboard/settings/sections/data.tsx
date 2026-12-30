import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  accountEndProblem,
  type AccountEndWords,
} from '@/lib/account-end-words';
import { apiFetch } from '@/lib/session-client';
import { useShell } from '~/shell/session';
import type { InputHandle } from '~/ui/field';

// The website's file, but for where closing the account leads: there, the home page; here, the first
// screen, with nothing of the person left in the app.
export * from '@web/app/dashboard/settings/sections/data';

export function useCloseAccount(words: AccountEndWords) {
  const { signOut } = useShell();
  const [confirm, setConfirm] = useState('');
  const [step, setStep] = useState<'word' | 'code'>('word');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const codeInput = useRef<InputHandle>(null);
  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  const end = async (emailCode?: string) => {
    const result = await apiFetch('/v1/me/account', {
      method: 'DELETE',
      body: { confirm: 'DELETE', ...(emailCode ? { emailCode } : {}) },
    });
    if (result.ok) await signOut(true);
    else setError(accountEndProblem(words, result));
  };
  const sendCode = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNote('');
    const result = await apiFetch('/v1/me/account/close-code', {
      method: 'POST',
    });
    if (result.ok) {
      if (step === 'code') setNote('We’ve sent a new code.');
      setCode('');
      setStep('code');
    } else if (result.code === 'EMAIL_VERIFICATION_REQUIRED') await end();
    else setError(accountEndProblem(words, result));
    setBusy(false);
  };
  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === 'word') {
      if (confirm !== words.word) return setError(words.mismatch);
      return sendCode();
    }
    if (code.length !== 6)
      return setError('Enter the 6-digit code from your email.');
    setBusy(true);
    setError('');
    await end(code);
    setBusy(false);
  };
  return {
    confirm,
    setConfirm,
    step,
    code,
    setCode,
    codeInput,
    error,
    note,
    busy,
    remove,
    sendCode,
  };
}
