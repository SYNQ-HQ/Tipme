'use client';
import Link from 'next/link';
import { QuietHead } from './poster-parts';
import { PublicPosterStyles } from './public-poster-styles';

// The public pages board's E1 (approved 16 Dec 2026), behind the dashboard_poster switch: today's
// words (SiteNotFound, PageUnavailable) in the poster composition on the base scene, light or dark
// as the device is: chip, headline, giant "Lost.", one sentence with its highlight, a purple pill.

/**
 * A person's page that isn't available (E1.3): one screen for unknown, not live, deleted and
 * suspended pages, so it never names the handle and never says which. A tip page address, so the
 * header is the logo alone. `showDemo`: the fictional demo page exists on test copies only.
 */
export function UnavailablePoster({ showDemo }: { showDemo: boolean }) {
  return (
    <>
      <PublicPosterStyles />
      <main
        id="main"
        tabIndex={-1}
        className="pbx pbx--base pbx--quiet pbx--tip"
        data-public-poster="unavailable"
      >
        <div className="pbx-w">
          <QuietHead
            chip="Not available"
            title="This page isn’t available right now"
            word="Lost."
            say={
              <>
                The link may be mistyped, or the person may have{' '}
                <em>paused their page</em>. Please check the link or try again
                later.
              </>
            }
            action={
              <Link className="pbx-pill pbx-pill--pp" href="/">
                Go to TipMe
              </Link>
            }
            foot={
              <>
                <Link className="pbx-glink" href="/sign-up">
                  Get your own page
                </Link>
                {showDemo && (
                  <Link className="pbx-glink" href="/@ada">
                    See a demo page
                  </Link>
                )}
              </>
            }
          />
        </div>
      </main>
    </>
  );
}
