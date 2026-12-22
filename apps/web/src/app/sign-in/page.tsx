import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthStage } from '@/components/account/auth-stage';
import { SignInCheckScope } from '@/components/account/sign-in-check-scope';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { getEntryPosterOn } from '@/lib/dashboard-poster-switch-api';
import { SIGN_IN_GATE_SCRIPT } from '@/lib/sign-in-gate';
import { PosterSignIn } from './poster-sign-in';
import { SignInView } from './sign-in-view';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

// The poster sign-in (account entry board A1) while the dashboard_poster switch is on, read per
// request as /give reads it; today's page otherwise, and on a failed read.
export const instant = false;

export default async function SignInPage() {
  if (await getEntryPosterOn())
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
