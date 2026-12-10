import Link from 'next/link';
import { Container } from '@tipme/ui';
import { HeaderClaimGate } from '@/components/header-claim-gate';
import { HomeClaim } from '@/components/home-claim';
import {
  Arrow,
  BuiltFor,
  BusinessSection,
  CtaBand,
  FeaturePanels,
  HeroVisual,
  HowItWorks,
  Pricing,
  Tick,
} from '@/components/home/sections';
import { PaymentModeSlot } from '@/components/payment-mode-slot';
import { ReleaseFlagsSlot } from '@/components/release-flags-slot';
import { ViewTracker } from '@/components/view-tracker';
import { HOME_DESCRIPTION, SITE_DESCRIPTION } from '@/lib/payment-mode-copy';
import { marketingMetadata, siteOrigin } from '@/lib/metadata';
import { homeStructuredData, serializeJsonLd } from '@/lib/structured-data';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';

export const metadata = marketingMetadata(
  'TipMe — A little tip goes a long way',
  HOME_DESCRIPTION,
  '/',
);

// Server-rendered once. The CSP already allows inline scripts, and a ld+json block never runs,
// so it needs no nonce. Update it when the giving product launches.
const homeJsonLd = serializeJsonLd(
  homeStructuredData({
    origin: siteOrigin.origin,
    logoPath: '/icons/192.png',
    siteDescription: SITE_DESCRIPTION,
    homeDescription: HOME_DESCRIPTION,
  }),
);

// The homepage, rebuilt to the design in docs/design/redesign/boards/HomepageV2.dc.html (9 Dec
// 2026). The headline, the claim field, the steps and the prices are plain server HTML: the headline
// is the largest paint, so it never waits for client JavaScript. The header and footer are the
// site's own and are not touched here.
export default function Home() {
  return (
    <main id="main" tabIndex={-1} className="home-page v2-page marketing-page">
      <MarketingSheet page="home" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: homeJsonLd }}
      />
      <ViewTracker name="landing_viewed" />
      <HeaderClaimGate />
      <Container className="v2-container">
        <section className="home-hero" aria-labelledby="hero-title">
          <div className="home-hero__copy">
            <p
              className="home-pill v2-up"
              style={{ '--d': '0s' } as React.CSSProperties}
            >
              <span className="home-pill__new">New</span>
              Receive tips in USD, EUR, GBP, NGN &amp; stablecoins
            </p>
            <h1
              id="hero-title"
              className="home-title v2-up"
              style={{ '--d': '.08s' } as React.CSSProperties}
            >
              Let people celebrate you for the things you <em>do.</em>
            </h1>
            <p
              className="home-lede v2-up"
              style={{ '--d': '.16s' } as React.CSSProperties}
            >
              One link and QR code that lets anyone, anywhere, tip you in a few
              taps. They don’t need an account. You keep every note.
            </p>
            <div
              className="v2-up"
              style={{ '--d': '.24s' } as React.CSSProperties}
            >
              <HomeClaim />
            </div>
            <ul
              className="home-checks v2-up"
              style={{ '--d': '.32s' } as React.CSSProperties}
            >
              {/* PLACEHOLDER (owner to approve): "Ready in a minute". */}
              {[
                'Free to start',
                'Ready in a minute',
                'Withdraw to your bank',
              ].map((line) => (
                <li key={line}>
                  <Tick />
                  {line}
                </li>
              ))}
            </ul>
            {/* Whether tipping is open follows the payment mode, not a fixed promise: a test or
                closed copy says so here, as it did before the redesign. */}
            <PaymentModeSlot>
              {(_mode, copy) =>
                copy.homeRecipientNotice && (
                  <p className="home-mode">{copy.homeRecipientNotice}</p>
                )
              }
            </PaymentModeSlot>
            {/* Business sign-up (owner, 14 Nov 2026): one quiet line to the business path. */}
            <ReleaseFlagsSlot>
              {(flags) =>
                flags.businessSignup && (
                  <p className="home-business-line">
                    Signing up a business?{' '}
                    <Link href="/sign-up?for=business">
                      Get a QR for every location <Arrow />
                    </Link>
                  </p>
                )
              }
            </ReleaseFlagsSlot>
          </div>
          <div className="home-hero__visual">
            <HeroVisual />
          </div>
        </section>
      </Container>

      <BuiltFor />
      <HowItWorks />
      <FeaturePanels />
      <BusinessSection />
      <Pricing />
      <CtaBand />
    </main>
  );
}
