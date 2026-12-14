import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import PrintCardPage from './print-view';

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * The print page. While the dashboard_poster switch is on it also reads the poster My QR's ?size=
 * and ?c= (Table tent, Sticker, one campaign's link); with it off those are ignored and the page is
 * exactly today's. The switch is read on the server for each request; a failed read is off.
 */
export default async function PrintPage() {
  return <PrintCardPage poster={await getDashboardPosterOn()} />;
}
