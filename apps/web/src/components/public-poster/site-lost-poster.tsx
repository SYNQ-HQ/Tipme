'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { missingHandle } from '@/lib/missing-handle';
import { QuietHead } from './poster-parts';
import './public-poster.css';

// The public pages board's E1.1–E1.2 (approved 16 Dec 2026), behind the dashboard_poster switch:
// today's words (SiteNotFound) in the poster composition on the base scene. Only the root
// not-found imports this module, and only with import() once the switch is known to be on
// (usePosterSwitchOn), so its sheet is never linked on a page that doesn't show it.

/** An address no page has (E1.1), or a missing /@handle/… address (E1.2): the site header stays. */
export function SiteLostPoster() {
  const handle = missingHandle(usePathname());
  return (
    <>
      <main
        id="main"
        tabIndex={-1}
        className="pbx pbx--base pbx--quiet"
        data-public-poster="not-found"
      >
        <div className="pbx-w">
          <QuietHead
            chip="404"
            title={
              handle ? `We can’t find @${handle}.` : 'We can’t find that page.'
            }
            word="Lost."
            say={
              handle ? (
                <>
                  Check the link, or ask them for their <em>TipMe link</em>.
                </>
              ) : (
                <>
                  Check the link, or ask the person for their{' '}
                  <em>TipMe link or QR code</em>.
                </>
              )
            }
            action={
              <Link className="pbx-pill pbx-pill--pp" href="/">
                Go to TipMe
              </Link>
            }
            foot={
              <Link className="pbx-glink" href="/sign-up">
                Get your own page
              </Link>
            }
          />
        </div>
      </main>
    </>
  );
}

export default SiteLostPoster;
