'use client';
import { useState } from 'react';
import { useRecipient } from '@/components/account/recipient-context';
import { trackOwnPage } from '@/lib/analytics';

/**
 * The poster's "Share link" (moved out of poster-home.tsx for Withdraw's empty state, plan
 * 2026-12-12-dashboard-withdraw-fidelity Task 5): the phone's share sheet, else the link copied.
 * `shared` is what to say after a copy ("Link copied"), for a status line.
 */
export function useShareLink(): { share: () => Promise<void>; shared: string } {
  const { profile } = useRecipient();
  const [shared, setShared] = useState('');
  const firstName = profile.displayName.split(/\s+/)[0] ?? profile.displayName;
  const share = async () => {
    const url = `${location.origin}/@${profile.handle}`;
    trackOwnPage('recipient_shared_link', {
      handle: profile.handle,
      surface: 'dashboard',
    });
    try {
      if (navigator.share)
        await navigator.share({ title: `Tip ${firstName} on TipMe`, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared('Link copied');
      }
    } catch {
      // The supporter closed the share sheet.
    }
  };
  return { share, shared };
}
