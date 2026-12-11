import { LANDING_HEAD_SCRIPT } from '@/lib/landing/head-script';
import { BusinessBand } from './business-band';
import { BusinessCtaLink } from './business-cta';
import { CreatorStrip } from './creator-strip';
import { Faq } from './faq';
import { Footer } from './footer';
import { Hero } from './hero';
import { LandingDriver } from './landing-driver';
import { MoneyJourney } from './money-journey';
import { Nav } from './nav';
import { Pricing } from './pricing';
import { RecipientNote } from './recipient-note';
import { Statement } from './statement';
import { Wordmark } from './wordmark';

const businessCta = (label: string) => <BusinessCtaLink label={label} />;

/**
 * The home page (the approved prototype, ported). The head script comes first so the theme, time
 * of day and lite mode are on <html> before first paint. One .lp wrapper holds the nav, <main
 * id="main"> (the shared skip link's target) and the footer, so the landmarks stay right. Section
 * order follows DESIGN §8; the ticker, how it works, play, live tips, who carousel and final CTA
 * slot in at the marked gaps in later tasks.
 */
export function LandingPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_HEAD_SCRIPT }} />
      <div className="lp">
        <LandingDriver />
        <Nav />
        <main id="main" tabIndex={-1}>
          <Hero noteSlot={<RecipientNote />} />
          {/* Ticker (3) */}
          <Statement />
          {/* How it works (5), Play (6), Live tips (7) */}
          <MoneyJourney />
          {/* Who carousel (9) */}
          <CreatorStrip />
          <BusinessBand businessCta={businessCta} />
          <Pricing businessCta={businessCta} />
          <Faq />
          {/* Final CTA (14) */}
        </main>
        <Footer />
        <Wordmark />
      </div>
    </>
  );
}
