import type { Metadata } from 'next';
import { Skeleton } from '@tipme/ui';
import { AuthStage } from '@/components/account/auth-stage';
import { SignInCheckScope } from '@/components/account/sign-in-check-scope';
import { PubFrame } from '@/components/pub/pub-frame';
import { ModeText } from '@/components/payment-mode-slot';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { getEntryPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { PosterSignUp } from './poster-sign-up';
import { RedesignSignUp, SignUpWait } from './redesign-sign-up';
import { SignUpFlow } from './sign-up-flow';

export const metadata: Metadata = {
  title: 'Create your page',
  robots: { index: false, follow: false },
};

// The poster sign-up (account entry board A3–A5) while the dashboard_poster switch is on, read per
// request as /give reads it; today's page otherwise, and on a failed read. The redesign (25 Dec
// 2026), behind its own dashboard_redesign switch, comes before both.
export const instant = false;

export default async function SignUpPage() {
  const [redesign, poster] = await Promise.all([
    getPublicRedesignOn(),
    getEntryPosterOn(),
  ]);
  if (redesign)
    return (
      <SignInCheckScope>
        <PubFrame tone="join" label="sign-up">
          <ReleaseFlagsSlot fallback={<SignUpWait />}>
            {(flags) => (
              <RedesignSignUp businessSignup={flags.businessSignup} />
            )}
          </ReleaseFlagsSlot>
        </PubFrame>
      </SignInCheckScope>
    );
  const todayLede = <ModeText pick="signUpLede" />;
  if (poster)
    return (
      <SignInCheckScope>
        <PosterSignUp todayLede={todayLede} />
      </SignInCheckScope>
    );
  // The stage's words follow the path the card is on (business sign-up), so the flow draws it.
  // Until the flags are read, today's stage with the card still checking.
  return (
    <SignInCheckScope>
      <ReleaseFlagsSlot
        fallback={
          <AuthStage title="Your page, in a minute." lede={todayLede}>
            <Skeleton label="Checking whether you’re signed in" />
          </AuthStage>
        }
      >
        {(flags) => (
          <SignUpFlow
            todayLede={todayLede}
            businessSignup={flags.businessSignup}
          />
        )}
      </ReleaseFlagsSlot>
    </SignInCheckScope>
  );
}
