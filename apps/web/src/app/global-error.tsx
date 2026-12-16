'use client';
import { lazy, Suspense, useEffect } from 'react';
import { captureDeferredException } from '@/lib/deferred-sentry';
import '@tipme/ui/tokens.css';
import '@tipme/ui/components.css';
import './globals.css';
import { Wordmark } from '@/components/brand';
import { usePosterSwitchOn } from '@/components/public-poster/use-poster-switch-on';

// Loaded only once the switch is known to be on (its sheet with it).
const BrokePoster = lazy(
  () => import('@/components/public-poster/broke-poster'),
);

/**
 * When the site's own frame fails, this replaces it entirely: the brand, one sentence, a retry.
 * There is no server data here at all, so the poster screen (the public pages board's E2.4) shows
 * only once the web server says the dashboard_poster switch is on (usePosterSwitchOn); today's
 * card until then, and whenever it is off or unreadable.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    captureDeferredException(error);
  }, [error]);
  const poster = usePosterSwitchOn();
  const today = (
    <main id="main" className="quiet-page">
      <div className="quiet-card tm-surface tm-surface--raised">
        <Wordmark className="quiet-card__wordmark" />
        <h1>Something went wrong on our side</h1>
        <div className="quiet-card__body">
          <p>
            TipMe didn’t load. Nothing you did caused it, and nothing was
            charged without your confirmation.
          </p>
        </div>
        <div className="quiet-card__actions">
          <button
            type="button"
            className="tm-button tm-button--continue"
            onClick={reset}
          >
            Try again
          </button>
        </div>
      </div>
    </main>
  );
  return (
    <html lang="en">
      <body>
        {poster ? (
          <Suspense fallback={today}>
            <BrokePoster kind="global" reset={reset} />
          </Suspense>
        ) : (
          today
        )}
      </body>
    </html>
  );
}
