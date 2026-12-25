import type { Metadata } from 'next';
import { SignInCheckScope } from '@/components/account/sign-in-check-scope';
import { AccountPosterFrame } from '@/components/account-poster/account-poster';
import { PubFrame } from '@/components/pub/pub-frame';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { ClaimPoster } from './claim-poster';
import { ClaimView } from './claim-view';
import { RedesignClaim } from './redesign-claim';

// A username claim link (handover, 18 Nov 2026): `/sign-up/claim#claim=<code>`. The code is in the
// fragment, so this page is the same for everyone and the server never sees it.
export const metadata: Metadata = {
  title: 'Claim your username',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * The poster page (the account board's A8, 15 Dec 2026) while the dashboard_poster switch is on, or
 * for a person on the preview list who chose it; today's page otherwise, and on a failed read
 * (getGivePosterOn, as /give). The redesign (25 Dec 2026) comes first while its own dashboard_redesign
 * switch is on. All run useClaimLink, so the code and every request are the same.
 */
export default async function ClaimPage() {
  if (await getPublicRedesignOn())
    return (
      <SignInCheckScope>
        <PubFrame tone="join" label="claim">
          <RedesignClaim />
        </PubFrame>
      </SignInCheckScope>
    );
  if (await getGivePosterOn())
    return (
      <AccountPosterFrame set="link" label="claim">
        <SignInCheckScope>
          <ClaimPoster />
        </SignInCheckScope>
      </AccountPosterFrame>
    );
  return (
    <SignInCheckScope>
      <ClaimView />
    </SignInCheckScope>
  );
}
