import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, Skeleton } from '@tipme/ui';
import { BrowserLock } from '@/components/browser-lock/browser-lock';
import { PilotNotice } from '@/components/pilot-notice';
import { PaymentModeScope } from '@/components/payment-mode-slot';
import { ReleaseFlagsScope } from '@/components/release-flags-slot';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { FrameDrawnAs } from '@/components/dashboard/drawn-as';
import {
  getDashboardRedesign,
  holdsTrialTicket,
} from '@/lib/dashboard-redesign-api';
import { DashboardShell } from './dashboard-shell';
import './dashboard.css';
// The trial's question card on Home (25 Dec 2026), in each dashboard's own look.
import '@/components/dashboard/trial-question.css';
// The poster Home's rules (all under .dp), linked here rather than by PosterHome: imported by the
// page, /dashboard linked it with its route and the nav's Home link prefetch preloaded it, unused,
// on every other dashboard page (preload-warnings e2e, route-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster.css';
// The poster frame's rules (all under .dps), linked here for the same reason.
import '@/components/dashboard-poster/dashboard-poster-shell.css';
// The poster Home's lower half (coin pit, numbers, tips, moments, business band, footer), the
// same way: all under .dp (the footer under .dps), linked here only.
import '@/components/dashboard-poster/dashboard-poster-lower.css';
// The landing's wordmark band, which the poster footer reuses (its rules sit under .lp or .dps).
import '@/components/landing/styles/wordmark.css';
// The dashboard hints (owner, 15 Dec 2026): the pill, the floating hints and their nudges, all
// under .dphx, which only poster screens draw. The admin's layout links it too.
import '@/components/dashboard-poster/dashboard-poster-hints.css';
// The poster Withdraw's two sheets (top half; states and lower half), the same way: all under
// .dpw, linked here only (dashboard-poster-withdraw-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-withdraw.css';
import '@/components/dashboard-poster/dashboard-poster-withdraw-lower.css';
// The poster Tips' two sheets (head, bar and feed; the tip sheet), the same way: all under .dpt,
// linked here only (dashboard-poster-tips-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-tips.css';
import '@/components/dashboard-poster/dashboard-poster-tips-sheet.css';
// The poster My QR's sheet (head, tilted card, controls, full screen, print sheet), the same way:
// all under .dpq, linked here only (dashboard-poster-qr-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-qr.css';
// The poster Earnings' sheet (head, chart, tape, stamps, period card), the same way: all under
// .dpe, linked here only (dashboard-poster-earnings-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-earnings.css';
// The poster Campaigns' sheet (head, tape, table and the New campaign sheet), the same way: all
// under .dpc, linked here only (dashboard-poster-campaigns-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-campaigns.css';
// The poster notifications sheet: .dpnt, linked here only (dashboard-poster-notifs-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-notifs.css';
// The poster What's new, Get help and 404: .dpn, .dph, .dpl, linked here only.
import '@/components/dashboard-poster/dashboard-poster-news.css';
import '@/components/dashboard-poster/dashboard-poster-help.css';
import '@/components/dashboard-poster/dashboard-poster-lost.css';
// The poster Pro (head, tape, stamps and the checkout sheet), the same way: all under .dppro,
// linked here only (dashboard-poster-pro-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-pro.css';
// The poster Settings, the same way: all under .dpst, linked here only
// (dashboard-poster-settings-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-settings.css';
// The poster Reports (weekly report and monthly recap, and their card sheet), the same way: all
// under .dpr, linked here only (dashboard-poster-reports-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-reports.css';
// The poster Page Studio, the same way: all under .dpsd, linked here only
// (dashboard-poster-studio-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-studio.css';
// The poster Business (Create your business and the business home), the same way: all under .dpb,
// linked here only (dashboard-poster-business-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-business.css';
// Business Pro: Business → Plan and the notices when Free is full, under .dpbz, linked here only
// (dashboard-poster-business-pro-css.test.mjs).
import '@/components/dashboard-poster/dashboard-poster-business-pro.css';
// The poster Giving (the Giving board, 15 Dec 2026), the same way: all under .dpg, linked here only
// (dashboard-poster-giving-css.test.mjs), one file per screen. The Giving home and Transactions come
// first: their .dpg-* and .dpgt-* pieces are the base the other screens reuse. Every other screen's
// file holds only rules under its own class (.dpgd, .dpgk, ...), so their order does not matter: a
// new screen adds its file and one line, alphabetically, to the list below the first two.
import '@/components/dashboard-poster/giving/poster-giving-home.css';
import '@/components/dashboard-poster/giving/poster-giving-transactions.css';
// Alphabetical.
import '@/components/dashboard-poster/giving/poster-giving-admins.css';
import '@/components/dashboard-poster/giving/poster-giving-audit.css';
import '@/components/dashboard-poster/giving/poster-giving-branches.css';
import '@/components/dashboard-poster/giving/poster-giving-categories.css';
import '@/components/dashboard-poster/giving/poster-giving-code-list.css';
import '@/components/dashboard-poster/giving/poster-giving-codes.css';
import '@/components/dashboard-poster/giving/poster-giving-gift.css';
import '@/components/dashboard-poster/giving/poster-giving-list.css';
import '@/components/dashboard-poster/giving/poster-giving-look.css';
import '@/components/dashboard-poster/giving/poster-giving-profile.css';
import '@/components/dashboard-poster/giving/poster-giving-receipt.css';
import '@/components/dashboard-poster/giving/poster-giving-register.css';
import '@/components/dashboard-poster/giving/poster-giving-reports.css';
import '@/components/dashboard-poster/giving/poster-giving-settings.css';
import '@/components/dashboard-poster/giving/poster-giving-settlement.css';
import '@/components/dashboard-poster/giving/poster-giving-setup.css';
import '@/components/dashboard-poster/giving/poster-giving-states.css';
// The developer dashboard (public API step 6b, boards D1–D5): all under .dpd, linked here only.
import '@/components/dashboard-poster/developers/developers.css';
// The poster welcome (the account entry board A6–A7), the same way: all under .acx. The signed-out
// poster pages load the same sheet through next/dynamic (components/account-poster/account-poster-styles.tsx).
import '@/components/account-poster/account-poster.css';
// The redesigned dashboard (owner, 24 Dec 2026), behind dashboard_redesign: all under .dr, the new
// frame's own <main>, linked here only (dashboard-redesign-css.test.mjs).
import '@/components/dashboard-redesign/dashboard-redesign.css';
// The heart's faces: their own sheet, which the website's lost page links too.
import '@/components/heart/heart.css';
import '@/components/dashboard-redesign/dashboard-redesign-tips.css';
import '@/components/dashboard-redesign/dashboard-redesign-withdraw.css';
import '@/components/dashboard-redesign/dashboard-redesign-home.css';
import '@/components/dashboard-redesign/dashboard-redesign-moment.css';
import '@/components/dashboard-redesign/dashboard-redesign-earnings.css';
import '@/components/dashboard-redesign/dashboard-redesign-lookback.css';
import '@/components/dashboard-redesign/dashboard-redesign-campaigns.css';
import '@/components/dashboard-redesign/dashboard-redesign-qr.css';
import '@/components/dashboard-redesign/dashboard-redesign-campaign.css';
import '@/components/dashboard-redesign/dashboard-redesign-print.css';
import '@/components/dashboard-redesign/dashboard-redesign-pro.css';
import '@/components/dashboard-redesign/dashboard-redesign-settings.css';
import '@/components/dashboard-redesign/dashboard-redesign-studio.css';
import '@/components/dashboard-redesign/dashboard-redesign-menu.css';
import '@/components/dashboard-redesign/dashboard-redesign-extras.css';
import '@/components/dashboard-redesign/dashboard-redesign-work.css';
import '@/components/dashboard-redesign/dashboard-redesign-business.css';
import '@/components/dashboard-redesign/dashboard-redesign-giving.css';
import '@/components/dashboard-redesign/dashboard-redesign-giving-lists.css';
import '@/components/dashboard-redesign/dashboard-redesign-codes.css';
import '@/components/dashboard-redesign/dashboard-redesign-developers.css';

