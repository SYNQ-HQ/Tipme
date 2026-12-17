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
 * The poster receipt (the Giving board's G7, 15 Dec 2026) while the dashboard_poster switch is on, or
 * for a person on the preview list who chose it; today's page otherwise, and on a failed read (as
 * /give, getGivePosterOn). Both read the gift with useGiftReceipt, so the token, the polling and every
 * word are the same.
 */
export default async function GiftReceiptPage() {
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
