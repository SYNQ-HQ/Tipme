import type { Metadata } from 'next';
import { PosterBusinessApply } from '@/components/dashboard-poster/business/poster-business-apply';
import { RedesignBusinessApply } from '@/components/dashboard-redesign/business-apply';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { ApplyForm } from './apply-form';

export const metadata: Metadata = { title: 'Create your business' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell).
export const instant = false;

/**
 * Create your business: the redesigned one while the dashboard_redesign switch is on, else the
 * poster form with its live table card while dashboard_poster is on, else the first form. All call
 * useApplyForm(), so the fields, rules and request are the same. A failed switch read is off.
 */
async function ApplyPage() {
  const [redesign, poster] = await Promise.all([
    getDashboardRedesignOn(),
    getDashboardPosterOn(),
  ]);
  const today = poster ? <PosterBusinessApply /> : <ApplyForm />;
  if (!redesign) return today;
  return (
    <RedesignOr today={today}>
      <RedesignBusinessApply />
    </RedesignOr>
  );
}

export default drawnPage(ApplyPage);
