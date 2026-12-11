import { LANDING_HEAD_SCRIPT } from '@/lib/landing/head-script';
import { LandingDriver } from './landing-driver';

/**
 * The home page (the approved prototype, ported). The head script comes first so the theme, time
 * of day and lite mode are on <html> before first paint; the sections are filled in by later
 * tasks. <main id="main"> is the shared skip link's target.
 */
export function LandingPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_HEAD_SCRIPT }} />
      <main id="main" tabIndex={-1} className="lp">
        <LandingDriver />
        {/* Sections: hero, statement, who, play, journey, business, pricing, trust, faq, final. */}
      </main>
    </>
  );
}
