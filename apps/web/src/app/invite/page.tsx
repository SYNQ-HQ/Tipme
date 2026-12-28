import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PubFrame } from '@/components/pub/pub-frame';
import { PubInviteStyles } from '@/components/pub/pub-invite-styles';
import { TipInviteDesk } from '@/components/pub/tip-invite-desk';
import {
  InviteLoading,
  InvitesClosed,
} from '@/components/pub/tip-invite-parts';
import { getTipInvitesOn } from '@/lib/tip-invites/switch-api';

export const metadata: Metadata = {
  title: 'Invite someone to get a tip',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Drawn for each visit: the switch decides, and what is on it is one person's.
export const instant = false;

/** Inviting someone who isn't on TipMe to get a tip; with the tip_invites switch off it says it's closed. */
export default async function InvitePage() {
  const on = await getTipInvitesOn();
  return (
    <PubFrame tone="lilac" label="invite">
      <PubInviteStyles />
      {on ? (
        <Suspense fallback={<InviteLoading label="Loading invites" />}>
          <TipInviteDesk />
        </Suspense>
      ) : (
        <InvitesClosed />
      )}
    </PubFrame>
  );
}
