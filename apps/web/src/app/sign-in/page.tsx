import type { Metadata } from 'next';
import { AuthStage } from '@/components/account/auth-stage';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { SIGN_IN_GATE_SCRIPT } from '@/lib/sign-in-gate';
import { SignInGate } from './sign-in-gate';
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
        <SignInGate />
        {/* The fallback form is in the prerendered page, so the card never grows as it streams. */}
        <ReleaseFlagsSlot fallback={<SignInView />}>
          {(flags) => <SignInView businessSignup={flags.businessSignup} />}
        </ReleaseFlagsSlot>
      </div>
    </AuthStage>
  );
}
