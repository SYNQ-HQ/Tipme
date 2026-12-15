'use client';
import { useState } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { clearJoinLink, takeJoinCode } from '@/lib/business/join-link';
import {
  acceptGivingInvitation,
  announceGivingRolesChanged,
  declineGivingInvitation,
} from '@/lib/giving/setup-api';

const COPY = GIVING_COPY.setup;

/**
 * `#join=<code>` (Task 4's invitation link), shared by today's join slip and the poster's (the
 * Giving board's G22), moved out of giving-shell.tsx unchanged: the code from the address (or this
 * tab, through a sign-in), Accept or Decline with this account, and the line that says how it went.
 * `code` is null once answered (or when there is none); a failed connection keeps it to try again.
 */
export function useJoinInvitation(onJoined: (id: string) => void) {
  // Read in the browser only: the dashboard draws there, once signed in.
  const [code, setCode] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : takeJoinCode(),
  );
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  const answer = async (accept: boolean) => {
    if (!code) return;
    setBusy(true);
    const result = accept
      ? await acceptGivingInvitation(code)
      : await declineGivingInvitation(code);
    setBusy(false);
    if (!result.ok && result.code === 'NETWORK') {
      setLine({ tone: 'error', text: COPY.offline });
      return;
    }
    clearJoinLink();
    setCode(null);
    if (!result.ok) {
      setLine({ tone: 'error', text: COPY.join.invalid });
      return;
    }
    if (accept && result.data) {
      setLine({ tone: 'status', text: COPY.join.accepted });
      announceGivingRolesChanged();
      onJoined(result.data.organisationId);
    } else setLine({ tone: 'status', text: COPY.join.declined });
  };
  return { code, busy, line, answer };
}
