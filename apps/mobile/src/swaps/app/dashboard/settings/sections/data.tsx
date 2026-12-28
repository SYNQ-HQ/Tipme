import { useState, type FormEvent } from 'react';
import type { AccountEndWords } from '@/lib/account-end-words';
import { apiFetch } from '@/lib/session-client';
import { useShell } from '~/shell/session';

// The website's file, but for where closing the account leads: there, the home page; here, the first
// screen, with nothing of the person left in the app.
export * from '@web/app/dashboard/settings/sections/data';

export function useCloseAccount(words: AccountEndWords) {
  const { signOut } = useShell();
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (confirm !== words.word) return setError(words.mismatch);
    const result = await apiFetch('/v1/me/account', {
      method: 'DELETE',
      body: { confirm: 'DELETE' },
    });
    if (result.ok) return void signOut(true);
    setError(
      result.code === 'HAS_BALANCE' ||
        result.code === 'STAFF_CANNOT_DELETE' ||
        result.code === 'BUSINESS_LAST_OWNER'
        ? words.refusals[result.code]
        : words.refusals.other,
    );
  };
  return { confirm, setConfirm, error, remove };
}
