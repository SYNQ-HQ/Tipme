import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, Skeleton } from '@tipme/ui';
import { MockOnboardingView } from './mock-onboarding-view';

export const metadata: Metadata = {
  title: 'Test account set-up page',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * A stand-in for the payment partner's account set-up page (development only: the API answers 404
 * for it everywhere but on the pretend provider, and the page then says it is unavailable).
 */
export default function MockOnboardingPage() {
  return (
    <main id="main" tabIndex={-1} className="mock-checkout-page">
      <Container>
        <Suspense fallback={<Skeleton label="Loading the account" />}>
          <MockOnboardingView />
        </Suspense>
      </Container>
    </main>
  );
}
