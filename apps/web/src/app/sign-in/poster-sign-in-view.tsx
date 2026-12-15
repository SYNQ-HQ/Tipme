'use client';
import Link from 'next/link';
import { PosterEmailCodeForm } from '@/components/account/poster/poster-email-code-form';
import { useSignIn } from './use-sign-in';

/**
 * The poster sign-in card (account entry board A1, A2): today's session check and landing
 * (useSignIn, so the same safeNext and the signed-in redirect of #506), the poster form, and the
 * same two links as today inside the card.
 */
export function PosterSignInView({
  businessSignup = false,
}: {
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  const onSignedIn = useSignIn(businessSignup);
  return (
    <>
      <PosterEmailCodeForm onSignedIn={onSignedIn} />
      <p className="acx-sw">
        New to TipMe? <Link href="/sign-up">Create your page</Link>
        <br />
        <Link href="/recover">Can’t get into your email?</Link>
      </p>
    </>
  );
}
