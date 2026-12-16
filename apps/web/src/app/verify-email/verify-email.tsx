'use client';
import { ActionLink, Skeleton } from '@tipme/ui';
import { useVerifyEmail } from './use-verify-email';

/** Today's card. The token's handling lives in useVerifyEmail, shared with the poster page. */
export function VerifyEmail() {
  const state = useVerifyEmail();
  if (state === 'checking') return <Skeleton label="Confirming your email" />;
  return state === 'confirmed' ? (
    <>
      <h1 className="confirm-title">Your email is verified.</h1>
      <p>
        We’ll email you when a tip is confirmed. You can also use this address
        to recover your account.
      </p>
      <ActionLink variant="continue" href="/dashboard">
        Go to your dashboard
      </ActionLink>
    </>
  ) : (
    <>
      <h1 className="confirm-title">This link doesn’t work</h1>
      <p>
        It may have expired or already been used. Ask for a new one in your
        settings.
      </p>
      <ActionLink variant="continue" href="/dashboard/settings">
        Open settings
      </ActionLink>
    </>
  );
}
