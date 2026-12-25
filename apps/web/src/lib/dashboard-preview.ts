import {
  DASHBOARD_PREVIEW_COOKIE,
  type MyDashboardPreview,
  type MyDashboardTrial,
} from '@tipme/contracts';

import { trialCard } from './trial-feedback.ts';

/*
 * Preview emails for the new dashboard (owner, 13 Dec 2026; security review M1 to M3). The
 * website's server can't read the API's session cookie, so the API issues a listed person a sealed
 * ticket (opaque, bound to their list entry, 30 days, renewed on each visit). The page hands it to
 * the website's own route (/api/dashboard-preview), which keeps it in an HttpOnly, Secure, Lax
 * cookie that scripts can't read; the server sends it back to the API on each dashboard page load
 * (see dashboard-poster-switch-api). The API decides from the list and the choice as they are then.
 */

const DAY_SECONDS = 86_400;
/** The API's shape: one sealed base64url token. Anything else is never written into a cookie. */
const TICKET = /^[A-Za-z0-9_-]{40,300}$/;
/** Plain-HTTP local development, where a Secure cookie would not be kept. */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

/** The cookie as the website's route sets it: the same 30 days the API's ticket lasts. */
export function previewCookieSettings(host: string) {
  return {
    name: DASHBOARD_PREVIEW_COOKIE,
    httpOnly: true,
    secure: !LOCAL_HOST.test(host),
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 30 * DAY_SECONDS,
  };
}

export type PreviewCookieRequest =
  | { kind: 'set'; ticket: string }
  | { kind: 'clear' }
  | { kind: 'refuse'; status: 400 | 403 };

/**
 * What the website's route does with a request. Only this site's own pages: the CSRF header (which
 * a cross-site form can't send without a preflight this route never answers) and, when the browser
 * says, a same-origin fetch. The body is `{ ticket }`: a ticket of the API's shape, or null to clear.
 */
export function previewCookieRequest(input: {
  csrf: string | null;
  fetchSite: string | null;
  body: unknown;
}): PreviewCookieRequest {
  if (input.csrf !== '1') return { kind: 'refuse', status: 403 };
  if (input.fetchSite !== null && input.fetchSite !== 'same-origin')
    return { kind: 'refuse', status: 403 };
  const body = input.body;
  if (
    typeof body !== 'object' ||
    body === null ||
    Object.keys(body).length !== 1 ||
    !('ticket' in body)
  )
    return { kind: 'refuse', status: 400 };
  const ticket = (body as { ticket: unknown }).ticket;
  if (ticket === null) return { kind: 'clear' };
  if (typeof ticket === 'string' && TICKET.test(ticket))
    return { kind: 'set', ticket };
  return { kind: 'refuse', status: 400 };
}

/**
 * What the shell does with the cookie after reading the API's answer: keep (renew) a ticket whenever
 * one is issued; clear it when the server drew the new dashboard for someone who shouldn't see it
 * (another person's ticket in a shared browser, or a choice made elsewhere); otherwise nothing, so
 * everyone else sends no extra request on every load.
 */
export function previewCookieAction(
  serverOn: boolean,
  answer: MyDashboardPreview,
): 'set' | 'clear' | 'none' {
  if (answer.ticket) return 'set';
  if (serverOn && !answer.on) return 'clear';
  return 'none';
}

/** A trial's choice in an API answer (dashboard-trial.ts), when every field has its type; null otherwise. */
export function trialAnswer(value: unknown): MyDashboardTrial | null {
  if (typeof value !== 'object' || value === null) return null;
  const { useNew, ticket } = value as Record<string, unknown>;
  if (
    typeof useNew !== 'boolean' ||
    !(ticket === null || typeof ticket === 'string')
  )
    return null;
  return { useNew, ticket };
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
  // The redesigned dashboard's trial, for someone in it (dashboard-trial.ts): unreadable is none.
  const trial = trialAnswer(v.trial);
  const feedback = trialCard(v.feedback);
  return {
    canChoose: v.canChoose,
    useNew: v.useNew,
    on: v.on,
    ticket: v.ticket,
    ...(trial ? { trial } : {}),
    ...(feedback ? { feedback } : {}),
  };
}

/** Whether the dashboard the server drew differs from the one this person should see now. */
export function previewRefreshNeeded(
  serverOn: boolean,
  answer: MyDashboardPreview,
): boolean {
  return answer.on !== serverOn;
}

/** The toggle: a listed person with a page, while the switch is off. */
export function previewToggleShown(
  preview: MyDashboardPreview | null,
  hasProfile: boolean,
): boolean {
  return hasProfile && preview?.canChoose === true;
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

/** Ops: the words under "Preview emails", with the switch off or on. */
export function previewListHint(switchOn: boolean): string {
  return switchOn
    ? 'The switch is on, so everyone sees the new dashboard. These people are offered the choice again once it is off.'
    : 'While the switch is off, people signed in with a verified email on this list can switch between the new dashboard and today’s. They start on the new one. Everyone else sees today’s.';
}
