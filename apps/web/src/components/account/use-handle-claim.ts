'use client';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { HandleStatus } from '@tipme/contracts';
import { markClaimed } from '@/lib/claim-moment';
import { apiFetch } from '@/lib/session-client';
import { useSiteHost } from '@/lib/site-host';

const describe: Record<HandleStatus, string> = {
  available: '',
  taken: 'That username is taken. Try another.',
  reserved: 'That username isn’t available. Try another.',
  invalid: 'Use 3–30 letters, numbers or underscores.',
};

/**
 * Choosing a handle, with its live availability check, and claiming it: shared by today's form
 * (handle-claim.tsx) and the poster one (account entry board A5, behind the dashboard_poster
 * switch). Moved out of HandleClaim unchanged: the same 300 ms check, words and claim request.
 */
export function useHandleClaim({
  onClaimed,
  initial = '',
}: {
  onClaimed: () => void;
  initial?: string;
}) {
  const id = useId();
  const host = useSiteHost();
  const [raw, setRaw] = useState(initial);
  const [check, setCheck] = useState<{
    for: string;
    status: HandleStatus;
    handle: string | null;
  } | null>(null);
  // The name whose check never answered: the redesigned sign up says so rather than look for ever.
  const [missed, setMissed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (raw.trim().length < 3) return;
    const value = raw.trim();
    const timer = setTimeout(() => {
      void apiFetch<{ handle: string | null; status: HandleStatus }>(
        `/v1/handles/${encodeURIComponent(value)}/availability`,
      ).then((result) => {
        if (result.ok) setCheck({ for: value, ...result.data });
        setMissed(result.ok ? '' : value);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [raw]);

  const current = check && check.for === raw.trim() ? check : null;
  const tooShort = raw.trim().length > 0 && raw.trim().length < 3;
  const available = current?.status === 'available' ? current.handle : null;
  const message = tooShort
    ? describe.invalid
    : current && current.status !== 'available'
      ? describe[current.status]
      : '';

  /** The field's change: a leading "@" is dropped, as people often type it. */
  const type = (value: string) => setRaw(value.replace(/^@/, ''));

  const claim = async (event: FormEvent) => {
    event.preventDefault();
    if (!available) return;
    setBusy(true);
    setError('');
    const result = await apiFetch('/v1/me/page', {
      method: 'POST',
      body: { handle: available },
    });
    setBusy(false);
    if (result.ok) {
      // The server confirmed the claim: leave the one-time marker the welcome celebrates.
      markClaimed(available);
      onClaimed();
      return;
    }
    setError(
      result.code === 'HANDLE_TAKEN'
        ? 'Someone just took that username. Try another.'
        : result.code === 'ALREADY_HAS_PAGE'
          ? 'You already have a page.'
          : 'We couldn’t claim it. Please try again.',
    );
  };

  const unchecked = !current && missed !== '' && missed === raw.trim();
  return {
    id,
    host,
    raw,
    type,
    available,
    message,
    error,
    unchecked,
    busy,
    claim,
  };
}
