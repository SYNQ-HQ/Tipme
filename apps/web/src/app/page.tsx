import { LandingPage } from '@/components/landing/landing-page';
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

// The homepage: the approved landing prototype, ported (docs: .claude/skills/tipme-landing). The
// shared header and footer are hidden here only, by landing/styles/base.css; every other page
// keeps them.
export default function Home() {
  return (
    <>
      <MarketingSheet page="home" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: homeJsonLd }}
      />
      <ViewTracker name="landing_viewed" />
      <LandingPage />
    </>
  );
}
