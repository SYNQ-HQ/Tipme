import { NextResponse } from 'next/server';
import {
  previewCookieRequest,
  previewCookieSettings,
} from '@/lib/dashboard-preview';

/**
 * The new dashboard's preview cookie (owner, 13 Dec 2026; security review M3): the website's pages
 * hand the API's sealed ticket here (or null to clear it), and only this route sets the cookie, so
 * it is HttpOnly (never readable by scripts), Secure and SameSite=Lax. This site's own pages only:
 * the CSRF header and, where the browser says, a same-origin fetch.
 */
export async function POST(request: Request): Promise<Response> {
  const decision = previewCookieRequest({
    csrf: request.headers.get('x-tipme-csrf'),
    fetchSite: request.headers.get('sec-fetch-site'),
    body: await request.json().catch(() => null),
  });
  const headers = { 'Cache-Control': 'private, no-store' };
  if (decision.kind === 'refuse')
    return NextResponse.json(
      { saved: false },
      { status: decision.status, headers },
    );
  const response = NextResponse.json({ saved: true }, { headers });
  const { name, ...settings } = previewCookieSettings(
    request.headers.get('host') ?? '',
  );
  response.cookies.set(
    name,
    decision.kind === 'set' ? decision.ticket : '',
    decision.kind === 'set' ? settings : { ...settings, maxAge: 0 },
  );
  return response;
}
