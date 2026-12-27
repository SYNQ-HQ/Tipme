import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Container, Skeleton } from '@tipme/ui';
import { PosterFrame } from '@/components/giving/poster/give-poster-frame';
import {
  GiftReceiptPoster,
  GiftReceiptPosterLoading,
} from '@/components/giving/poster/gift-receipt-poster';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import '@/components/giving/giving.css';
import { GiftStatusView } from './gift-status-view';

// TipMe Giving, Task 12 (spec §6.1 "Receipts"): a giver's receipt at `/gift/<giftId>`, opened with the
// gift's status token (in the link's `#t=` fragment, then this tab's session), as `/tip/<id>` is.
export const metadata: Metadata = {
  title: GIVING_COPY.receipt.pageTitle,
  robots: { index: false, follow: false },
  // The receipt token lives in the URL fragment; never leak the page URL onward.
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (read beside the request, kept 15 seconds per web
// instance by getGivePosterOn), so it is rendered for each visit, as /give is, rather than from a
// prerendered shell that would have to pick a look before it knows the switch.
export const instant = false;

/**
 * The redesign (approved 27 Dec 2026) while the public_redesign switch is on (getPublicRedesignOn).
 * Else the poster receipt (the Giving board's G7, 15 Dec 2026) while the dashboard_poster switch is on, or
 * for a person on the preview list who chose it; today's page otherwise, and on a failed read (as
 * /give, getGivePosterOn). All three read the gift with useGiftReceipt, so the token and the polling
 * are the same.
 */
export default async function GiftReceiptPage() {
  if (await getPublicRedesignOn()) {
    const [
      { PubFrame },
      { PubReceiptStyles },
      { PubQuiet },
      { GiftReceipt, GiftReceiptLoading },
    ] = await Promise.all([
      import('@/components/pub/pub-frame'),
      import('@/components/pub/pub-receipt-styles'),
      import('@/components/pub/pub-quiet'),
      import('@/components/pub/gift-receipt'),
    ]);
    return (
      <PubFrame tone="lilac" label="gift">
        <PubReceiptStyles />
        <noscript>
          {/* Nothing will finish loading, so its placeholder steps aside. */}
          <style>{'.pub-main > .pub-two{display:none}'}</style>
          <PubQuiet title="Turn on JavaScript to see your receipt">
            Your receipt needs it to load. Turn it on, then reload this page.
          </PubQuiet>
        </noscript>
        <Suspense fallback={<GiftReceiptLoading />}>
          <GiftReceipt />
        </Suspense>
      </PubFrame>
    );
  }
  if (await getGivePosterOn())
    return (
      <PosterFrame label="receipt">
        <noscript>
          <p className="gvr-noscript">{GIVING_COPY.receipt.noScript}</p>
        </noscript>
        <Suspense fallback={<GiftReceiptPosterLoading />}>
          <GiftReceiptPoster />
        </Suspense>
      </PosterFrame>
    );
  return (
    <main id="main" tabIndex={-1} className="gift-receipt">
      <Container>
        <noscript>
          <p className="gift-receipt__noscript">
            {GIVING_COPY.receipt.noScript}
          </p>
        </noscript>
        <Suspense
          fallback={<Skeleton label={GIVING_COPY.receipt.loadingLabel} />}
        >
          <GiftStatusView />
        </Suspense>
      </Container>
    </main>
  );
}
