import {
  referrerChannel,
  shouldTrack,
  vitalPage,
  vitalPayload,
} from './analytics-core.ts';
import { newUuid } from './random-id.ts';
import { campaignFromPath } from './campaign-link.ts';
import { MY_TIPS_KEY } from './recognition.ts';
import type {
  AnalyticsChannel,
  AnalyticsClientEvent,
  AnalyticsSurface,
} from '@tipme/contracts';

// Anonymous first-party analytics (ADR-0010). Nothing is sent when the browser signals Global
// Privacy Control or Do Not Track; no cookies, and nothing is written to a supporter's device:
// the flow id and the visit's channel live in memory for one page visit. The API drops events
// while collection is off (production, until D-07).

const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';
let flow: string | null = null;
// How this visit reached the tip page, for the tip it may end in (plan 2026-12-22).
let visit: { handle: string; channel: AnalyticsChannel } | null = null;

function storage(kind: 'session' | 'local'): Storage | null {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

const flowId = () => (flow ??= newUuid());

/**
 * "Returning" is known only for supporters who chose "Remember my tips" (their own record is
 * already on this device); for everyone else it stays unknown. Nothing is written here.
 */
export function returningVisitor(): true | undefined {
  return storage('local')?.getItem(MY_TIPS_KEY) ? true : undefined;
}

const mayTrack = () =>
  shouldTrack(navigator as Navigator & { globalPrivacyControl?: boolean });

function send(path: string, body: unknown): void {
  if (!mayTrack()) return;
  void fetch(`${API_ORIGIN}${path}`, {
    method: 'POST',
    // Staging/preview: every call carries the preview cookie (PR-010).
    credentials:
      process.env.NEXT_PUBLIC_PREVIEW_GATE === 'on'
        ? 'include'
        : API_ORIGIN === ''
          ? 'same-origin'
          : 'omit',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}

function sendEvent(
  name: AnalyticsClientEvent,
  id: () => string,
  props: object,
): void {
  if (typeof window === 'undefined') return;
  try {
    send('/v1/events', { name, flowId: id(), ...props });
  } catch {
    // Analytics must never break a page.
  }
}

/** Fire-and-forget; failures are ignored (analytics never gets in a supporter's way). */
export function track(
  name: AnalyticsClientEvent,
  props: {
    surface?: AnalyticsSurface;
    channel?: AnalyticsChannel;
    handle?: string;
    returning?: boolean;
    /** Campaign Studio: the link ending the page was opened from. */
    campaign?: string;
  } = {},
): void {
  sendEvent(name, flowId, props);
}

/**
 * A page's owner shared, saved or printed their own link, code, report or moment. A new flow id every time, so it
 * can never be joined to a visit (theirs or anyone's).
 */
export function trackOwnPage(
  name:
    | 'recipient_shared_link'
    | 'qr_downloaded'
    | 'qr_printed'
    | 'report_shared'
    | 'moment_shared',
  props: { handle: string; surface?: AnalyticsSurface },
): void {
  sendEvent(name, newUuid, props);
}

/**
 * The channel `profileViewed` worked out for this page; undefined for any other page, where no
 * view was counted, or when the browser asks not to be tracked.
 */
export function visitChannel(handle: string): AnalyticsChannel | undefined {
  if (typeof window === 'undefined' || !mayTrack()) return undefined;
  return visit?.handle === handle.toLowerCase() ? visit.channel : undefined;
}

/** "Recipient came back": at most once per Lagos day per browser, no handle or id. */
export function recipientReturned(): void {
  const store = storage('local');
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
  }).format(new Date());
  if (!store || store.getItem('tipme.dash_day') === today) return;
  store.setItem('tipme.dash_day', today);
  track('recipient_returned', { surface: 'dashboard' });
}

/** A public page was opened: how the visitor arrived, and (from a QR code) a scan. */
export function profileViewed(handle: string): void {
  const channel = referrerChannel(document.referrer, location.search);
  const campaign = campaignFromPath(location.pathname);
  // The first answer for a page stands: this may run again after ?src=qr has left the address.
  const key = handle.toLowerCase();
  if (mayTrack() && visit?.handle !== key) visit = { handle: key, channel };
  track('profile_viewed', {
    surface: 'profile',
    channel,
    handle,
    returning: returningVisitor(),
    ...(campaign ? { campaign } : {}),
  });
  if (channel === 'qr') {
    track('qr_scanned', { surface: 'profile', channel, handle });
    // Keep the address clean for copying and sharing; the canonical URL is /@handle anyway.
    const url = new URL(location.href);
    url.searchParams.delete('src');
    history.replaceState(history.state, '', url);
  }
}

/** A real-user web vital (PR-011): the metric, a rounded value and the kind of page only. */
export function reportVital(metric: { name: string; value: number }): void {
  if (typeof window === 'undefined') return;
  try {
    const page = vitalPage(location.pathname);
    const payload = page ? vitalPayload(metric, page) : null;
    if (payload) send('/v1/vitals', payload);
  } catch {
    // Analytics must never break a page.
  }
}
