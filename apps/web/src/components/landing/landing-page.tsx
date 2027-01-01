import { getPlanFees } from '@/lib/plan-fees-api';
import { CREATORS, creatorsReady } from '@/lib/landing/creators';
import { LANDING_HEAD_SCRIPT } from '@/lib/landing/head-script';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';
import { AppsSoon } from './apps-soon';
import { BusinessBand } from './business-band';
import { BusinessCtaLink } from './business-cta';
import { CreatorStrip } from './creator-strip';
import { ClaimForm } from './claim-form';
import { Faq } from './faq';
import { FinalCta } from './final-cta';
import { Footer } from './footer';
import { Hero } from './hero';
import { HeroStage } from './hero-stage';
import { HowItWorks } from './how-it-works';
import { LandingDriver } from './landing-driver';
import { LiveTips } from './live-tips';
import { MemberSync } from './member-sync';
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
 * order follows DESIGN §8, ending with the final CTA. The creator strip waits for real people.
 */
export function LandingPage() {
  // The live plan rates (a cached server read that falls back to the starting rates), not awaited
  // here: the fee lines, the calculator and the FAQ each wait for it behind their own boundary
  // (WithFees), so the rest of the page never does. Nothing is fetched in the browser.
  const fees = getPlanFees();
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_HEAD_SCRIPT }} />
      <div className="lp">
        {/* Keep first: its effect sets window.tmContext before the readers' effects run
            (lib/landing/use-tm-context.ts has no subscription). */}
        <LandingDriver />
        <MemberSync />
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
          <PlayBento fees={fees} />
          <LiveTips />
          <MoneyJourney />
          <WhoCarousel />
          {creatorsReady(CREATORS) && (
            <>
              <MarketingSheet page="people" />
              <CreatorStrip />
            </>
          )}
          <BusinessBand businessCta={businessCta} />
          <Pricing businessCta={businessCta} fees={fees} />
          <Faq fees={fees} />
          <AppsSoon />
          <FinalCta />
        </main>
        <Footer />
        <Wordmark />
      </div>
    </>
  );
}
