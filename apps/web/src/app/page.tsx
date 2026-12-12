import type { Viewport } from 'next';
import { LandingPage } from '@/components/landing/landing-page';
import { ViewTracker } from '@/components/view-tracker';
import { HOME_DESCRIPTION, SITE_DESCRIPTION } from '@/lib/payment-mode-copy';
import { marketingMetadata, siteOrigin } from '@/lib/metadata';
import { homeStructuredData, serializeJsonLd } from '@/lib/structured-data';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';

const TITLE = 'TipMe — A little tip goes a long way';
// The share card says it in fewer words than the search description (the prototype's og tag).
const SHARE_DESCRIPTION =
  'One link and one QR code. Get tipped in naira, dollars, euros or pounds, with no app and no account.';

const base = marketingMetadata(TITLE, HOME_DESCRIPTION, '/');
export const metadata = {
  ...base,
  // Owner, 11 Dec: the home page wears the prototype's purple heart. A page-level icons key
  // replaces the layout's, so the touch icon is named again; other pages keep the PNG set.
  icons: {
    icon: [{ url: '/icons/heart.svg', type: 'image/svg+xml' }],
    apple: {
      url: '/icons/apple-touch-icon.png',
      sizes: '180x180',
      type: 'image/png',
    },
  },
  openGraph: { ...base.openGraph, description: SHARE_DESCRIPTION },
  twitter: {
    ...base.twitter,
    card: 'summary_large_image',
    description: SHARE_DESCRIPTION,
  },
} satisfies typeof base;

export const viewport: Viewport = { themeColor: '#7A32F9' };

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
// shared header and footer are not rendered here (the root layout's @header and @footer slots
// are empty on "/"); every other page keeps them.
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
