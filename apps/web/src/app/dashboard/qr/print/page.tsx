import type { Metadata } from 'next';
import { RedesignPrint } from '@/components/dashboard-redesign/print';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import PrintCardPage from './print-view';

export const metadata: Metadata = { title: 'Print your QR code' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * The print page: redesigned while the dashboard_redesign switch is on. While the dashboard_poster switch is on it also reads the poster My QR's ?size=
 * and ?c= (Table tent, Sticker, one campaign's link); with it off those are ignored and the page is
 * exactly today's. The switch is read on the server for each request; a failed read is off.
 */
async function PrintPage() {
  if (await getDashboardRedesignOn()) return <RedesignPrint />;
  return <PrintCardPage poster={await getDashboardPosterOn()} />;
}

export default drawnPage(PrintPage);
