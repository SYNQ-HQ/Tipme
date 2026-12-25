import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthStage } from '@/components/account/auth-stage';
import { SignInCheckScope } from '@/components/account/sign-in-check-scope';
import { PubFrame } from '@/components/pub/pub-frame';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { getEntryPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { SIGN_IN_GATE_SCRIPT } from '@/lib/sign-in-gate';
import { PosterSignIn } from './poster-sign-in';
import { RedesignSignIn, WelcomeBack } from './redesign-sign-in';
import { SignInView } from './sign-in-view';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

// The poster sign-in (account entry board A1) while the dashboard_poster switch is on, read per
// request as /give reads it; today's page otherwise, and on a failed read. The redesign (25 Dec
// 2026), behind its own dashboard_redesign switch, comes before both.
export const instant = false;

export default async function SignInPage() {
  const [redesign, poster] = await Promise.all([
    getPublicRedesignOn(),
    getEntryPosterOn(),
  ]);
  if (redesign)
    return (
      <SignInCheckScope>
        <PubFrame tone="join" label="sign-in">
          {/* The same gate as today's: a signed-in browser waits instead of seeing the form. */}
          <script dangerouslySetInnerHTML={{ __html: SIGN_IN_GATE_SCRIPT }} />
          <div className="signin-gate">
            <div className="signin-wait" role="status">
              <WelcomeBack />
            </div>
            <Suspense>
              <ReleaseFlagsSlot fallback={<RedesignSignIn />}>
                {(flags) => (
                  <RedesignSignIn businessSignup={flags.businessSignup} />
                )}
              </ReleaseFlagsSlot>
            </Suspense>
          </div>
        </PubFrame>
      </SignInCheckScope>
    );
  if (poster)
    return (
      <SignInCheckScope>
        <PosterSignIn />
      </SignInCheckScope>
    );
  return (
    <SignInCheckScope>
      <AuthStage
        title="Welcome back."
        lede="Use the email you signed up with, and we’ll send you a code."
      >
        {/* Before the form is parsed: a signed-in browser waits instead of seeing it (sign-in-gate). */}
        <script dangerouslySetInnerHTML={{ __html: SIGN_IN_GATE_SCRIPT }} />
        <div className="signin-gate">
          <p className="signin-wait" role="status">
            Opening your dashboard…
          </p>
          {/* The form streams (it reads the address), as before: one in the prerendered page could
            be pressed before the script arrived, and its plain GET drops `?next`. */}
          <Suspense>
            <ReleaseFlagsSlot fallback={<SignInView />}>
              {(flags) => <SignInView businessSignup={flags.businessSignup} />}
            </ReleaseFlagsSlot>
          </Suspense>
        </div>
      </AuthStage>
    </SignInCheckScope>
  );
}
