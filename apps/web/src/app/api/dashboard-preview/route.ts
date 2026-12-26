import { previewCookieSettings } from '@/lib/dashboard-preview';
import { keepTicketCookie } from '@/lib/dashboard-ticket-route';

/**
 * The new dashboard's preview cookie (owner, 13 Dec 2026; security review M3): the website's pages
 * hand the API's sealed ticket here (or null to clear it), and only this route sets the cookie, so
 * it is HttpOnly (never readable by scripts), Secure and SameSite=Lax. This site's own pages only:
 * the CSRF header and, where the browser says, a same-origin fetch.
 */
export function POST(request: Request): Promise<Response> {
  return keepTicketCookie(request, previewCookieSettings);
}
