'use client';
import Link from 'next/link';
import { Button, Skeleton, Slip } from '@tipme/ui';
import { AuthStage } from '@/components/account/auth-stage';
import { EmailCodeForm } from '@/components/account/email-code-form';
import { claimClosedWords, claimLinkDay, useClaimLink } from './use-claim-link';

/**
 * Claiming a username someone at TipMe kept for you (handover): today's page. What it does lives in
 * useClaimLink, shared with the poster page (claim-poster.tsx).
 */
export function ClaimView() {
  const { view, busy, error, claim, signedIn, toDashboard } = useClaimLink();

  if (view.step === 'checking')
    return (
      <AuthStage title="Claim your username" lede="Checking your link.">
        <Skeleton label="Checking your link" />
      </AuthStage>
    );

  if (view.step === 'closed') {
    const words = claimClosedWords(view.state);
    return (
      <AuthStage
        title="Claim your username"
        lede="A claim link lets one person claim one username that the TipMe team kept for them."
      >
        <div className="auth-form">
          <h2>{words.title}</h2>
          <p>{words.text}</p>
          <p className="auth-switch">
            <Link href="/sign-in">Sign in</Link> or{' '}
            <Link href="/sign-up">create a page</Link> with a username of your
            own.
          </p>
        </div>
      </AuthStage>
    );
  }

  if (view.step === 'claimed')
    return (
      <AuthStage
        title={`@${view.name} is yours.`}
        lede="Your page has its new username."
      >
        <div className="auth-form">
          <h2>Done</h2>
          <p>
            Your page is now at /@{view.name}.
            {view.previous
              ? ` Links and QR codes with @${view.previous} keep leading to it.`
              : ''}
          </p>
          <Button variant="continue" onClick={toDashboard}>
            Go to your dashboard
          </Button>
        </div>
      </AuthStage>
    );

  const until = claimLinkDay.format(new Date(view.expiresAt));
  return (
    <AuthStage
      title={`@${view.name} is waiting for you.`}
      lede="Someone at TipMe kept this username for you. Claim it with your TipMe account, or make one now with your email."
      promises={[
        'This link works once',
        `It works until ${until}`,
        'Your email stays private',
      ]}
    >
      {view.step === 'sign-in' ? (
        <>
          <EmailCodeForm onSignedIn={signedIn} />
          <p className="auth-switch">
            New or already on TipMe, use your email: we’ll sign you in or make
            your account.
          </p>
        </>
      ) : (
        <div className="auth-form">
          <h2>Claim @{view.name}</h2>
          <p>
            {view.current
              ? `Your username changes from @${view.current} to @${view.name}. Links and QR codes with @${view.current} keep leading to your page. Your tips, balance and plan stay as they are.`
              : `Your page will be at /@${view.name}. You can set it up next; it isn’t public until you choose.`}
          </p>
          {error && (
            <Slip dense tone="error" title="Not claimed">
              {error}
            </Slip>
          )}
          <Button
            variant="continue"
            onClick={() => void claim()}
            disabled={busy}
            aria-busy={busy}
          >
            Claim @{view.name}
          </Button>
        </div>
      )}
    </AuthStage>
  );
}
