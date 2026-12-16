'use client';
import Link from 'next/link';
import { EmailCodeForm } from '@/components/account/email-code-form';
import { useSignIn } from './use-sign-in';

export function SignInView({
  businessSignup = false,
}: {
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  // The session check and the landing after a right code (use-sign-in.ts, shared with the poster).
  const onSignedIn = useSignIn(businessSignup);
  return (
    <>
      <EmailCodeForm onSignedIn={onSignedIn} />
      <p className="auth-switch">
        New to TipMe? <Link href="/sign-up">Create your page</Link>
        <br />
        <Link href="/recover">Can’t get into your email?</Link>
      </p>
    </>
  );
}
