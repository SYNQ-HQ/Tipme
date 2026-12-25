/*
 * The website's own routes that keep a dashboard ticket in an HttpOnly cookie (security review M3):
 * the poster's preview, and the redesigned dashboard's trial (25 Dec 2026), each in its own cookie.
 */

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

/** Signing out: each ticket names this person, so neither is left for the next one. */
export const clearDashboardTickets = () =>
  Promise.all([keepPreviewTicket(null), keepTrialTicket(null)]);
