import { LANDING_HEAD_SCRIPT } from '@/lib/landing/head-script';
import { BusinessBand } from './business-band';
import { BusinessCtaLink } from './business-cta';
import { CreatorStrip } from './creator-strip';
import { ClaimForm } from './claim-form';
import { Faq } from './faq';
import { Footer } from './footer';
import { Hero } from './hero';
import { HeroStage } from './hero-stage';
import { HowItWorks } from './how-it-works';
import { LandingDriver } from './landing-driver';
import { LiveTips } from './live-tips';
import { MoneyJourney } from './money-journey';
import { Nav } from './nav';
import { NoteTicker } from './note-ticker';
import { PlayBento } from './play-bento';
import { Pricing } from './pricing';
import { RecipientNote } from './recipient-note';
import { Statement } from './statement';
import { WhoCarousel } from './who-carousel';
import { Wordmark } from './wordmark';

const businessCta = (label: string) => <BusinessCtaLink label={label} />;

/**
 * The home page (the approved prototype, ported). The head script comes first so the theme, time
 * of day and lite mode are on <html> before first paint. One .lp wrapper holds the nav, <main
 * id="main"> (the shared skip link's target) and the footer, so the landmarks stay right. Section
 * order follows DESIGN §8; the final CTA slots in at the marked gap in a later task.
 */
export function LandingPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_HEAD_SCRIPT }} />
      <div className="lp">
        <LandingDriver />
        <Nav />
        <main id="main" tabIndex={-1}>
          <Hero
            claimSlot={<ClaimForm />}
            noteSlot={<RecipientNote />}
            stageSlot={<HeroStage />}
          />
          <NoteTicker />
          <Statement />
          <HowItWorks />
          <PlayBento />
          <LiveTips />
          <MoneyJourney />
          <WhoCarousel />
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
