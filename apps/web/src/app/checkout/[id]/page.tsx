import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, Skeleton } from '@tipme/ui';
import { HostedCheckoutView } from './hosted-checkout-view';
// Only this page's rules: the home page's stylesheet budget stays untouched.
import './hosted-checkout.css';

export const metadata: Metadata = {
  title: 'Send your tip',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * TipMe's hosted page for a developer's live checkout (spec 2026-12-16-public-api-design, step 3).
 * Pay makes the quote and the tip through the tip page's own flow, then opens the payment partner's
 * page; the receipt comes after, as for any tip.
 */
export default function HostedCheckoutPage() {
  return (
    <main id="main" tabIndex={-1} className="mock-checkout-page">
      <Container>
        <Suspense fallback={<Skeleton label="Loading your tip" />}>
          <HostedCheckoutView />
        </Suspense>
      </Container>
    </main>
  );
}
