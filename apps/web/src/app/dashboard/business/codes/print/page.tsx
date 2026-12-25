import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RedesignBusinessCodes } from '@/components/dashboard-redesign/business-codes';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import BusinessCodesPrintView from './print-view';

export const metadata: Metadata = { title: 'Print your codes' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/** The redesigned Print your codes while the dashboard_redesign switch is on, else today's. */
async function BusinessCodesPrintPage() {
  const redesign = await getDashboardRedesignOn();
  return (
    <Suspense>
      {redesign ? (
        <RedesignOr today={<BusinessCodesPrintView />}>
          <RedesignBusinessCodes />
        </RedesignOr>
      ) : (
        <BusinessCodesPrintView />
      )}
    </Suspense>
  );
}

export default drawnPage(BusinessCodesPrintPage);
