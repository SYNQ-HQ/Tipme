import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Container, Skeleton } from '@tipme/ui';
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

export default function GiftReceiptPage() {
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
