import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthStage } from '@/components/account/auth-stage';
import {
  AccountPosterFrame,
  AccountStage,
} from '@/components/account-poster/account-poster';
import { PublicPosterStyles } from '@/components/public-poster/public-poster-styles';
import { PubFrame } from '@/components/pub/pub-frame';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import {
  RedesignUnsubscribe,
  UnsubscribeQuestion,
} from './redesign-unsubscribe';
import { UnsubscribeConfirm } from './unsubscribe-confirm';
import { UNSUBSCRIBE_POSTER, UnsubscribePoster } from './unsubscribe-poster';

export const metadata: Metadata = {
  title: 'Email settings',
  robots: { index: false, follow: false },
  // The link carries a token: it must not leak to other sites.
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * The poster page (the public pages board's U1, 16 Dec 2026: the account frame, purple poster
 * beside one calm card) while the dashboard_poster switch is on, or for a person on the preview list
 * who chose it; today's page otherwise, and on a failed read (getGivePosterOn, as /give). The
 * redesign (25 Dec 2026) comes first while its own dashboard_redesign switch is on. All run
 * useUnsubscribe, so the token and the one request are the same.
 */
export default async function UnsubscribedPage() {
  if (await getPublicRedesignOn())
    return (
      <PubFrame tone="join" label="unsubscribe">
        <Suspense fallback={<UnsubscribeQuestion />}>
          <RedesignUnsubscribe />
        </Suspense>
      </PubFrame>
    );
  if (await getGivePosterOn())
    return (
      <AccountPosterFrame set="link" label="unsubscribe">
        <PublicPosterStyles />
        <Suspense
          fallback={
            <AccountStage poster={UNSUBSCRIBE_POSTER}>{null}</AccountStage>
          }
        >
          <UnsubscribePoster />
        </Suspense>
      </AccountPosterFrame>
    );
  return (
    <AuthStage
      title="Turn off this email?"
      lede="Sign-in codes, security warnings and account emails always reach you."
    >
      <Suspense>
        <UnsubscribeConfirm />
      </Suspense>
    </AuthStage>
  );
}
