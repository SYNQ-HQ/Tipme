import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Checkout, CheckoutLoading } from '@/components/pub/checkout';
import { PubCheckoutStyles } from '@/components/pub/pub-checkout-styles';
import { PubFrame } from '@/components/pub/pub-frame';
import { TipReceiptFrame } from '@/components/tip-receipt-poster/tip-receipt-frame';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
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

// The page waits for the dashboard_redesign switch (kept 15 seconds per web instance), so it is
// rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * TipMe's hosted page for a developer's live checkout (spec 2026-12-16-public-api-design, step 3),
 * as the public boards C1–C7 draw it (owner, 17 Dec 2026): inside the receipt's frame (the TipMe logo
 * only, the one-line footer on the bottom of the screen), in the Page Studio style of the page being
 * tipped, as the receipt is. Pay makes the quote and the tip through the tip page's own flow, then
 * opens the payment partner's page; the receipt comes after, as for any tip.
 * The redesign (25 Dec 2026) while its dashboard_redesign switch is on; this page otherwise, and on a
 * failed read. Both run useHostedCheckout.
 */
export default async function HostedCheckoutPage() {
  if (await getPublicRedesignOn())
    return (
      <PubFrame tone="lilac" label="checkout">
        <PubCheckoutStyles />
        <noscript>
          <p>
            This tip needs JavaScript to load. Please turn it on and reload this
            page.
          </p>
        </noscript>
        <Suspense fallback={<CheckoutLoading />}>
          <Checkout />
        </Suspense>
      </PubFrame>
    );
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
