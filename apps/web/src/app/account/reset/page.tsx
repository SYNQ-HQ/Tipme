import type { Metadata } from 'next';
import { SignInCheckScope } from '@/components/account/sign-in-check-scope';
import { AccountPosterFrame } from '@/components/account-poster/account-poster';
import { PubFrame } from '@/components/pub/pub-frame';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { RedesignReset } from './redesign-reset';
import { ResetFlow } from './reset-flow';
import { ResetPoster } from './reset-poster';
import './reset.css';

// The person's reset link (spec 2026-11-27 §5.4): `/account/reset#r=<token>`. The token is in the
// fragment, so this page is the same for everyone and the server never sees it.
export const metadata: Metadata = {
  title: 'Reset your page',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * The poster page (the account board's A11, 15 Dec 2026) while the dashboard_poster switch is on, or
 * for a person on the preview list who chose it; today's page otherwise, and on a failed read
 * (getGivePosterOn, as /give). The redesign (25 Dec 2026) comes first while its own
 * dashboard_redesign switch is on. All run useResetFlow, so the token and the confirm are the same.
 */
export default async function AccountResetPage() {
  if (await getPublicRedesignOn())
    return (
      <SignInCheckScope>
        <PubFrame tone="join" label="reset">
          <RedesignReset />
        </PubFrame>
      </SignInCheckScope>
    );
  if (await getGivePosterOn())
    return (
      <AccountPosterFrame set="link" label="reset">
        <SignInCheckScope>
          <ResetPoster />
        </SignInCheckScope>
      </AccountPosterFrame>
    );
  return (
    <SignInCheckScope>
      <ResetFlow />
    </SignInCheckScope>
  );
}
