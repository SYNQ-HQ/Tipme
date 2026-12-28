import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TipReceiptFrame } from '@/components/tip-receipt-poster/tip-receipt-frame';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { PayLoading } from './pay-pieces';
import { PayView } from './pay-view';
// The tip card and the quiet screens are the hosted checkout's; pay.css adds only this page's.
import '../../checkout/[id]/hosted-checkout.css';
import './pay.css';

export const metadata: Metadata = {
  title: 'Pay your tip',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// Rendered for each visit: the look waits for the public_redesign switch, kept 15 seconds per web
// instance (getPublicRedesignOn).
export const instant = false;

/**
 * TipMe's own payment page (spec 2026-12-22-own-checkout-design; boards PY1–PY4, owner 22 Dec 2026):
 * a supporter pays here instead of on the payment partner's page, in the Page Studio style of the page
 * being tipped, or the redesign (approved 25 Dec 2026) while the public_redesign switch is on; a
 * switch that can't be read means today's. proxy.ts gives it its own policy, so it is always entered and left with a full load.
 */
export default async function PayPage() {
  if (await getPublicRedesignOn()) {
    const [{ PayFrame }, { PayScreens }, { PayScreensLoading }] =
      await Promise.all([
        import('@/components/pub/pay-frame'),
        import('@/components/pub/pay-screens'),
        import('@/components/pub/pay-parts'),
      ]);
    return (
      <PayFrame>
        <noscript>
          <p>
            Paying needs JavaScript. Please turn it on and reload this page.
          </p>
        </noscript>
        <Suspense fallback={<PayScreensLoading />}>
          <PayScreens />
        </Suspense>
      </PayFrame>
    );
  }
  return (
    <TipReceiptFrame fullLoad>
      <noscript>
        <p className="tpr-noscript">
          Paying needs JavaScript. Please turn it on and reload this page.
        </p>
      </noscript>
      <Suspense fallback={<PayLoading />}>
        <PayView />
      </Suspense>
    </TipReceiptFrame>
  );
}
