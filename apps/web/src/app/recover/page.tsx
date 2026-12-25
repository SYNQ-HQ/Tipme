import type { Metadata } from 'next';
import { AuthStage } from '@/components/account/auth-stage';
import {
  AccountPosterFrame,
  AccountStage,
} from '@/components/account-poster/account-poster';
import { PubFrame } from '@/components/pub/pub-frame';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { RecoverFlow } from './recover-flow';
import { RecoverPoster } from './recover-poster';
import { RedesignRecover } from './redesign-recover';

export const metadata: Metadata = {
  title: 'Can’t get into your email?',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

const TITLE = 'Can’t get into your email?';
const LEDE =
  'It happens. If you added a recovery email, we can move your account to a new address.';

/**
 * The poster page (the account board's A10, 15 Dec 2026: ink, calm) while the dashboard_poster switch
 * is on, or for a person on the preview list who chose it; today's page otherwise, and on a failed
 * read (getGivePosterOn, as /give). The redesign (25 Dec 2026) comes first while its own
 * dashboard_redesign switch is on. All run useRecoverFlow, so every request is the same.
 */
export default async function RecoverPage() {
  if (await getPublicRedesignOn())
    return (
      <PubFrame tone="join" label="recover">
        <RedesignRecover />
      </PubFrame>
    );
  if (await getGivePosterOn())
    return (
      <AccountPosterFrame set="link" label="recover">
        <AccountStage
          poster={{ ink: true, title: TITLE, highlight: 'email?', lede: LEDE }}
        >
          <RecoverPoster />
        </AccountStage>
      </AccountPosterFrame>
    );
  return (
    <AuthStage title={TITLE} lede={LEDE}>
      <RecoverFlow />
    </AuthStage>
  );
}
