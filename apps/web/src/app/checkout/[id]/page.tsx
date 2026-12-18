import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TipReceiptFrame } from '@/components/tip-receipt-poster/tip-receipt-frame';
import {
  HostedCheckoutLoading,
  HostedCheckoutView,
} from './hosted-checkout-view';
// Only this page's rules: the home page's stylesheet budget stays untouched.
import './hosted-checkout.css';

export const metadata: Metadata = {
  title: 'Send your tip',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * TipMe's hosted page for a developer's live checkout (spec 2026-12-16-public-api-design, step 3),
 * as the public boards C1–C7 draw it (owner, 17 Dec 2026): inside the receipt's frame (the TipMe logo
 * only, the one-line footer on the bottom of the screen), in the Page Studio style of the page being
 * tipped, as the receipt is. Pay makes the quote and the tip through the tip page's own flow, then
 * opens the payment partner's page; the receipt comes after, as for any tip.
 */
export default function HostedCheckoutPage() {
  return (
    <TipReceiptFrame>
      <noscript>
        <p className="tpr-noscript">
          This tip needs JavaScript to load. Please turn it on and reload this
          page.
        </p>
      </noscript>
      <Suspense fallback={<HostedCheckoutLoading />}>
        <HostedCheckoutView />
      </Suspense>
    </TipReceiptFrame>
  );
}
