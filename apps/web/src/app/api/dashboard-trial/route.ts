import { trialCookieSettings } from '@/lib/dashboard-trial';
import { keepTicketCookie } from '@/lib/dashboard-ticket-route';

/**
 * The redesigned dashboard's trial cookie (25 Dec 2026), kept as the poster preview's is
 * (/api/dashboard-preview) but in a cookie of its own that only /dashboard addresses receive.
 */
export function POST(request: Request): Promise<Response> {
  return keepTicketCookie(request, trialCookieSettings);
}
