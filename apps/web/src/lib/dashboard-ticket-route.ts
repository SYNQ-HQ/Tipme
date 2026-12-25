import { NextResponse } from 'next/server';
import {
  previewCookieRequest,
  type previewCookieSettings,
} from './dashboard-preview';

/**
 * What the website's ticket routes do: hand the API's sealed ticket to an HttpOnly cookie, or clear
 * it. This site's own pages only (previewCookieRequest).
 */
export async function keepTicketCookie(
  request: Request,
  settings: typeof previewCookieSettings,
): Promise<Response> {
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
  const { name, ...options } = settings(request.headers.get('host') ?? '');
  response.cookies.set(
    name,
    decision.kind === 'set' ? decision.ticket : '',
    decision.kind === 'set' ? options : { ...options, maxAge: 0 },
  );
  return response;
}