export const metadata: Metadata = {
  title: { default: 'Dashboard', template: '%s · Dashboard | TipMe' },
  robots: { index: false, follow: false },
};

/** The shell reads the URL (for the sign-in redirect), so it renders inside a Suspense boundary. */
export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main id="main" tabIndex={-1} className="dashboard-page">
          <Container>
            <div className="dashboard-loading">
              <Skeleton label="Loading your dashboard" />
            </div>
          </Container>
        </main>
      }
    >
      <BrowserLock>
        <DashboardFrame>{children}</DashboardFrame>
      </BrowserLock>
    </Suspense>
  );
}

/**
 * The shell, with the dashboard_poster and dashboard_redesign switches (and whether this person is
 * trying either dashboard) read on the server for this
 * request (a failed read keeps the last answer; with none, today's shell). Inside the Suspense boundary, so the read never holds the fallback back.
 */
async function DashboardFrame({ children }: { children: React.ReactNode }) {
  const [poster, redesignBy, trialTicket] = await Promise.all([
    getDashboardPosterOn(),
    getDashboardRedesign(),
    holdsTrialTicket(),
  ]);
  return (
    <PaymentModeScope>
      {/* Business sign-up: the flags for the shell (account-only mode, the switcher). */}
      <ReleaseFlagsScope>
        <DashboardShell
          pilotNotice={<PilotNotice />}
          poster={poster}
          redesignBy={redesignBy}
          trialTicket={trialTicket}
        >
          <FrameDrawnAs redesign={redesignBy !== null}>{children}</FrameDrawnAs>
        </DashboardShell>
      </ReleaseFlagsScope>
    </PaymentModeScope>
  );
}
