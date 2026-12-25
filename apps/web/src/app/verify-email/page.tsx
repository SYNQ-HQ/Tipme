import type { Metadata } from 'next';
import { Container, Surface } from '@tipme/ui';
import { AccountPosterFrame } from '@/components/account-poster/account-poster';
import { PubFrame } from '@/components/pub/pub-frame';
import { getGivePosterOn } from '@/lib/dashboard-poster-switch-api';
import { getPublicRedesignOn } from '@/lib/dashboard-redesign-api';
import { RedesignVerifyEmail } from './redesign-verify-email';
import { VerifyEmail } from './verify-email';
import { VerifyEmailPoster } from './verify-email-poster';

export const metadata: Metadata = {
  title: 'Confirm your email',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

// The page waits for the dashboard_poster switch (kept 15 seconds per web instance, as for /give),
// so it is rendered for each visit rather than from a shell that would pick a look before it knows.
export const instant = false;

/**
 * The poster page (the account board's A9, 15 Dec 2026) while the dashboard_poster switch is on, or
 * for a person on the preview list who chose it; today's card otherwise, and on a failed read
 * (getGivePosterOn, as /give). The redesign (25 Dec 2026) comes first while its own
 * dashboard_redesign switch is on. All run useVerifyLink, so the token is handled the same way.
 */
export default async function VerifyEmailPage() {
  if (await getPublicRedesignOn())
    return (
      <PubFrame tone="join" label="verify-email">
        <RedesignVerifyEmail />
      </PubFrame>
    );
  if (await getGivePosterOn())
    return (
      <AccountPosterFrame set="link" label="verify-email">
        <VerifyEmailPoster />
      </AccountPosterFrame>
    );
  return (
    <main id="main" tabIndex={-1} className="auth-page">
      <Container>
        <Surface material="instrument" className="auth-card verify-card">
          <VerifyEmail />
        </Surface>
      </Container>
    </main>
  );
}
