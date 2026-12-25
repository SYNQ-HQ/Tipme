import type {
  ApiKeyMode,
  DeveloperLimitName,
  DeveloperUsage,
  OAuthAppView,
  PublicApiScope,
  WebhookDeliveryView,
} from '@tipme/contracts';
import { developerHref } from './developers/developer-paths.ts';
import { lastAnswer } from './developers/developer-words.ts';
import { timeOf } from './lagos-time.ts';

// Words and rules for the redesigned Developers (batch 4, approved 24 Dec 2026). Pure, so unit
// tested. Every count and limit is the server's. Relative imports only: node --test reads this file.

export type DevTabId =
  'start' | 'keys' | 'hooks' | 'log' | 'usage' | 'apps' | 'button';

const TABS: { id: DevTabId; name: string; href: string }[] = [
  { id: 'start', name: 'Start', href: developerHref.home },
  { id: 'keys', name: 'Keys', href: developerHref.keys },
  { id: 'hooks', name: 'Webhooks', href: developerHref.webhooks },
  { id: 'log', name: 'Log', href: developerHref.log },
  { id: 'usage', name: 'Usage', href: developerHref.usage },
  { id: 'apps', name: 'Apps', href: developerHref.apps },
  { id: 'button', name: 'Tip button', href: developerHref.button },
];

/** Apps shows only while the oauth_apps switch is on, or to someone already there. */
export const devTabs = (apps: boolean, on: DevTabId) =>
  TABS.filter((tab) => tab.id !== 'apps' || apps || on === 'apps');

/** The mode shown: the one chosen, unless it is closed. */
export const devMode = (
  chosen: ApiKeyMode,
  modes: Record<ApiKeyMode, boolean>,
): ApiKeyMode => (modes[chosen] ? chosen : chosen === 'live' ? 'test' : 'live');

/** What a key or an app can do, in the API's order. */
export const SCOPES: { id: PublicApiScope; name: string; small: string }[] = [
  {
    id: 'pages:read',
    name: 'Your page',
    small: 'Read your name, photo and tip amounts',
  },
  {
    id: 'checkouts:write',
    name: 'Make payments',
    small: 'Start a tip on TipMe’s own page',
  },
  { id: 'tips:read', name: 'Tips', small: 'Read amounts, fees and dates' },
  {
    id: 'tips.messages:read',
    name: 'Messages on tips',
    small: 'Read what supporters wrote. These are private',
  },
  {
    id: 'balance:read',
    name: 'Balance',
    small: 'Read what you can withdraw',
  },
  { id: 'payouts:read', name: 'Withdrawals', small: 'Read past withdrawals' },
  {
    id: 'events:read',
    name: 'Events',
    small: 'Read the last 30 days of events',
  },
];
export const scopeNames = (ids: readonly string[]): string =>
  SCOPES.filter((scope) => ids.includes(scope.id))
    .map((scope) => scope.name)
    .join(', ');

/** "Today, 14:58" in the middle of a sentence. */
export const lowerWhen = (when: string): string =>
  when.replace(/^(Today|Yesterday|Tomorrow)/, (word) => word.toLowerCase());

/** What a webhook can be told about. */
export const EVENTS = [
  { id: 'checkout.paid', name: 'A payment went through' },
  { id: 'checkout.expired', name: 'A payment wasn’t made in time' },
  { id: 'tip.paid', name: 'A tip arrived' },
  { id: 'tip.refunded', name: 'A tip was refunded' },
  { id: 'tip.reversed', name: 'A tip was taken back by a bank' },
  { id: 'payout.paid', name: 'A withdrawal arrived' },
  { id: 'payout.failed', name: 'A withdrawal failed' },
];
export function toldAbout(events: readonly string[]): string {
  if (events[0] === '*') return 'Everything';
  const known = EVENTS.filter((event) => events.includes(event.id));
  return events.length === 1 && known[0]
    ? known[0].name
    : `${events.length} things`;
}

/** The first call a key makes (the docs' own, with the key where it goes). */
export const firstCall = `curl https://open.usetipme.xyz/v1/me \\
  -H "Authorization: Bearer tm_test_sk_…"`;

/** A test payment on their own page, for the smallest tip it takes. */
export const checkoutCall = (handle: string, amountMinor: number): string =>
  `curl https://open.usetipme.xyz/v1/checkouts \\
  -H "Authorization: Bearer tm_test_sk_…" \\
  -H "Idempotency-Key: my-first-payment" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({ page: handle, amount: String(amountMinor), currency: 'NGN' })}'`;

/** What someone's server answered, or that nothing has come back yet. */
export const answerWords = (
  sent: Pick<WebhookDeliveryView, 'lastStatusCode' | 'lastError'>,
): string => {
  const words = lastAnswer(sent);
  return words === '—' ? 'Not yet' : words;
};

