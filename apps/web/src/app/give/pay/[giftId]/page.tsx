import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GiftPayScreens } from '@/components/pub/gift-pay-screens';
import { PayFrame } from '@/components/pub/pay-frame';
import { PayScreensLoading } from '@/components/pub/pay-parts';

export const metadata: Metadata = {
  title: 'Pay your gift',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Rendered for each visit, as /pay/<tip> is.
export const instant = false;

/**
 * Paying a gift on TipMe's own page (owner, 28 Dec 2026; spec 2026-12-22-own-checkout-design), for
 * gifts TipMe collects while own_checkout_gifts is on. It has one look, the redesign's, whatever the
 * public_redesign switch says: no other was drawn. `pay` is a reserved word, so no organisation has
 * this address. proxy.ts gives it its own policy, so it is always entered and left with a full load.
 */
export default function GiftPayPage() {
  return (
    <PayFrame label="gift-pay">
      <noscript>
        <p>Paying needs JavaScript. Please turn it on and reload this page.</p>
      </noscript>
      <Suspense fallback={<PayScreensLoading />}>
        <GiftPayScreens />
      </Suspense>
    </PayFrame>
  );
}
