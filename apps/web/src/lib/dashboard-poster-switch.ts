import { DASHBOARD_PREVIEW_HEADER } from '@tipme/contracts';
import { previewServerKey } from '@tipme/domain';

/**
 * Whether the poster-style dashboard Home is switched on (the `dashboard_poster` switch), from the
 * API's public /health/release. Anything unreadable is off, so today's Home stays.
 */
export function dashboardPosterOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { dashboardPoster?: unknown }).dashboardPoster === true
  );
}

/**
 * The API's answer for a preview ticket (`GET /v1/dashboard-preview`, owner 13 Dec 2026): on only
 * when it says true. Anything unreadable is off.
 */
export function dashboardPreviewOn(answer: unknown): boolean {
  return (
    typeof answer === 'object' &&
    answer !== null &&
    (answer as { on?: unknown }).on === true
  );
}

/**
 * Whether this request draws the new dashboard. The switch on: everyone, as before. The switch off:
 * only a person whose preview ticket (the web's own cookie) the API still answers true for, so their
 * choice decides and a removal from the list takes effect on their next page load. Anything
 * unreadable is today's dashboard; an unreadable release counts as the switch off.
 */
export async function resolveDashboardPoster(input: {
  /** The release data from /health/release. */
  release: () => Promise<unknown>;
  /** The preview cookie's value, if any. */
  ticket: string | undefined;
  /** The API's answer for the ticket. */
  preview: (ticket: string) => Promise<unknown>;
}): Promise<boolean> {
  const global = await input.release().then(dashboardPosterOn, () => false);
  if (global) return true;
  if (!input.ticket) return false;
  return input.preview(input.ticket).then(dashboardPreviewOn, () => false);
}

/**
 * The headers for the web server's own reads of the API: the preview key whenever PREVIEW_PASSWORD
 * is set (staging's API refuses every route but /health* without it, security review C1), as the
 * web's other server reads send it, and the preview ticket when there is one.
 */
export function dashboardPreviewHeaders(
  password: string | undefined,
  ticket?: string,
): Record<string, string> {
  return {
    ...(password ? { 'x-tipme-preview-key': previewServerKey(password) } : {}),
    ...(ticket ? { [DASHBOARD_PREVIEW_HEADER]: ticket } : {}),
  };
}
