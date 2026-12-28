import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import { Container, Skeleton } from '@tipme/ui';
import { PilotNotice } from '@/components/pilot-notice';
import { PaymentModeScope } from '@/components/payment-mode-slot';
import { TipReceiptFrame } from '@/components/tip-receipt-poster/tip-receipt-frame';
import {
  TipReceiptPoster,
  TipReceiptPosterLoading,
} from '@/components/tip-receipt-poster/tip-receipt-poster';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getTipInvitesOn } from '@/lib/tip-invites/switch-api';
import { StatusView } from './status-view';

export const metadata: Metadata = {
  title: 'Your tip',
  robots: { index: false, follow: false },
  // The receipt token lives in the URL fragment; never leak the page URL onward.
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (read beside the request, kept 15 seconds per web
// instance by getGivePosterOn), so it is rendered for each visit, as /gift is, rather than from a
// prerendered shell that would have to pick a look before it knows the switch.
export const instant = false;

/**
 * The redesign (approved 25 Dec 2026) while the public_redesign switch is on (getPublicRedesignOn).
 * Else the poster receipt (the public board's R1, owner 16 Dec 2026) while the dashboard_poster switch is
 * on, or for a person on the preview list who chose it; today's page otherwise, and on a failed read
 * (getGivePosterOn). All three read the tip with useTipReceipt, so the token, the checks and every word
 * are the same.
 */
export default async function TipStatusPage() {
  if (await getPublicRedesignOn()) {
    const [
      { PubFrame },
      { PubReceiptStyles },
      { TipReceipt, TipReceiptLoading },
      invites,
    ] = await Promise.all([
      import('@/components/pub/pub-frame'),
      import('@/components/pub/pub-receipt-styles'),
      import('@/components/pub/tip-receipt'),
      getTipInvitesOn(),
    ]);
    return (
      <PubFrame
        tone="lilac"
        label="receipt"
        foot={
          <Link className="pub-foot__own" href="/sign-up">
            Get your own page
          </Link>
        }
      >
        <PubReceiptStyles />
        <noscript>
          <p>
            Your tip’s status needs JavaScript to load. Please turn it on and
            reload this page.
          </p>
        </noscript>
        <Suspense fallback={<TipReceiptLoading />}>
          <PaymentModeScope>
            <TipReceipt pilotNotice={<PilotNotice />} invites={invites} />
          </PaymentModeScope>
        </Suspense>
      </PubFrame>
    );
  }
  if (await getGivePosterOn())
    return (
      <TipReceiptFrame>
        <noscript>
          <p className="tpr-noscript">
            Your tip’s status needs JavaScript to load. Please turn it on and
            reload this page.
          </p>
        </noscript>
        <Suspense fallback={<TipReceiptPosterLoading />}>
          <PaymentModeScope>
            <TipReceiptPoster pilotNotice={<PilotNotice />} />
          </PaymentModeScope>
        </Suspense>
      </TipReceiptFrame>
    );
  return (
    <main id="main" tabIndex={-1} className="tip-status-page">
      <Container>
        <noscript>
          <p className="tip-status-noscript">
            Your tip’s status needs JavaScript to load. Please turn it on and
            reload this page.
          </p>
        </noscript>
        <Suspense fallback={<Skeleton label="Loading your tip" />}>
          <PaymentModeScope>
            <StatusView pilotNotice={<PilotNotice />} />
          </PaymentModeScope>
        </Suspense>
      </Container>
    </main>
  );
}
