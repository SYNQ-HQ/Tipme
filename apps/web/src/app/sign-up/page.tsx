import type { Metadata } from 'next';
import { Skeleton } from '@tipme/ui';
import { V2AuthStage } from '@/components/account/v2-auth-stage';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';
import { ModeText } from '@/components/payment-mode-slot';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { SignUpFlow } from './sign-up-flow';

export const metadata: Metadata = {
  title: 'Create your page',
  robots: { index: false, follow: false },
};

export default function SignUpPage() {
  const todayLede = <ModeText pick="signUpLede" />;
  // The stage's words follow the path the card is on (business sign-up), so the flow draws it.
  // Until the flags are read, today's stage with the card still checking.
  return (
    <>
      <MarketingSheet page="sign-up" />
      <ReleaseFlagsSlot
        fallback={
          <V2AuthStage
            kicker="Get started"
            title={
              <>
                Your page, <em>in a minute.</em>
              </>
            }
            lede={todayLede}
            promises={[]}
          >
            <Skeleton label="Checking whether you’re signed in" />
          </V2AuthStage>
        }
      >
        {(flags) => (
          <SignUpFlow
            todayLede={todayLede}
            businessSignup={flags.businessSignup}
          />
        )}
      </ReleaseFlagsSlot>
    </>
  );
}
