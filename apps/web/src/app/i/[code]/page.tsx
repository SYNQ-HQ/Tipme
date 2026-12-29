import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PubFrame } from '@/components/pub/pub-frame';
import { PubInviteStyles } from '@/components/pub/pub-invite-styles';
import {
  InviteLoading,
  InvitesClosed,
} from '@/components/pub/tip-invite-parts';
import { TipInviteOpen } from '@/components/pub/tip-invite-open';
import { previewMetadata } from '@/lib/metadata';
import { getTipInvitesOn } from '@/lib/tip-invites/switch-api';

const preview = previewMetadata(
  'You’re invited to TipMe',
  'Someone would like to tip you. Open the invite to see who.',
  '/',
);
/**
 * The same for every code, real or not: the names and the amount are never in a preview, and the server
 * never asks about the code. The code is in the address, so it is never passed on.
 */
export const metadata: Metadata = {
  title: preview.title,
  description: preview.description,
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
  // No address in the card: another page's would be previewed instead.
  openGraph: { ...preview.openGraph, url: undefined },
  twitter: preview.twitter,
};

export const instant = false;

async function Body({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <TipInviteOpen key={code} code={code} />;
}

/** What someone invited to get a tip opens; with the tip_invites switch off it says invites are closed. */
export default async function OpenInvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const on = await getTipInvitesOn();
  return (
    <PubFrame tone="lilac" label="invite">
      <PubInviteStyles />
      {on ? (
        <Suspense fallback={<InviteLoading label="Loading your invite" />}>
          <Body params={params} />
        </Suspense>
      ) : (
        <InvitesClosed />
      )}
    </PubFrame>
  );
}
