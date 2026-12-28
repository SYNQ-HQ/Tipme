import { Suspense } from 'react';
import { PageUnavailable } from '@/components/page-unavailable';
import { PaymentModeSlot } from '@/components/payment-mode-slot';
import { NotOpen, NotOpenFoot } from '@/components/pub/not-open';
import { PubFrame } from '@/components/pub/pub-frame';
import { UnavailablePoster } from '@/components/public-poster/lost-poster';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { getTipInvitesOn } from '@/lib/tip-invites/switch-api';

/**
 * A person's page that isn't available. The poster screen (the public pages board's E1.3) while the
 * dashboard_poster switch is on, or for a person on the preview list who chose it; today's screen
 * otherwise, and on a failed read (getGivePosterOn, as /give). The profile page renders it for each
 * visit (instant = false), so the read is made at request time. The redesign (25 Dec 2026) comes first
 * while its own public_redesign switch is on.
 */
export default async function ProfileUnavailable() {
  if (await getPublicRedesignOn())
    return (
      <PubFrame
        tone="lilac"
        label="not-open"
        foot={
          <PaymentModeSlot fallback={<NotOpenFoot showDemo={false} />}>
            {(_mode, copy) => <NotOpenFoot showDemo={copy.previewPages} />}
          </PaymentModeSlot>
        }
      >
        <Suspense>
          <NotOpen invites={await getTipInvitesOn()} />
        </Suspense>
      </PubFrame>
    );
  if (await getGivePosterOn())
    return (
      <PaymentModeSlot fallback={<UnavailablePoster showDemo={false} />}>
        {(_mode, copy) => <UnavailablePoster showDemo={copy.previewPages} />}
      </PaymentModeSlot>
    );
  return (
    <PaymentModeSlot fallback={<PageUnavailable showDemo={false} />}>
      {(_mode, copy) => <PageUnavailable showDemo={copy.previewPages} />}
    </PaymentModeSlot>
  );
}
