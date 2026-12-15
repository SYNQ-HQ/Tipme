import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthStage } from '@/components/account/auth-stage';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { SIGN_IN_GATE_SCRIPT } from '@/lib/sign-in-gate';
import { SignInView } from './sign-in-view';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: false },
};

export default function SignInPage() {
  return (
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
  );
}