export type Meter = {
  label: string;
  /** Null when it couldn't be read. */
  used: number | null;
  cap: number;
  tone: '' | 'near' | 'full';
  note: string | null;
};

const NEAR = 0.8;

/** `says` is for a limit that fills by itself; one you fill by adding things has nothing to warn of. */
function meter(
  label: string,
  used: number | null,
  cap: number,
  says?: { near: string; full: string },
): Meter {
  const part = used === null || cap <= 0 ? 0 : used / cap;
  const tone = !says || part < NEAR ? '' : part >= 1 ? 'full' : 'near';
  return {
    label,
    used,
    cap,
    tone,
    note: tone === '' || !says ? null : says[tone],
  };
}

const MINUTE = {
  near: 'Almost full for this minute.',
  full: 'Full. New calls are refused until the next minute.',
};

/** The busier kind of key this minute: each kind has the whole limit to itself. */
const busier = (counts: DeveloperUsage['thisMinute']) =>
  counts && Math.max(counts.secret, counts.publishable);

export function liveMeters(usage: DeveloperUsage): Meter[] {
  const cap = usage.plans[usage.plan];
  // The day the server counts is not Lagos's, so its own start is said.
  const again = usage.todayResetsAt ? timeOf(usage.todayResetsAt) : 'midnight';
  const day = {
    near: `Almost full. It starts again at ${again}.`,
    full: `Full. New calls are refused until ${again}.`,
  };
  return [
    meter(
      'Calls a minute',
      busier(usage.thisMinute),
      cap.requests_per_minute,
      MINUTE,
    ),
    meter(
      'Calls a day from your server',
      usage.today && usage.today.secret,
      cap.requests_per_day,
      day,
    ),
    meter(
      'Calls a day from websites',
      usage.today && usage.today.publishable,
      cap.requests_per_day,
      day,
    ),
    meter(
      'Payments started an hour',
      usage.checkoutsThisHour,
      cap.checkouts_per_hour,
      {
        near: 'Almost full for this hour.',
        full: 'Full. New ones are refused until an hour has passed.',
      },
    ),
    meter('Live secret keys', usage.liveSecretKeys, cap.live_secret_keys),
    meter(
      'Live website keys',
      usage.livePublishableKeys,
      cap.live_publishable_keys,
    ),
    meter('Live webhooks', usage.webhookEndpoints, cap.webhook_endpoints),
  ];
}

export const testMeters = (usage: DeveloperUsage): Meter[] => [
  meter(
    'Calls a minute',
    busier(usage.thisMinute),
    usage.testRequestsPerMinute,
    MINUTE,
  ),
  meter('Test webhooks', usage.webhookEndpoints, usage.testWebhookEndpoints),
];

/** What each plan allows, in the order the table shows it. */
export const limitRows: [DeveloperLimitName, string][] = [
  ['requests_per_minute', 'Calls a minute'],
  ['requests_per_day', 'Calls a day'],
  ['checkouts_per_hour', 'Payments started an hour'],
  ['open_checkouts', 'Unpaid payments open, for each key'],
  [
    'failed_payments_per_hour',
    'Failed payments an hour before live keys pause for a day',
  ],
  ['live_secret_keys', 'Live secret keys'],
  ['live_publishable_keys', 'Live website keys'],
  ['webhook_endpoints', 'Live webhooks'],
  ['oauth_apps', 'Apps'],
];

export type ReviewStep =
  'draft' | 'under' | 'reviewed' | 'changed' | 'rejected' | 'suspended';

export const reviewStep = (
  app: Pick<OAuthAppView, 'reviewState' | 'pendingRevision'>,
): ReviewStep =>
  app.reviewState === 'reviewed' && app.pendingRevision
    ? 'changed'
    : app.reviewState;

export const REVIEW_TAG: Record<
  ReviewStep,
  { words: string; tone: 'plain' | 'wait' | 'good' | 'bad' }
> = {
  draft: { words: 'Not reviewed', tone: 'plain' },
  under: { words: 'Being reviewed', tone: 'wait' },
  reviewed: { words: 'Reviewed', tone: 'good' },
  changed: { words: 'Changes being reviewed', tone: 'wait' },
  rejected: { words: 'Not approved', tone: 'bad' },
  suspended: { words: 'Suspended by TipMe', tone: 'bad' },
};

/** "42 people connected", or that nobody has. */
export const connectedWords = (count: number): string =>
  count === 0
    ? 'Nobody connected'
    : count === 1
      ? '1 person connected'
      : `${count.toLocaleString('en-NG')} people connected`;
