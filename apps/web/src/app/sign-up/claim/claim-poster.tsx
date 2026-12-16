'use client';
import Link from 'next/link';
import { EmailCodeForm } from '@/components/account/email-code-form';
import {
  AccountStage,
  BusyDots,
  CardSkeleton,
  CardSlip,
} from '@/components/account-poster/account-poster';
import { claimClosedWords, claimLinkDay, useClaimLink } from './use-claim-link';

const CHIP = 'Claim your username';

/**
 * Claiming a kept username, in the poster style (the account board's A8, approved 15 Dec 2026):
 * purple while the link can be used, ink when it can't. Every read, request and word is today's
 * (useClaimLink, shared with claim-view.tsx); the code never shows on screen.
 */
export function ClaimPoster() {
  const { view, busy, error, claim, signedIn, toDashboard } = useClaimLink();

  if (view.step === 'checking')
    return (
      <AccountStage
        poster={{
          chip: CHIP,
          title: 'Claim your username',
          highlight: 'username',
          lede: 'Checking your link.',
        }}
      >
        <CardSkeleton label="Checking your link" />
      </AccountStage>
    );

  if (view.step === 'closed') {
    const words = claimClosedWords(view.state);
    return (
      <AccountStage
        poster={{
          ink: true,
          chip: CHIP,
          title: 'Claim your username',
          highlight: 'username',
          lede: 'A claim link lets one person claim one username that the TipMe team kept for them.',
        }}
      >
        <h2>{words.title}</h2>
        <p>{words.text}</p>
        <p className="ap-sw">
          <Link href="/sign-in">Sign in</Link> or{' '}
          <Link href="/sign-up">create a page</Link> with a username of your
          own.
        </p>
      </AccountStage>
    );
  }

  if (view.step === 'claimed')
    return (
      <AccountStage
        poster={{
          chip: CHIP,
          done: true,
          title: `@${view.name} is yours.`,
          highlight: `@${view.name}`,
          lede: 'Your page has its new username.',
        }}
      >
        <h2>Done</h2>
        <p>
          Your page is now at /@{view.name}.
          {view.previous
            ? ` Links and QR codes with @${view.previous} keep leading to it.`
            : ''}
        </p>
        <button type="button" className="ap-go" onClick={toDashboard}>
          Go to your dashboard
        </button>
      </AccountStage>
    );

  const until = claimLinkDay.format(new Date(view.expiresAt));
  return (
    <AccountStage
      poster={{
        chip: CHIP,
        title: `@${view.name} is waiting for you.`,
        highlight: `@${view.name}`,
        lede: 'Someone at TipMe kept this username for you. Claim it with your TipMe account, or make one now with your email.',
      }}
      promises={[
        'This link works once',
        `It works until ${until}`,
        'Your email stays private',
      ]}
    >
      {view.step === 'sign-in' ? (
        <>
          <EmailCodeForm onSignedIn={signedIn} />
          <p className="ap-sw">
            New or already on TipMe, use your email: we’ll sign you in or make
            your account.
          </p>
        </>
      ) : (
        <>
          <h2>Claim @{view.name}</h2>
          <p>
            {view.current
              ? `Your username changes from @${view.current} to @${view.name}. Links and QR codes with @${view.current} keep leading to your page. Your tips, balance and plan stay as they are.`
              : `Your page will be at /@${view.name}. You can set it up next; it isn’t public until you choose.`}
          </p>
          {error && (
            <CardSlip tone="error" title="Not claimed">
              {error}
            </CardSlip>
          )}
          <button
            type="button"
            className="ap-go"
            onClick={() => void claim()}
            disabled={busy}
            aria-busy={busy}
          >
            {busy && <BusyDots />}
            Claim @{view.name}
          </button>
        </>
      )}
    </AccountStage>
  );
}
