import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { GivingGiftReceiptView } from './receipt-view';

export const metadata: Metadata = {
  title: GIVING_COPY.dashboard.receiptPage.title,
};

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

export default function GivingGiftReceiptPage() {
  return (
    <Suspense>
      <GivingGiftReceiptView />
    </Suspense>
  );
}
