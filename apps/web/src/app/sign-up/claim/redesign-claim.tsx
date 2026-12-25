'use client';
import Link from 'next/link';
import { JoinCard } from '@/components/pub/join-card';
import { JoinEmailCode } from '@/components/pub/join-email-code';
import {
  PubButton,
  pubButton,
  PubNote,
  PubSkeleton,
} from '@/components/pub/pub-parts';
import { useSiteHost } from '@/lib/site-host';
import { claimClosedWords, claimLinkDay, useClaimLink } from './use-claim-link';

/**
 * Claiming a username someone at TipMe kept (approved on the review board, 25 Dec 2026), behind the
 * dashboard_redesign switch. Every read and request is today's (useClaimLink); the code never shows.
 */
export function RedesignClaim() {
  const { view, busy, error, claim, signedIn, toDashboard } = useClaimLink();
  const host = useSiteHost();

  if (view.step === 'checking')
    return (
      <JoinCard>
        <PubSkeleton label="Checking your link" />
      </JoinCard>
    );

  if (view.step === 'closed') {
    const words = claimClosedWords(view.state);
    return (
      // Too many tries is a lockout: no face there.
      <JoinCard inside={view.state === 'limited' ? undefined : 'wonder'}>
        <h1>{words.title}</h1>
        <p className="pub-lede">{words.text}</p>
        <div className="pub-acts">
          <Link className={pubButton('go')} href="/sign-up">
            Create a page
          </Link>
          <Link className={pubButton()} href="/sign-in">
            Sign in
          </Link>
        </div>
      </JoinCard>
    );
  }

  if (view.step === 'claimed')
    return (
      <JoinCard inside="glad">
        <div role="status">
          <h1>@{view.name} is yours</h1>
          <p className="pub-lede">
            {view.previous
              ? `Links and QR codes with @${view.previous} still lead to your page.`
              : `Your page is at ${host}/@${view.name}.`}
          </p>
        </div>
        <div className="pub-acts">
          <PubButton kind="go" onClick={toDashboard}>
            Go to my dashboard
          </PubButton>
        </div>
      </JoinCard>
    );

  if (view.step === 'sign-in')
    return (
      <JoinEmailCode
        title={`@${view.name} is waiting for you`}
        lede={`Someone at TipMe kept this username for you. The link works once, until ${claimLinkDay.format(new Date(view.expiresAt))}.`}
        onSignedIn={signedIn}
      />
    );

  return (
    <JoinCard peek={error ? null : busy ? 'busy' : 'glad'}>
      <h1>Claim @{view.name}</h1>
      <p className="pub-lede">
        {view.current
          ? `Your username changes from @${view.current} to @${view.name}. Old links and QR codes keep working.`
          : `Your page will be at ${host}/@${view.name}. Only you can see it until you put it online.`}
      </p>
      {error && (
        <PubNote tone="bad" title="Not claimed">
          {error}
        </PubNote>
      )}
      <div className="pub-acts">
        <PubButton kind="go" busy={busy} onClick={() => void claim()}>
          {busy ? 'Claiming' : `Claim @${view.name}`}
        </PubButton>
      </div>
    </JoinCard>
  );
}
