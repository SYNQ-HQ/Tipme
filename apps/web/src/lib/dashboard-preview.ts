import {
  DASHBOARD_PREVIEW_COOKIE,
  type MyDashboardPreview,
} from '@tipme/contracts';

/*
 * Preview emails for the new dashboard (owner, 13 Dec 2026). The website's server can't read the
 * API's session cookie, so the browser keeps the API's ticket for a listed person in the website's
 * own cookie; the server sends it back to the API on each dashboard page load (see
 * dashboard-poster-switch-api). The ticket only names the person: the API decides from the list and
 * their choice as they are then.
 */

const YEAR_SECONDS = 365 * 24 * 60 * 60;
/** The API's shape: base64url, a dot, base64url. Anything else is never written into a cookie. */
const TICKET = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/** The `document.cookie` line that keeps the ticket, or clears it when there is none. */
export function previewCookie(ticket: string | null, secure: boolean): string {
  const keep = ticket !== null && TICKET.test(ticket);
  return [
    `${DASHBOARD_PREVIEW_COOKIE}=${keep ? ticket : ''}`,
    'Path=/',
    `Max-Age=${keep ? YEAR_SECONDS : 0}`,
    'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

/** The API's answer, when every field has its type; null otherwise (then nothing changes). */
export function previewAnswer(value: unknown): MyDashboardPreview | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.canChoose !== 'boolean' ||
    typeof v.useNew !== 'boolean' ||
    typeof v.on !== 'boolean' ||
    !(v.ticket === null || typeof v.ticket === 'string')
  )
    return null;
  return {
    canChoose: v.canChoose,
    useNew: v.useNew,
    on: v.on,
    ticket: v.ticket,
  };
}

/** Whether the dashboard the server drew differs from the one this person should see now. */
export function previewRefreshNeeded(
  serverOn: boolean,
  answer: MyDashboardPreview,
): boolean {
  return answer.on !== serverOn;
}

/** Ops: what is missing from the add form before it is sent (the API checks the address again). */
export function previewAddProblem(
  email: string,
  reason: string,
): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return 'Enter the email address of the person’s TipMe account.';
  if (reason.trim().length < 10)
    return 'Please write a reason of at least 10 characters.';
  return null;
}
