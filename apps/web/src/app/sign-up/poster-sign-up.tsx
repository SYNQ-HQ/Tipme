import type { ReactNode } from 'react';
import {
  AccountPosterFrame,
  AccountStage,
  CardSkeleton,
  SIGN_UP_PROMISES,
} from '@/components/account-poster/account-poster';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { PosterSignUpFlow } from './poster-sign-up-flow';

/**
 * The poster /sign-up (account entry board A3–A5) behind the dashboard_poster switch. Until the
 * flags are read, the purple poster with the card still checking, as today's page waits.
 */
export function PosterSignUp({ todayLede }: { todayLede: ReactNode }) {
  return (
    <AccountPosterFrame set="entry" label="sign-up">
      <ReleaseFlagsSlot
        fallback={
          <AccountStage
            promises={SIGN_UP_PROMISES}
            poster={{
              chip: 'Create your page',
              title: 'Your page, in a minute.',
              highlight: 'minute.',
              titleId: 'sign-up-title',
              lede: todayLede,
            }}
          >
            <CardSkeleton label="Checking whether you’re signed in" />
          </AccountStage>
        }
      >
        {(flags) => (
          <PosterSignUpFlow
            todayLede={todayLede}
            businessSignup={flags.businessSignup}
          />
        )}
      </ReleaseFlagsSlot>
    </AccountPosterFrame>
  );
}
