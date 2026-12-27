import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterGivingAudit } from '@/components/dashboard-poster/giving/poster-giving-audit';
import { RedesignGivingAddress } from '@/components/dashboard-redesign/giving-addresses';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { GivingAuditView } from './audit-view';

export const metadata: Metadata = { title: GIVING_COPY.dashboard.audit.title };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * With the dashboard_redesign switch on, the redesigned Giving with this part open; else as before:
 * The audit log: the poster Audit log while the dashboard_poster switch is on, or for a person on
 * the preview list (the Giving board's G9 on the base scene), today's page otherwise. Both call
 * useGivingOrganisation() and useGivingAudit(), so every read and later page is the same. The
 * switch is read on the server for each request; a failed read is off.
 */
async function GivingAuditPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterGivingAudit /> : <GivingAuditView />;
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={today}>
          <RedesignGivingAddress part="log" />
        </RedesignOr>
      ) : (
        today
      )}
    </Suspense>
  );
}

export default drawnPage(GivingAuditPage);
