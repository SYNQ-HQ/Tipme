// The redesigned dashboard's choices as pure functions (owner, 24 Dec 2026: the new screens sit
// behind their own switch, dashboard_redesign). Relative imports only: node --test reads this file.

/**
 * Whether the redesigned dashboard is switched on, from the API's public /health/release. Anything
 * unreadable is off, so today's screens stay.
 */
export function dashboardRedesignOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { dashboardRedesign?: unknown }).dashboardRedesign === true
  );
}

/**
 * Whether the redesigned public pages are switched on (the public_redesign switch, 25 Dec 2026), from
 * the same answer. Anything unreadable, an older API's silence included, is off.
 */
export function publicRedesignOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { publicRedesign?: unknown }).publicRedesign === true
  );
}

/** Why this request draws the redesigned dashboard: on for everyone, or this person's trial. */
export type RedesignDrawnBy = 'switch' | 'trial' | null;

/**
 * Who a dashboard page is drawn for. The switch on: everyone. Off: only the holder of a trial ticket
 * the API still says yes to (25 Dec 2026), so a move, a removal or their own choice takes effect on
 * the next load. The poster's switch has no say. Anything unreadable is today's dashboard. The two
 * reads go together: a slow one never adds to the other.
 */
export async function resolveDashboardRedesign(input: {
  /** The release data from /health/release. */
  release: () => Promise<unknown>;
  /** The trial cookie's value, if any. */
  ticket: string | undefined;
  /** The API's answer for the ticket. */
  trial: (ticket: string) => Promise<unknown>;
}): Promise<RedesignDrawnBy> {
  const [everyone, trial] = await Promise.all([
    input.release().then(dashboardRedesignOn, () => false),
    input.ticket ? input.trial(input.ticket).catch(() => null) : null,
  ]);
  if (everyone) return 'switch';
  return typeof trial === 'object' &&
    trial !== null &&
    (trial as { on?: unknown }).on === true
    ? 'trial'
    : null;
}

/** One browser's cookie for tests and local previews; it does nothing on its own. */
export const REDESIGN_PREVIEW_COOKIE = 'tm-redesign';

/**
 * Tests draw the redesign in one browser without the switch, which everyone on a stack shares. It
 * takes both the web server's own DASHBOARD_REDESIGN_PREVIEW=1, set only by playwright.config.ts,
 * and the browser's cookie: without the setting (staging, production) the cookie means nothing.
 */
export function redesignPreview(
  setting: string | undefined,
  cookie: string | undefined,
): boolean {
  return setting === '1' && cookie === '1';
}

type PathTest = (pathname: string) => boolean;

const isGiving: PathTest = (pathname) =>
  /^\/dashboard\/giving(\/(register|settlement|transactions|reports|audit|codes\/print|gifts\/[^/]+(\/receipt)?))?$/.test(
    pathname,
  );

/**
 * The screens rebuilt so far. A screen joins this list in the pull request that builds it, and only
 * once the owner has approved it on the review board. Every other screen keeps today's look.
 */
const REBUILT: readonly PathTest[] = [
  // Home (batch 1, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard',
  // Tips, and one tip's own link (batch 1, approved 24 Dec 2026).
  (pathname) => /^\/dashboard\/tips(\/[^/]*)?$/.test(pathname),
  // Withdraw (batch 1, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/withdraw',
  // Earnings (batch 2, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/earnings',
  // Your week and your month (batch 2, approved 24 Dec 2026).
  (pathname) =>
    /^\/dashboard\/reports\/(?!month\/?$)(month\/)?[^/]+$/.test(pathname),
  // Campaigns, its New campaign sheet, and one campaign (batch 2, approved 24 Dec 2026).
  (pathname) => /^\/dashboard\/campaigns(\/[^/]+)?$/.test(pathname),
  // My QR and Print (batch 2, approved 24 Dec 2026).
  (pathname) => /^\/dashboard\/qr(\/print)?$/.test(pathname),
  // The Pro page (batch 3, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/pro',
  // Settings (batch 3, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/settings',
  // Design my page (batch 3, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/studio',
  // Referrals (batch 4, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/referrals',
  // Moving an older account to You collect (batch 50, approved 1 Jan 2027).
  (pathname) => pathname === '/dashboard/collecting',
  // Help and What's new (batch 4, approved 24 Dec 2026).
  (pathname) => /^\/dashboard\/(help|whats-new)$/.test(pathname),
  // Work (batch 4, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/work',
  // Business (batch 4, approved 24 Dec 2026).
  (pathname) => pathname === '/dashboard/business',
  // Create your business, and Print your codes (batch 4, approved 24 Dec 2026).
  (pathname) => /^\/dashboard\/business\/(apply|codes\/print)$/.test(pathname),
  // Giving, for the people who run an organisation, its money, its gifts' own links and their
  // receipts (batch 9), and adding one (batch 10, both approved 27 Dec 2026).
  isGiving,
  // The welcome, in sign up's own frame (batch 5, approved 25 Dec 2026).
  (pathname) => pathname === '/dashboard/welcome',
  // Developers (batch 4, approved 24 Dec 2026).
  (pathname) =>
    /^\/dashboard\/developers(\/(keys|webhooks|log|usage|button|apps(\/[^/]+)?))?$/.test(
      pathname,
    ),
];

/** The rebuilt screens a login with no page of its own (a business, workplace or organisation) can use. */
const PAGELESS: readonly PathTest[] = [
  (pathname) =>
    /^\/dashboard\/(work|business(\/(apply|codes\/print))?)$/.test(pathname),
  isGiving,
  // Its own Settings (the board's "Business only, no page", approved 25 Dec 2026).
  (pathname) => pathname === '/dashboard/settings',
];

export const isRebuilt = (
  pathname: string,
  rebuilt: readonly PathTest[] = REBUILT,
): boolean => rebuilt.some((matches) => matches(pathname));

/** Whether this screen is drawn in the redesigned frame. */
export function drawsRedesign(
  input: {
    /** The switch (or a test's preview), read on the server. */
    on: boolean;
    pathname: string;
    /** False for a login with only a business: it has just its own few of these screens. */
    hasPage: boolean;
    /** An address no screen has: the lost page (batch 4, approved 24 Dec 2026). */
    lost?: boolean;
  },
  rebuilt: readonly PathTest[] = REBUILT,
  pageless: readonly PathTest[] = PAGELESS,
): boolean {
  return (
    input.on &&
    (input.hasPage || isRebuilt(input.pathname, pageless)) &&
    (input.lost === true || isRebuilt(input.pathname, rebuilt))
  );
}

export const LOOKS = ['purple', 'light', 'dark'] as const;
export type Look = (typeof LOOKS)[number];
export const LOOK_LABEL: Record<Look, string> = {
  purple: 'Purple',
  light: 'Light',
  dark: 'Dark',
};

/** The look a person chose, kept in this browser. */
export const LOOK_KEY = 'tm-dash-look';

/** The saved look; purple, the design's own, unless a known one was saved. */
export const parseLook = (saved: string | null): Look =>
  LOOKS.find((look) => look === saved) ?? 'purple';
