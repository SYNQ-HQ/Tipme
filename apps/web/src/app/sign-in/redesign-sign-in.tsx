'use client';
import Link from 'next/link';
import { useState } from 'react';
import { JoinCard } from '@/components/pub/join-card';
import { JoinEmailCode } from '@/components/pub/join-email-code';
import { useSignIn } from './use-sign-in';

/** On the way to the dashboard: after a right code, and for someone already signed in. */
export function WelcomeBack() {
  return (
    <JoinCard inside="glad">
      <p className="pub-title">Welcome back</p>
      <p className="pub-lede">Opening your dashboard.</p>
    </JoinCard>
  );
}

/**
 * Sign in, redesigned (approved on the review board, 25 Dec 2026), behind the dashboard_redesign
 * switch. Today's session check and landing (useSignIn): the same safeNext and signed-in redirect.
 */
export function RedesignSignIn({
  businessSignup = false,
}: {
  /** The business_signup switch, from /health/release, read on the server. */
  businessSignup?: boolean;
}) {
  const onSignedIn = useSignIn(businessSignup);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <div role="status">
        <WelcomeBack />
      </div>
    );
  return (
    <JoinEmailCode
      title="Sign in"
      lede="There’s no password."
      onSignedIn={(result) => {
        setDone(true);
        onSignedIn(result);
      }}
      foot={
        <>
          <p className="pub-switch">
            New to TipMe?{' '}
            <Link className="pub-link" href="/sign-up">
              Create your page
            </Link>
          </p>
          <p className="pub-switch">
            <Link className="pub-link" href="/recover">
              Can’t get into your email?
            </Link>
          </p>
        </>
      }
    />
  );
}
