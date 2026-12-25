import type { Metadata } from 'next';
import { RedesignOr } from '@/components/dashboard-redesign/redesign-or';
import { RedesignWork } from '@/components/dashboard-redesign/work';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { WorkView } from './work-view';

export const metadata: Metadata = { title: 'Work' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/** The redesigned Work while the dashboard_redesign switch is on, today's page otherwise. */
async function WorkPage() {
  if (!(await getDashboardRedesignOn())) return <WorkView />;
  return (
    <RedesignOr today={<WorkView />}>
      <RedesignWork />
    </RedesignOr>
  );
}

export default drawnPage(WorkPage);
