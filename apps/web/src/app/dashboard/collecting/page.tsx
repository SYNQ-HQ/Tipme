import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RedesignCollecting } from '@/components/dashboard-redesign/collecting';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';

export const metadata: Metadata = { title: 'How your tips are collected' };

// The dashboard renders only after the signed-in account loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/** The move from an older account (board batch 50). collect_moves needs the redesigned dashboard on. */
async function Page() {
  if (!(await getDashboardRedesignOn())) notFound();
  return <RedesignCollecting />;
}

export default drawnPage(Page);
