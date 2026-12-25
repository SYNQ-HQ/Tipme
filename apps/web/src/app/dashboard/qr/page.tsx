import type { Metadata } from 'next';
import { PosterQr } from '@/components/dashboard-poster/qr/poster-qr';
import { RedesignQr } from '@/components/dashboard-redesign/qr';
import { getDashboardPosterOn } from '@/lib/dashboard-poster-switch-api';
import { getDashboardRedesignOn } from '@/lib/dashboard-redesign-api';
import { drawnPage } from '@/lib/drawn-page';
import { QrStudio } from './qr-studio';

export const metadata: Metadata = { title: 'My QR code' };

// The dashboard renders only after the signed-in profile loads in the browser (dashboard-shell),
// so this segment has nothing to prerender for instant navigation.
export const instant = false;

/**
 * My QR: the redesigned My QR while the dashboard_redesign switch is on; else the poster My QR while the dashboard_poster switch is on (plan
 * 2026-12-13-dashboard-qr-fidelity), today's page otherwise. All call useQr(), so the code is the
 * same. The switch is read on the server for each request; a failed read is off.
 */
async function QrPage() {
  if (await getDashboardRedesignOn()) return <RedesignQr />;
  return (await getDashboardPosterOn()) ? <PosterQr /> : <QrStudio />;
}

export default drawnPage(QrPage);
