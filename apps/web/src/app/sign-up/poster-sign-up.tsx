import type { ReactNode } from 'react';
import {
  EntryFrame,
  EntryPoster,
  EntrySkeleton,
  EntryStage,
} from '@/components/account/poster/entry-poster';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { PosterSignUpFlow } from './poster-sign-up-flow';

/**
 * The poster /sign-up (account entry board A3–A5) behind the dashboard_poster switch. Until the
 * flags are read, the purple poster with the card still checking, as today's page waits.
 */
export function PosterSignUp({ todayLede }: { todayLede: ReactNode }) {
  return (
    <EntryFrame label="sign-up">
      <ReleaseFlagsSlot
        fallback={
          <EntryStage
            promises
            poster={
              <EntryPoster
                chip="Create your page"
                title="Your page, in a minute."
                highlight="minute."
                titleId="sign-up-title"
                lede={todayLede}
              />
            }
          >
            <EntrySkeleton label="Checking whether you’re signed in" />
          </EntryStage>
        }
      >
        {(flags) => (
          <PosterSignUpFlow
            todayLede={todayLede}
            businessSignup={flags.businessSignup}
          />
        )}
      </ReleaseFlagsSlot>
    </EntryFrame>
  );
}
