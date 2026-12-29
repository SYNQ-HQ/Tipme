'use client';
import { useContext, useState } from 'react';
import { AccountContext } from '@/components/account/account-context';
import { developerApi } from '@/lib/developers/developer-api';
import { refusal } from '@/lib/developers/developer-words';

/** A refusal the code step shows under its field (the live key gates, fix round 1, I-1). */
const CODE_CODES = new Set(['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED']);
export const isCodeRefusal = (r: { code: string; fields?: string[] }) =>
  CODE_CODES.has(r.code) ||
  (r.code === 'VALIDATION_FAILED' && Boolean(r.fields?.includes('emailCode')));

/**
 * The emailed code's state (fix round 1, I-1): asked for before a server app's secret is made or
 * rolled, as a live key's is, since one secret works live; and before a live webhook is added, moved or
 * given a new secret.
 */
export function useAppCode() {
  const email = useContext(AccountContext)?.account?.email ?? null;
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const ask = async (): Promise<string | null> => {
    const r = await developerApi.keyCode();
    if (!r.ok) return refusal(r);
    setCode('');
    setError('');
    setNote('');
    setOpen(true);
    return null;
  };
  const resend = async () => {
    setNote('');
    const r = await developerApi.keyCode();
    setNote(r.ok ? 'We sent a new code.' : refusal(r));
  };
  return {
    email,
    open,
    close: () => setOpen(false),
    code,
    setCode: (next: string) => {
      setCode(next);
      setError('');
    },
    error,
    setError,
    note,
    ask,
    resend,
    /** The code typed, or null with the field marked. */
    ready: (): string | null => {
      if (/^\d{6}$/.test(code)) return code;
      setError('Enter the 6-digit code we emailed you.');
      return null;
    },
  };
}
