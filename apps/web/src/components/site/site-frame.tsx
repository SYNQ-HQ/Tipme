import type { ReactNode } from 'react';
import { Footer } from '@/components/landing/footer';
import { LandingDriver } from '@/components/landing/landing-driver';
import { MemberSync } from '@/components/landing/member-sync';
import { Wordmark } from '@/components/landing/wordmark';
import { MarketingSheet } from '@/components/marketing/marketing-sheet';
import { LANDING_HEAD_SCRIPT } from '@/lib/landing/head-script';
import { SiteNav } from './site-nav';

/**
 * The website's other pages in the home page's look (owner, 27 Dec 2026), behind the
 * public_redesign switch: Home's nav, theme, colour scenes, reveals, footer and wordmark band
 * around a page of its own. `.lp` brings Home's rules; `.st` is what these pages add
 * (site.css), so nothing here can change Home. The shared header and footer hide as they do there.
 */
export function SiteFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: LANDING_HEAD_SCRIPT }} />
      <MarketingSheet page="site" />
      <div className="lp st">
        <LandingDriver />
        <MemberSync />
        <SiteNav />
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <Footer />
        <Wordmark />
      </div>
    </>
  );
}
