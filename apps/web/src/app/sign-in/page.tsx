import type { Metadata } from 'next';
import { Suspense } from 'react';
import { V2AuthStage } from '@/components/account/v2-auth-stage';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { SignInView } from './sign-in-view';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

// True of the code sign-in: no password is asked, and the code lives 10 minutes (the code step's words).
const PROMISES = [
  'No password to remember',
  'The code works for 10 minutes',
] as const;

export default function SignInPage() {
  return (
    <>
      <MarketingSheet page="sign-in" />
      <V2AuthStage
        kicker="Sign in"
        title={
          <>
            Welcome <em>back.</em>
          </>
        }
        lede="Use the email you signed up with, and we’ll send you a code."
        promises={PROMISES}
      >
        <Suspense>
          <ReleaseFlagsSlot fallback={<SignInView />}>
            {(flags) => <SignInView businessSignup={flags.businessSignup} />}
          </ReleaseFlagsSlot>
        </Suspense>
      </V2AuthStage>
    </>
  );
}
