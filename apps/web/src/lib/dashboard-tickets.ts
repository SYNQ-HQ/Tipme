/*
 * The website's own routes that keep a dashboard ticket in an HttpOnly cookie (security review M3):
 * the poster's preview, and the redesigned dashboard's trial (25 Dec 2026), each in its own cookie.
 */
import type { MyDashboardPreview } from '@tipme/contracts';
import { previewAnswer } from './dashboard-preview.ts';
import { apiFetch } from './session-client.ts';

/** Keeps (or, with null, clears) a ticket. False when the route didn't answer. */
async function keepTicket(
  route: string,
  ticket: string | null,
): Promise<boolean> {
  try {
    const response = await fetch(route, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      // Signing in and out wait for this: never for long.
      signal: AbortSignal.timeout(3000),
      headers: { 'content-type': 'application/json', 'x-tipme-csrf': '1' },
      body: JSON.stringify({ ticket }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export const keepPreviewTicket = (ticket: string | null) =>
  keepTicket('/api/dashboard-preview', ticket);

export const keepTrialTicket = (ticket: string | null) =>
  keepTicket('/api/dashboard-trial', ticket);

/** Signing out: each ticket names one person, so neither is left for the next one. */
export const clearDashboardTickets = () =>
  Promise.all([keepPreviewTicket(null), keepTrialTicket(null)]);

/**
 * Signing in: this person's own tickets, or none, before any page is drawn for them. A session that ran
 * out in a shared browser never signed out, so the last person's may still be here; and a page drawn
 * without theirs would show today's dashboard first, then change. No answer: none.
 */
export async function keepOwnDashboardTickets(): Promise<void> {
  const result = await apiFetch<MyDashboardPreview>(
    '/v1/me/dashboard-preview',
    {
      timeoutMs: 2000,
    },
  );
  const answer = result.ok ? previewAnswer(result.data) : null;
  await Promise.all([
    keepPreviewTicket(answer?.ticket ?? null),
    keepTrialTicket(answer?.trial?.ticket ?? null),
  ]);
}
