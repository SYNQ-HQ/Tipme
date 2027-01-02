import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Container, Skeleton } from '@tipme/ui';
import { BrowserLock } from '@/components/browser-lock/browser-lock';
import { PaymentModeScope } from '@/components/payment-mode-slot';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getOpsRedesignOn } from '@/lib/ops-redesign-api';
import { OpsShell } from './ops-shell';
import './ops.css';
// The poster frame and its pieces (plan 2026-12-14-ops-poster-shell), behind the dashboard_poster
// switch. Every rule sits under .dps or .dp, which only the switched-on frame draws, so with the
// switch off nothing here applies. Linked by the layout, as the dashboard's layout links them.
import '@/components/dashboard-poster/dashboard-poster.css';
import '@/components/dashboard-poster/dashboard-poster-shell.css';
import '@/components/dashboard-poster/dashboard-poster-lower.css';
// The landing's wordmark band, which the poster footer reuses since #486 (rules under .lp or .dps).
import '@/components/landing/styles/wordmark.css';
import '@/components/dashboard-poster/dashboard-poster-ops.css';
// The hints (H14–H16), as the dashboard's layout links them: all under .dphx.
import '@/components/dashboard-poster/dashboard-poster-hints.css';
// The admin in the redesigned dashboard's look (owner, 27 Dec 2026), behind ops_redesign: every rule
// sits under .opr, which only that frame draws. Last, so it wins over the poster's.
import '@/components/ops/ops-redesign.css';
// Transactions and one person's money (board batch 54): every look's, so after them all.
import '@/components/ops/ops-money.css';

export const metadata: Metadata = {
  title: { default: 'Admin', template: '%s · Admin | TipMe' },
  robots: { index: false, follow: false },
};

/** Staff only. The shell reads the URL (for the sign-in redirect), so it sits in Suspense. */
export default function OpsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <main id="main" tabIndex={-1} className="dashboard-page">
          <Container>
            <Skeleton label="Loading the admin area" />
          </Container>
        </main>
      }
    >
      <BrowserLock>
        <OpsFrame>{children}</OpsFrame>
      </BrowserLock>
    </Suspense>
  );
}

/**
 * The shell, with the ops_redesign and dashboard_poster switches read on the server for this request (a
 * failed read is off: today's admin). Inside the Suspense boundary, so the read never holds the fallback back.
 */
async function OpsFrame({ children }: { children: React.ReactNode }) {
  const [redesign, poster] = await Promise.all([
    getOpsRedesignOn(),
    getDashboardPosterOn(),
  ]);
  return (
    <PaymentModeScope>
      <OpsShell redesign={redesign} poster={poster}>
        {children}
      </OpsShell>
    </PaymentModeScope>
  );
}
