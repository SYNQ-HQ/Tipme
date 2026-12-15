import { Suspense } from 'react';
import {
  EntryFrame,
  EntryPoster,
  EntryStage,
} from '@/components/account/poster/entry-poster';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { SIGN_IN_GATE_SCRIPT } from '@/lib/sign-in-gate';
import { PosterSignInView } from './poster-sign-in-view';

/**
 * The poster /sign-in (account entry board A1, approved 15 Dec 2026) behind the dashboard_poster
 * switch: "Welcome back." on the purple poster beside the form card. The card's inside is today's
 * page's, unchanged in what it does: the head script that hides the form from a signed-in browser
 * before first paint (#506, which supersedes the board's question 5), the waiting line, and the form
 * streamed in its Suspense boundary so a press before the script arrives can't drop `?next`.
 */
export function PosterSignIn() {
  return (
    <EntryFrame label="sign-in">
      <EntryStage
        poster={
          <EntryPoster
            chip="Sign in"
            title="Welcome back."
            highlight="back."
            titleId="sign-in-title"
            lede="Use the email you signed up with, and we’ll send you a code."
          />
        }
      >
        {/* Before the form is parsed: a signed-in browser waits instead of seeing it (sign-in-gate). */}
        <script dangerouslySetInnerHTML={{ __html: SIGN_IN_GATE_SCRIPT }} />
        <div className="signin-gate">
          <p className="signin-wait" role="status">
            Opening your dashboard…
          </p>
          <Suspense>
            <ReleaseFlagsSlot fallback={<PosterSignInView />}>
              {(flags) => (
                <PosterSignInView businessSignup={flags.businessSignup} />
              )}
            </ReleaseFlagsSlot>
          </Suspense>
        </div>
      </EntryStage>
    </EntryFrame>
  );
}
