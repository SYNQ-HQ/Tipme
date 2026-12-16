import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, Skeleton } from '@tipme/ui';
import { TestCheckoutView } from './test-checkout-view';

export const metadata: Metadata = {
  title: 'Test payment page',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * The pretend pay page for public API test checkouts (spec 2026-12-16-public-api-design, step 2).
 * No real money and no payment partner: the choice only changes the test checkout.
 */
export default function TestCheckoutPage() {
  return (
    <main id="main" tabIndex={-1} className="mock-checkout-page">
      <Container>
        <Suspense fallback={<Skeleton label="Loading the test payment" />}>
          <TestCheckoutView />
        </Suspense>
      </Container>
    </main>
  );
}
