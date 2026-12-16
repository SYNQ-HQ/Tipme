'use client';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { QuietHead } from './poster-parts';
import './public-poster.css';

// The public pages board's E2 (approved 16 Dec 2026), behind the dashboard_poster switch: the
// error screens on the ink scene, today's words. Calm: no giant word, no shake, no sound. Only the
// error screens import this module, and only with import() once the switch is known to be on
// (use-poster-after-load.ts), so its sheet is never linked on a page that doesn't show it.

export type BrokeKind = 'page' | 'person' | 'global';

export type BrokePosterProps = {
  /** Which screen: any page (E2.1–E2.2), a person's page (E2.3), the whole frame (E2.4). */
  kind: BrokeKind;
  /** Next's server digest, when there is one (a browser failure has none). */
  digest?: string;
  reset: () => void;
};

function TryAgain({ reset }: { reset: () => void }) {
  return (
    <button type="button" className="pbx-pill pbx-pill--pp" onClick={reset}>
      Try again
    </button>
  );
}

/**
 * Any page that failed (with the reference support can look up, when the server gave one), a
 * person's page that failed (a tip page address: the logo alone), or the site's own frame (the
 * wordmark alone, no sticker).
 */
export function BrokePoster({ kind, digest, reset }: BrokePosterProps) {
  if (kind === 'global')
    return (
      <main
        id="main"
        className="pbx pbx--ink pbx--quiet"
        data-public-poster="global-error"
      >
        <div className="pbx-w">
          <div className="pbx-mark">
            <Wordmark className="pbx-logo" />
          </div>
          <QuietHead
            sticker={false}
            chip="TipMe"
            title="Something went wrong on our side"
            say={
              <>
                TipMe didn’t load. Nothing you did caused it, and{' '}
                <em>nothing was charged</em> without your confirmation.
              </>
            }
            action={<TryAgain reset={reset} />}
          />
        </div>
      </main>
    );
  if (kind === 'person')
    return (
      <main
        id="main"
        tabIndex={-1}
        className="pbx pbx--ink pbx--quiet pbx--tip"
        data-public-poster="person-error"
      >
        <div className="pbx-w">
          <QuietHead
            chip="Couldn’t load"
            title="Let’s try that again"
            say={
              <>
                We couldn’t load this page. No appreciation has been sent, so{' '}
                <em>nothing is lost</em>.
              </>
            }
            action={<TryAgain reset={reset} />}
            foot={
              <Link className="pbx-glink" href="/">
                Back to TipMe
              </Link>
            }
          />
        </div>
      </main>
    );
  return (
    <main
      id="main"
      tabIndex={-1}
      className="pbx pbx--ink pbx--quiet"
      data-public-poster="error"
    >
      <div className="pbx-w">
        <QuietHead
          chip="Our side"
          title="This page didn’t load."
          say={
            <>
              It’s a problem on our side. Try again in a moment. If you were
              sending a tip, <em>nothing was charged</em> without your
              confirmation.
            </>
          }
          action={<TryAgain reset={reset} />}
          foot={
            <>
              {digest && <span className="pbx-ref">Reference: {digest}</span>}
              <Link className="pbx-glink" href="/">
                Go to TipMe
              </Link>
            </>
          }
        />
      </div>
    </main>
  );
}

export default BrokePoster;
