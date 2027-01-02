// The admin in the poster style (plan 2026-12-14-ops-poster-shell), behind the dashboard_poster
// switch: the frame's scenes, menu groups and top row, and the Overview's words, from the
// tipme-dashboard skill's reference/admin.html (OSC, ONAV, renderNav, SCREENS.ops) and SCREENS.md's
// route table. Relative imports only: node --test reads this file.
import type {
  MarketEntry,
  OpsAnnouncement,
  OpsAuditEntry,
  OpsChangelogList,
  OpsChangelogRow,
  OpsApproval,
  OpsFeatureSwitch,
  OpsMailProviderCard,
  OpsMailProviders,
  OpsMailRow,
  OpsBrmSummary,
  OpsBusinessRow,
  OpsCollectHeldRecipient,
  OpsGivingOrganisationRow,
  OpsGivingQueueRow,
  OpsPage,
  OpsReservation,
  OpsRole,
  OpsStaffPerson,
  OpsSearchResult,
  OpsSplitAccount,
} from '@tipme/contracts';
import { formatNaira } from './demo-amount.ts';
import { PERIODS, typeLabel } from './ops-email-words.ts';
import { CATEGORIES } from './ops-market-words.ts';
import {
  changelogNotes,
  changelogStamp,
  firstLine,
} from './changelog-words.ts';
import {
  announcementKind,
  announcementTo,
  stateWords,
} from './ops-announcement-words.ts';
import { CHANNELS } from './ops-visibility-words.ts';
import { switchApprovalWords } from './switch-approval-words.ts';
import { bpsToPercent } from './fee-percent.ts';
import { APPROVAL_STATUS_WORDS } from './ops-answers.ts';
import type { OpsMenuGroup, OpsMenuLink } from './ops-menu.ts';

export type OpsScene = 'ink' | 'purple' | 'lilac';

/**
 * The reference's OSC map on the real routes: one full-bleed scene per screen, rotating like the
 * landing page. A page the map leaves out (Audit log, Usernames, Giving) is the base scene.
 */
const SCENES: Record<string, OpsScene | null> = {
  '/ops': 'ink',
  '/ops/approvals': 'purple',
  '/ops/issues': 'lilac',
  '/ops/search': 'purple',
  '/ops/users': 'ink',
  '/ops/businesses': 'lilac',
  '/ops/pages': 'purple',
  '/ops/referrals': 'ink',
  '/ops/transactions': 'ink',
  '/ops/pro-price': 'purple',
  '/ops/plan-fees': 'ink',
  '/ops/plan-fees/waivers': 'lilac',
  '/ops/plan-fees/dollar-tips': 'purple',
  '/ops/collect': 'ink',
  '/ops/older-accounts': 'lilac',
  '/ops/split-accounts': 'purple',
  '/ops/switches': 'lilac',
  '/ops/providers': 'ink',
  '/ops/email': 'lilac',
  '/ops/visibility': 'purple',
  '/ops/market': 'ink',
  '/ops/changelog': 'lilac',
  '/ops/announcements': 'purple',
  '/ops/staff/people': 'ink',
  '/ops/staff/roles': 'purple',
  '/ops/staff': 'lilac',
  // Developers (public API step 10, boards O1–O4): the overview ink, key lookup purple, limits
  // lilac. Leak alerts (O4) and step 8's Apps (A7–A8) are on the base (cream) scene: null here, so
  // they don't take the overview's.
  '/ops/developers': 'ink',
  '/ops/developers/keys': 'purple',
  '/ops/developers/limits': 'lilac',
  '/ops/developers/alerts': null,
  '/ops/developers/apps': null,
  // Step 9: App fees (F8) is lilac like Limits; one app's earnings under it (F10) is on the base.
  '/ops/developers/app-fees': 'lilac',
  '/ops/developers/app-fees/': null,
  // Not in the map: Giving sits beside Businesses (lilac) in the People group, and its pages are
  // one menu entry's tabs, so all take one scene (plan 2026-12-14-ops-poster-giving).
  '/ops/giving': 'lilac',
};

/** The longest listed route that is this page or holds it (an issue sits under Issues). */
function longestMatch<T>(table: Record<string, T>, pathname: string): T | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path in table) return table[path] ?? null;
  // A key ending in "/" holds only the pages under it, not the page itself.
  const holder = Object.keys(table)
    .filter(
      (href) =>
        href !== '/ops' &&
        (href.endsWith('/')
          ? path.startsWith(href)
          : path.startsWith(`${href}/`)),
    )
    .sort((a, b) => b.length - a.length)[0];
  return holder ? (table[holder] ?? null) : null;
}

/** The page's scene, or null for the base (cream) scene. */
export function opsSceneFor(pathname: string): OpsScene | null {
  return longestMatch(SCENES, pathname);
}

/** SCREENS.md's admin groups, in its order; every route in today's menu belongs to one. */
export const OPS_POSTER_GROUPS = [
  'Now',
  'People',
  'Money',
  'Platform',
  'Record',
  'Staff',
] as const;
export type OpsPosterGroupName = (typeof OPS_POSTER_GROUPS)[number];

/**
 * Route → group, in SCREENS.md's order within each group. Giving and Giving Pro price are not in
 * its table (they arrived after it): Giving sits with People's other accounts, its price with Money.
 */
const GROUP_OF: [string, OpsPosterGroupName][] = [
  ['/ops', 'Now'],
  ['/ops/approvals', 'Now'],
  ['/ops/issues', 'Now'],
  ['/ops/search', 'Now'],
  ['/ops/users', 'People'],
  ['/ops/businesses', 'People'],
  ['/ops/giving', 'People'],
  ['/ops/pages', 'People'],
  ['/ops/usernames', 'People'],
  ['/ops/referrals', 'People'],
  ['/ops/transactions', 'Money'],
  ['/ops/pro-price', 'Money'],
  ['/ops/giving/pro-price', 'Money'],
  ['/ops/plan-fees', 'Money'],
  ['/ops/plan-fees/waivers', 'Money'],
  ['/ops/plan-fees/dollar-tips', 'Money'],
  ['/ops/collect', 'Money'],
  ['/ops/older-accounts', 'Money'],
  ['/ops/split-accounts', 'Money'],
  // Ops → Developers (public API step 8; step 10 adds more beside Apps).
  ['/ops/developers', 'Platform'],
  ['/ops/developers/apps', 'Platform'],
  ['/ops/switches', 'Platform'],
  ['/ops/providers', 'Platform'],
  ['/ops/email', 'Platform'],
  ['/ops/visibility', 'Platform'],
  ['/ops/market', 'Platform'],
  ['/ops/audit', 'Record'],
  ['/ops/changelog', 'Record'],
  ['/ops/announcements', 'Record'],
  ['/ops/staff/people', 'Staff'],
  ['/ops/staff/roles', 'Staff'],
  ['/ops/staff', 'Staff'],
];

export type OpsPosterGroup = {
  label: OpsPosterGroupName;
  links: OpsMenuLink[];
};

/**
 * Today's menu for this person (opsMenuGroups: permissions and switched-on features already
 * applied) regrouped as the reference's All screens sheet. Nothing is added or dropped: a link this
 * table does not know goes under Platform, so a new page is never lost from the menu.
 */
export function opsPosterGroups(
  groups: readonly OpsMenuGroup[],
): OpsPosterGroup[] {
  const links = groups.flatMap((group) => group.links);
  const order = (href: string) => {
    const at = GROUP_OF.findIndex(([route]) => route === href);
    return at === -1 ? GROUP_OF.length : at;
  };
  const groupOf = (href: string): OpsPosterGroupName =>
    GROUP_OF.find(([route]) => route === href)?.[1] ?? 'Platform';
  return OPS_POSTER_GROUPS.map((label) => ({
    label,
    links: links
      .filter((link) => groupOf(link.href) === label)
      .sort((a, b) => order(a.href) - order(b.href)),
  })).filter((group) => group.links.length > 0);
}

export type OpsPosterTab = OpsMenuLink & {
  /** Every route under which this tab is the current one. */
  covers: string[];
};

/**
 * The reference's top row (renderNav's T): Overview, Approvals, Issues, People, Money, Switches,
 * Audit log, those this person may open. Money opens the first Money page they may open and is
 * current on any of them.
 */
export function opsPosterTabs(
  groups: readonly OpsPosterGroup[],
): OpsPosterTab[] {
  const links = groups.flatMap((group) => group.links);
  const has = (href: string) => links.find((link) => link.href === href);
  const money = groups.find((group) => group.label === 'Money')?.links ?? [];
  const tabs: OpsPosterTab[] = [];
  const add = (href: string, label: string) => {
    if (has(href)) tabs.push({ href, label, covers: [href] });
  };
  add('/ops', 'Overview');
  add('/ops/approvals', 'Approvals');
  add('/ops/issues', 'Issues');
  add('/ops/users', 'People');
  const first = money[0];
  if (first)
    tabs.push({
      href: first.href,
      label: 'Money',
      covers: money.map((link) => link.href),
    });
  add('/ops/switches', 'Switches');
  add('/ops/audit', 'Audit log');
  return tabs;
}

/** Whether a tab is the open page's: its own routes, or a page under one of them. */
export function opsTabCurrent(tab: OpsPosterTab, pathname: string): boolean {
  return tab.covers.some((href) =>
    href === '/ops'
      ? pathname === '/ops'
      : pathname === href || pathname.startsWith(`${href}/`),
  );
}

/** The phone tab bar's places (renderNav's tabbar), each only if this person may open it. */
export function opsPhoneTabs(groups: readonly OpsPosterGroup[]): {
  issues: boolean;
  people: boolean;
} {
  const links = groups.flatMap((group) => group.links);
  return {
    issues: links.some((link) => link.href === '/ops/issues'),
    people: links.some((link) => link.href === '/ops/users'),
  };
}

/** Pages already drawn as posters; every other page keeps today's content, on a card. */
const REDESIGNED = new Set([
  '/ops',
  '/ops/approvals',
  '/ops/issues',
  '/ops/search',
  // The People group (plan 2026-12-14-ops-poster-people).
  '/ops/users',
  '/ops/businesses',
  '/ops/pages',
  '/ops/usernames',
  '/ops/referrals',
  // The Money group (plan 2026-12-14-ops-poster-money). You collect's sub-pages aren't drawn in
  // the reference: they keep today's content on the card.
  '/ops/transactions',
  '/ops/pro-price',
  '/ops/plan-fees',
  '/ops/plan-fees/waivers',
  '/ops/collect',
  '/ops/older-accounts',
  '/ops/split-accounts',
  // The Platform group (plan 2026-12-14-ops-poster-platform). The provider test confirm page
  // isn't drawn in the reference: it keeps today's content on the card.
  '/ops/switches',
  '/ops/providers',
  '/ops/email',
  '/ops/visibility',
  '/ops/market',
  // The Record group (plan 2026-12-14-ops-poster-record); a changelog entry's page is not drawn.
  '/ops/audit',
  '/ops/changelog',
  '/ops/announcements',
  // The Staff group (plan 2026-12-14-ops-poster-staff): Your access, Staff members and Roles.
  '/ops/staff',
  '/ops/staff/people',
  '/ops/staff/roles',
  // Giving (plan 2026-12-14-ops-poster-giving), not drawn in the reference: each page is built from
  // the nearest drawn screen. An organisation's page is drawn too (below).
  '/ops/giving',
  '/ops/giving/verifications',
  '/ops/giving/gifts',
  '/ops/giving/settings',
  '/ops/giving/fees',
  '/ops/giving/limits',
  '/ops/giving/pro-price',
]);

/** One organisation's page: drawn as Businesses' sheet is, as a page. */
const GIVING_ORGANISATION = /^\/ops\/giving\/organisations\/[^/]+$/;
/** One person's or business's money (board batch 54). */
const ONE_MONEY = /^\/ops\/(users|businesses)\/[^/]+\/money$/;

export function opsPosterRedesigned(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return (
    REDESIGNED.has(path) ||
    GIVING_ORGANISATION.test(path) ||
    ONE_MONEY.test(path)
  );
}

export type WithdrawalsWord = 'on' | 'off' | 'unknown';

/**
 * The Overview's poster head (SCREENS.ops): the giant answer to "are withdrawals on?", the sentence
 * under it with its one highlighted part, and the line saying what holding the word does. `waiting`
 * is how many requests wait for a second person (null when it could not be read).
 */
export function overviewHead(
  state: WithdrawalsWord,
  waiting: number | null,
): {
  word: string;
  label: string;
  say: { text: string; highlight: string };
  holdTip: string;
} {
  if (state === 'off')
    return {
      word: 'Off.',
      label: 'Withdrawals are off. Hold to switch them on.',
      say: {
        text: 'Nobody can withdraw. Tips still come in and are held safely.',
        highlight: 'Nobody can withdraw.',
      },
      holdTip: 'Hold the word to switch them back on',
    };
  if (state === 'unknown')
    // Today's words for a switch that could not be read: switching off is safe either way.
    return {
      word: 'Unknown.',
      label:
        'We couldn’t read whether withdrawals are on. Hold to switch them off.',
      say: {
        text: 'We couldn’t read the switch. Switching off is safe either way.',
        highlight: 'Switching off is safe either way.',
      },
      holdTip: 'Hold the word to switch off all withdrawals',
    };
  const say =
    waiting === null
      ? { text: 'Money is moving.', highlight: '' }
      : waiting === 0
        ? {
            text: 'Money is moving. Nothing is waiting for a second person.',
            highlight: 'Nothing',
          }
        : {
            text: `Money is moving. ${waiting} ${waiting === 1 ? 'action is' : 'actions are'} waiting for a second person.`,
            highlight: `${waiting} ${waiting === 1 ? 'action' : 'actions'}`,
          };
  return {
    word: 'On.',
    label: 'Withdrawals are on. Hold to switch them off.',
    say,
    holdTip: 'Hold the word to switch off all withdrawals',
  };
}

/** The confirm sheet's Why box, as today's withdrawals switch asks it. */
export function withdrawalsWhy(paused: boolean): {
  field: string;
  submit: string;
  stamp: 'ON' | 'OFF';
} {
  return paused
    ? {
        field:
          'Why is it safe to start again? Queued withdrawals start at once.',
        submit: 'Switch on',
        stamp: 'ON',
      }
    : {
        field: 'Why stop all withdrawals?',
        submit: 'Switch off',
        stamp: 'OFF',
      };
}

/**
 * A page-speed meter (the reference's .ometer): the bar's width in percent, with the budget marked
 * at 55%, and whether it is over. Null when there is no reading or no budget.
 */
export function vitalMeter(
  p75: number | null,
  budget: number | null,
): { width: number; over: boolean } | null {
  if (p75 === null || budget === null || budget <= 0) return null;
  return {
    width: Math.min(100, (p75 / budget) * 55),
    over: p75 > budget,
  };
}

/** A funnel bar's height in px (the reference's .ofun: 8 to 120, against the first step). */
export function funnelHeight(value: number, first: number): number {
  if (first <= 0) return 8;
  return Math.max(8, (value / first) * 120);
}

/** "18% of the step before", or nothing for the first step or an empty step before. */
export function funnelShare(value: number, before: number | null): string {
  if (before === null || before <= 0) return '';
  return `${Math.round((value / before) * 100)}% of the step before`;
}

/**
 * What the held word sends as `paused`. Today's switch offers only "Switch off" when its state
 * could not be read, so an unknown read always stops withdrawals and never starts them.
 */
export function withdrawalsPauses(state: WithdrawalsWord): boolean {
  return state !== 'off';
}

/** The slam's motion: still under reduced motion and in lite mode (the stamp itself still shows). */
export function slamMotion({
  reduced,
  lite,
}: {
  reduced: boolean;
  lite: boolean;
}): { shake: boolean; sparks: boolean } {
  const moves = !reduced && !lite;
  return { shake: moves, sparks: moves };
}

// ---- Batch 2 (plan 2026-12-14-ops-poster-now): Approvals, Issues and Search ----

/** The sentence under the poster head's giant thing, with its one highlighted part. */
export type PosterSay = { text: string; highlight: string };

/** SCREENS.approvals' sentence under "Waiting for a second person: N" (null: not read yet). */
export function approvalsHead(waiting: number | null): PosterSay | null {
  if (waiting === null) return null;
  return waiting === 0
    ? {
        text: 'Nothing is waiting. When nobody else can approve, an action runs at once and the log says so.',
        highlight: 'Nothing is waiting.',
      }
    : {
        text: 'Serious actions wait here until someone who holds the same permission decides.',
        highlight: 'the same permission',
      };
}

/** Who decided a request: "you" when it was your own and you closed it yourself, else who. */
export function decidedByWords(
  row: Pick<
    OpsApproval,
    'decidedBy' | 'decidedByHint' | 'mine' | 'requestedBy'
  >,
): string | null {
  return row.mine && row.decidedBy === row.requestedBy
    ? 'you'
    : row.decidedByHint;
}

/**
 * A decided request's Decision cell (the reference's "Approved by Ada"): who approved or declined
 * it when the answer names them, else today's status words. The poster says "Decline" where today's
 * page says "Reject" (the reference's word); the request and its audit record are the same.
 */
export function approvalDecision(
  row: Pick<
    OpsApproval,
    'status' | 'decidedBy' | 'decidedByHint' | 'mine' | 'requestedBy'
  >,
): string {
  const who = decidedByWords(row);
  if (row.status === 'approved' && who) return `Approved by ${who}`;
  if (row.status === 'rejected') return who ? `Declined by ${who}` : 'Declined';
  return APPROVAL_STATUS_WORDS[row.status] ?? row.status;
}

export type IssueSeverity = 'money' | 'account' | 'info';
export type IssueCounts = {
  money: string | null;
  account: string | null;
  info: string | null;
  /** Every open issue, or null when a kind could not be read. "51+" past a full page. */
  total: string | null;
  /** The total as a number when every kind fit on one page (for the count-up), else null. */
  exact: number | null;
};

/**
 * The open issues per kind, from one first-page read per kind (the inbox reads 50 at a time and
 * has no count): a full page says "50+", and a kind that could not be read leaves no total.
 */
export function issueCounts(
  open: Record<IssueSeverity, number | null>,
  limit: number,
): IssueCounts {
  const label = (n: number | null) =>
    n === null ? null : n >= limit ? `${limit}+` : String(n);
  const values = [open.money, open.account, open.info];
  const read = values.every((n) => n !== null);
  const sum = values.reduce<number>((a, n) => a + (n ?? 0), 0);
  const full = values.some((n) => n !== null && n >= limit);
  return {
    money: label(open.money),
    account: label(open.account),
    info: label(open.info),
    total: read ? (full ? `${sum}+` : String(sum)) : null,
    exact: read && !full ? sum : null,
  };
}

/** SCREENS.issues' sentence under "Open right now: N": money first (null until every kind is read). */
export function issuesHead(counts: IssueCounts): PosterSay | null {
  if (counts.total === null) return null;
  if (counts.total === '0')
    return { text: 'Nothing needs you.', highlight: 'Nothing needs you.' };
  if (counts.money === '0')
    return { text: 'Nothing about money.', highlight: 'Nothing about money.' };
  return {
    text: `${counts.money} about money. Those come first.`,
    highlight: `${counts.money} about money.`,
  };
}

/** A kind stamp filters the inbox; pressing the pressed one shows every kind (reference oik). */
export function issueKindToggle(current: string, kind: string): string {
  return current === kind ? '' : kind;
}

const KIND_WORDS: Record<string, string> = {
  money: 'Money',
  account: 'Account',
  info: 'Info',
};

/** The inbox card's title: the reference's "Everything open", or the kind, with today's Status. */
export function issuesCardTitle(status: string, severity: string): string {
  const kind = KIND_WORDS[severity];
  if (!kind)
    return status === 'open'
      ? 'Everything open'
      : status === 'resolved'
        ? 'Everything resolved'
        : 'Everything';
  return status === 'open'
    ? kind
    : status === 'resolved'
      ? `${kind} · resolved`
      : `${kind} · open and resolved`;
}

export type SearchRow = {
  key: string;
  kind: 'Page' | 'Tip' | 'Withdrawal' | 'Ledger entry';
  match: string;
  detail: string;
};

const tail = (id: string) => `…${id.slice(-4)}`;

/**
 * Admin search's answer as the reference's one table (SCREENS.find, osearch): Kind, Match (the
 * handle, or the end of the reference), Detail. Today's words: Pro/Free, Paused/Live/Not live, the
 * status as the server sends it. The key says which result a row's sheet shows.
 */
export function searchRows(
  result: OpsSearchResult | null,
  money: (minor: string) => string,
): SearchRow[] {
  if (!result) return [];
  const who = (handle: string | null) =>
    handle ? `@${handle}` : 'a deleted page';
  return [
    ...result.pages.map((p) => ({
      key: `page:${p.profileId}`,
      kind: 'Page' as const,
      match: `@${p.handle}`,
      detail: `${p.displayName} · ${p.plan === 'pro' ? 'Pro' : 'Free'} · ${
        p.suspended ? 'Paused' : p.pageState === 'live' ? 'Live' : 'Not live'
      }`,
    })),
    ...result.tips.map((t) => ({
      key: `tip:${t.tipId}`,
      kind: 'Tip' as const,
      match: tail(t.tipId),
      detail: `${money(t.grossMinor)} to ${who(t.handle)} · ${t.status.toLowerCase()}`,
    })),
    ...result.payouts.map((o) => ({
      key: `payout:${o.payoutId}`,
      kind: 'Withdrawal' as const,
      match: tail(o.payoutId),
      detail: `${money(o.amountMinor)} for ${who(o.handle)} · ${o.status.toLowerCase()}`,
    })),
    ...result.ledgerTransactions.map((l) => ({
      key: `ledger:${l.transactionId}`,
      kind: 'Ledger entry' as const,
      match: tail(l.transactionId),
      detail: l.operationType,
    })),
  ];
}

/** The results card's title (the reference's "3 results for “amaka”"). */
export function searchTitle(total: number, query: string): string {
  if (total === 0) return `Nothing found for “${query}”`;
  return `${total} ${total === 1 ? 'result' : 'results'} for “${query}”`;
}

/** The reference's seeded random (rr): the same rope every time for the same row and card. */
export function ropeSeed(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** How far a clipped card hangs below the rope (the reference's GRIP). */
const GRIP = 28;
/** The rope runs this far past the row on each side. */
const ROPE_OFF = 60;

export type RopeRow = {
  /** The rope behind the cards, in the row's own coordinates shifted by 60 px. */
  back: string;
  /** In front of each clip: the short piece of rope through its handle, then its wire. */
  clips: { through: string; wire: string }[];
  /** Each card's drop from the row's top, and its lean in degrees. */
  cards: { top: number; lean: number }[];
  /** Each row tucks up under what is above it. */
  marginTop: number;
};

/**
 * One rope of clipped paper (the reference's drawRopes, still): anchors at slightly different
 * heights, a sag from the cards' weight (bigger cards are heavier), each card one clip below the
 * rope and leaning a little with it. `x` is each card's centre in the row; `index` the row's seed
 * (the reference's data-r) and `i` each card's. No swing: the reference's pendulum is left out.
 */
export function ropeRow({
  index,
  width,
  phone,
  cards,
}: {
  index: number;
  width: number;
  phone: boolean;
  cards: { i: number; x: number; w: number; h: number }[];
}): RopeRow | null {
  if (cards.length === 0) return null;
  const L = width + ROPE_OFF * 2;
  const P = cards.map((c) => ({
    i: c.i,
    x: c.x + ROPE_OFF,
    w: (c.w * c.h) / 10000,
    y: 0,
  }));
  const yL = 10 + ropeSeed(index, 9) * (phone ? 18 : 34);
  const yR = 10 + ropeSeed(index, 10) * (phone ? 18 : 34);
  const RA = P.reduce((s, p) => s + (p.w * (L - p.x)) / L, 0);
  const M = (x: number) =>
    RA * x - P.reduce((s, p) => s + (p.x < x ? p.w * (x - p.x) : 0), 0);
  const maxM = Math.max(...P.map((p) => M(p.x)));
  const sagMax = (phone ? 22 : 40) * (0.75 + ropeSeed(index, 11) * 0.6);
  const H = maxM > 0 ? maxM / sagMax : 1;
  for (const p of P) p.y = yL + ((yR - yL) * p.x) / L + M(p.x) / H;
  const pts: [number, number][] = [
    [0, yL],
    ...P.map((p): [number, number] => [p.x, p.y]),
    [L, yR],
  ];
  const f = (n: number) => n.toFixed(1);
  let back = `M0 ${f(yL)}`;
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1]!;
    const [bx, by] = pts[k]!;
    const own = (bx - ax) * 0.018;
    back += ` Q${f((ax + bx) / 2)} ${f((ay + by) / 2 + own)} ${f(bx)} ${f(by)}`;
  }
  const clips: RopeRow['clips'] = [];
  const placed: RopeRow['cards'] = [];
  P.forEach((p, k) => {
    const prev = pts[k]!;
    const next = pts[k + 2]!;
    const sl = (p.y - prev[1]) / (p.x - prev[0]);
    const sr = (next[1] - p.y) / (next[0] - p.x);
    const { x, y } = p;
    clips.push({
      through: `M${f(x - 9)} ${f(y - 9 * sl)} L${f(x)} ${f(y)} L${f(x + 9)} ${f(y + 9 * sr)}`,
      wire: `M${f(x - 12)} ${f(y + 15)} L${f(x - 10)} ${f(y - 3)} Q${f(x - 10)} ${f(y - 7)} ${f(x - 6)} ${f(y - 7)} L${f(x + 6)} ${f(y - 7)} Q${f(x + 10)} ${f(y - 7)} ${f(x + 10)} ${f(y - 3)} L${f(x + 12)} ${f(y + 15)}`,
    });
    placed.push({
      top: y + GRIP,
      lean:
        ((Math.atan((sl + sr) / 2) * 180) / Math.PI) * 0.5 +
        (ropeSeed(p.i, 3) - 0.5) * 1.6,
    });
  });
  return {
    back,
    clips,
    cards: placed,
    // The reference's rows are seeded from 40, so every row, the first too, tucks up.
    marginTop: index
      ? -Math.round((phone ? 14 : 30) + ropeSeed(index, 2) * (phone ? 26 : 46))
      : 0,
  };
}

/** Today's words for a request nobody else can decide (app/ops/approvals), in full. */
export const NOBODY_ELSE = {
  title: 'Nobody else can decide this now',
  body: 'The other people who could have approved it have gone. Cancel it, then do it again: it will run straight away, and the log will say you acted alone.',
} as const;

/** Reads where only the newest answer counts: an older one landing late is dropped. */
export function createLatestReads() {
  let asked = 0;
  return {
    start: (): number => ++asked,
    land: (ticket: number): boolean => ticket === asked,
  };
}

/**
 * Whether an issue's reload says the outcome before it closed the issue: only the first reload
 * after `arm()` (an outcome) counts, and only open → resolved. A later reload that finds it
 * resolved (someone else closed it) never reads as this outcome's close.
 */
export function createCloseWatch() {
  let last: string | null = null;
  let armed = false;
  return {
    arm(): void {
      armed = true;
    },
    land(status: string): boolean {
      const closed = armed && last === 'open' && status === 'resolved';
      armed = false;
      last = status;
      return closed;
    },
  };
}

// ---- The People group (plan 2026-12-14-ops-poster-people) ----------------------------------------

export type OpsTagTone = 'ok' | 'warn' | 'bad' | 'p' | 'plain';

/** The reference's otg colours; a word it leaves out is a plain tag. */
const TAG_TONES: Record<string, OpsTagTone> = {
  Open: 'warn',
  Money: 'bad',
  Account: 'p',
  Live: 'ok',
  Suspended: 'bad',
  Pro: 'p',
  'Set up': 'ok',
  'Not set up': 'warn',
  Verified: 'ok',
  Waiting: 'warn',
  Active: 'ok',
  Sent: 'ok',
  Failed: 'bad',
  Published: 'ok',
};

export function opsTagTone(word: string): OpsTagTone {
  return TAG_TONES[word] ?? 'plain';
}

export function opsTagClass(word: string): string {
  return `ops-tag ops-${opsTagTone(word)}`;
}

/** People's sentence: how many pages are live, only when that was read. */
export function peopleSay(livePages: number | null): PosterSay {
  const rest = 'Contacts stay hidden until you give a reason.';
  if (livePages === null) return { text: rest, highlight: '' };
  const live =
    livePages === 1 ? '1 page is live.' : `${livePages} pages are live.`;
  return { text: `${live} ${rest}`, highlight: live };
}

/**
 * Live pages from the Overview's health read. Its answer is a metrics envelope, so the count is
 * under `metrics`; any other shape is unknown (null), never zero.
 */
export function livePagesOf(answer: unknown): number | null {
  const metrics = (
    answer as { metrics?: { recipients?: { livePages?: unknown } } } | null
  )?.metrics;
  const live = metrics?.recipients?.livePages;
  return typeof live === 'number' ? live : null;
}

/** A giant count: "—" before it is read, "200+" when more match than were sent. */
export function listCount(n: number | null, more = false): string {
  if (n === null) return '—';
  return `${n}${more ? '+' : ''}`;
}

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Lagos',
});

/** "3 Dec", the Lagos day, as the reference's tables write dates. */
export function shortDay(iso: string): string {
  return SHORT_DAY.format(new Date(iso));
}

/** Today's filter words for a business's status (OPS_BUSINESS_FILTERS). */
const BUSINESS_STATUS_TAGS: Record<OpsBusinessRow['status'], string> = {
  pending: 'Waiting',
  verified: 'Verified',
  suspended: 'Paused',
};

/** One business as the reference's table: Business, Address on TipMe, Locations, Status, Applied. */
export function businessRow(
  row: Pick<
    OpsBusinessRow,
    'name' | 'slug' | 'status' | 'createdAt' | 'locations'
  >,
) {
  return {
    name: row.name,
    address: `/b/${row.slug}`,
    locations: String(row.locations),
    status: BUSINESS_STATUS_TAGS[row.status],
    applied: shortDay(row.createdAt),
  };
}

/**
 * Pages' sentence, with the smallest tip from the fee policy. Staff change only a page's plan
 * here, so it doesn't promise amounts or a minimum as the reference does.
 */
export function pagesSay(minimum: string): PosterSay {
  const never = `Never below ${minimum}.`;
  return {
    text: `Find a page to change its plan. ${never}`,
    highlight: never,
  };
}

const PAGE_STATE_WORDS: Record<OpsPage['pageState'], string> = {
  live: 'Live',
  not_live: 'Not live',
  deleted: 'Deleted',
};

/** A found page's tags, in today's Pages words. */
export function pageTags(
  page: Pick<OpsPage, 'pageState' | 'suspended'>,
): string[] {
  return [
    PAGE_STATE_WORDS[page.pageState],
    ...(page.suspended ? ['Paused by TipMe'] : []),
  ];
}

/** One reserved name as the reference's table: Name, Why, Added by, When. */
export function reservedRow(row: OpsReservation) {
  return {
    name: `@${row.name}`,
    why: row.reason,
    by: row.reservedBy ?? 'TipMe',
    when: shortDay(row.reservedAt),
  };
}

/** One BRM's counts, today's four stages. */
export function brmRow(row: OpsBrmSummary) {
  return {
    name: row.displayName,
    signedUp: String(row.counts.signedUp),
    pageLive: String(row.counts.pageLive),
    firstTip: String(row.counts.firstTip),
    qualified: String(row.counts.qualified),
  };
}

// ---- The Money group (plan 2026-12-14-ops-poster-money) -------------------------------------------

/**
 * The head's amount (reference .lbig with its .cur): `formatNaira` split so the ₦ sign can be
 * styled apart from the grouped digits. Minor units in, nothing rounded.
 */
export function giantNaira(minor: string | bigint): {
  minus: string;
  digits: string;
} {
  const text = formatNaira(minor);
  const at = text.indexOf('₦');
  return { minus: text.slice(0, at), digits: text.slice(at + 1) };
}

/** Fees' giant answer: "5% Free 3% Pro", each fee as staff read it (bpsToPercent). */
export function feeHead(
  freeBps: number,
  proBps: number,
): { value: string; unit: 'Free' | 'Pro' }[] {
  return [
    { value: bpsToPercent(freeBps), unit: 'Free' },
    { value: bpsToPercent(proBps), unit: 'Pro' },
  ];
}

/** The reference's example tip: ₦10,000, in kobo. */
export const FEE_EXAMPLE_MINOR = '1000000';

/**
 * What a ₦10,000 tip comes to at a plan fee (reference "What a ₦10,000 tip looks like"): TipMe
 * keeps the fee, payment processing included, and the recipient gets the rest. In BigInt kobo;
 * ₦10,000 × any whole basis point is a whole kobo, so nothing is rounded.
 */
export function feeExample(bps: number): {
  keepsMinor: string;
  getsMinor: string;
} {
  const tip = BigInt(FEE_EXAMPLE_MINOR);
  const keeps = (tip * BigInt(bps)) / BigInt(10000);
  return { keepsMinor: String(keeps), getsMinor: String(tip - keeps) };
}

/**
 * One held recipient as the reference's table (Recipient, Held, Since, State). State is every
 * badge today's Held page shows, in its order: verified or not, a name being checked, a pause.
 */
export function heldRow(row: OpsCollectHeldRecipient): {
  recipient: string;
  heldMinor: string;
  since: string;
  states: { label: string; tone: OpsTagTone }[];
} {
  const states: { label: string; tone: OpsTagTone }[] = [
    row.verified
      ? { label: 'Verified', tone: 'ok' }
      : { label: 'Not verified', tone: 'warn' },
  ];
  if (row.nameRecheckSince)
    states.push({ label: 'Name being checked', tone: 'warn' });
  if (row.pausedReason) states.push({ label: 'Paused', tone: 'bad' });
  return {
    recipient: row.handle ? `@${row.handle}` : 'No page',
    heldMinor: row.heldMinor,
    since: row.oldestTipAt ? shortDay(row.oldestTipAt) : '—',
    states,
  };
}

/**
 * Payment providers as the reference writes them, "Partner A", "Partner B"…, never by name. A
 * letter once given never changes: `given` is the map so far (Show more, a read again), and only
 * providers new to it take the next letters, in the order of their ids. Returns `given` itself
 * when nothing is new.
 */
export function partnerLetters(
  items: readonly Pick<OpsSplitAccount, 'providers'>[],
  given: ReadonlyMap<string, string> = new Map(),
): ReadonlyMap<string, string> {
  const fresh = [
    ...new Set(items.flatMap((item) => item.providers.map((p) => p.provider))),
  ]
    .filter((id) => !given.has(id))
    .sort();
  if (fresh.length === 0) return given;
  return new Map([
    ...given,
    ...fresh.map(
      (id, i) =>
        [id, `Partner ${String.fromCharCode(65 + given.size + i)}`] as const,
    ),
  ]);
}

/** One split account as the reference's table: who, the ledger, and what is queued per partner. */
export function splitRow(
  item: Pick<OpsSplitAccount, 'owner' | 'ledgerMinor' | 'providers'>,
  letters: ReadonlyMap<string, string>,
): {
  who: string;
  business: boolean;
  ledgerMinor: string;
  queued: (string | null)[];
} {
  const business = Boolean(item.owner.businessId);
  const who = item.owner.handle
    ? `${business ? '' : '@'}${item.owner.handle}`
    : business
      ? 'A business'
      : 'No page';
  return {
    who,
    business,
    ledgerMinor: item.ledgerMinor,
    queued: [...letters.keys()].map(
      (id) =>
        item.providers.find((p) => p.provider === id)?.queuedMinor ?? null,
    ),
  };
}

// ---- The Platform group (plan 2026-12-14-ops-poster-platform) -------------------------------------

/** Switches' giant answer (SCREENS.switches): how many are on, of how many; "—" before the read. */
export function switchesOn(
  switches: readonly Pick<OpsFeatureSwitch, 'on'>[] | null,
): { on: string; total: number | null } {
  if (!switches) return { on: '—', total: null };
  return {
    on: String(switches.filter((item) => item.on).length),
    total: switches.length,
  };
}

/**
 * What holding a switch asks for (reference OHOLD.switch), in today's words: the other state, the
 * Why box's label and the button that sends it. Nothing built behind a switch: it can only ever be
 * turned off (today's page and the API refuse "on"). The stamp says what the answer was: the new
 * state when done (a lone admin's money change too), SENT FOR APPROVAL when it waits. The button
 * and hint are today's Switches page's (switchApprovalWords): live payments turns off at once.
 */
export function switchHold(
  item: Pick<
    OpsFeatureSwitch,
    'label' | 'on' | 'money' | 'notBuilt' | 'closesAlone'
  > &
    Partial<Pick<OpsFeatureSwitch, 'secondPerson'>>,
): {
  to: boolean;
  canHold: boolean;
  field: string;
  submit: string;
  hint: string | null;
  stamp: (answer: 'done' | 'waiting') => string;
} {
  const to = !item.on;
  const words = to ? 'on' : 'off';
  const approval = switchApprovalWords(item, to);
  return {
    to,
    canHold: !(item.notBuilt && to),
    field: `Why turn ${item.label} ${words}?`,
    submit: approval.submit,
    hint: approval.hint,
    stamp: (answer) =>
      answer === 'waiting' ? 'SENT FOR APPROVAL' : to ? 'ON' : 'OFF',
  };
}

/**
 * Providers' head (OT.providers): the giant word is where new mail goes now, by today's label, and
 * the sentence says what failover really does on this copy, never "automatic" when it isn't.
 */
export function providersHead(
  data: Pick<OpsMailProviders, 'providers' | 'failover'>,
): { word: string; say: PosterSay } {
  const live = data.failover.live;
  const label = data.providers.find((p) => p.name === live)?.label ?? live;
  const failover = !data.failover.configured
    ? 'Failover is off on this copy.'
    : data.failover.fixed
      ? 'Failover is fixed: nothing switches by itself.'
      : 'Failover is automatic.';
  return {
    word: `${label}.`,
    say: {
      text: `A provider must pass a test before it can become active. ${failover}`,
      highlight: 'pass a test',
    },
  };
}

const LAGOS_WHEN = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Africa/Lagos',
});

const TEST_WORDS: Record<
  NonNullable<OpsMailProviderCard['lastTest']>['status'],
  string
> = {
  pending: 'Waiting',
  confirmed: 'Confirmed',
  failed: 'Failed',
  expired: 'Expired',
};

/** One email provider as the reference's table: Provider, State, Last test, Sent (last 24 hours). */
export function providerRow(
  card: Pick<
    OpsMailProviderCard,
    'label' | 'active' | 'health' | 'lastTest' | 'last24h'
  >,
): { provider: string; state: string; lastTest: string; sent: string } {
  const state = card.active
    ? 'Active'
    : card.health?.state === 'resting'
      ? 'Resting'
      : card.health?.state === 'trial'
        ? 'On trial'
        : 'Standby';
  const test = card.lastTest;
  const lastTest = test
    ? `${TEST_WORDS[test.status]} · ${LAGOS_WHEN.format(new Date(test.confirmedAt ?? test.startedAt))}`
    : 'Not tested yet';
  return {
    provider: card.label,
    state,
    lastTest,
    sent: String(card.last24h.sent),
  };
}

/** Email's voice line, for the chosen period ("Sent this month:"). */
export function emailHi(period: string): string {
  const label = PERIODS[period]?.label;
  return label ? `Sent ${label.toLowerCase()}:` : 'Sent:';
}

/** One email as the reference's table: To, Kind, State, in today's words. */
export function mailRow(row: Pick<OpsMailRow, 'toHint' | 'type' | 'status'>): {
  to: string;
  kind: string;
  state: string;
} {
  return {
    to: row.toHint,
    kind: typeLabel(row.type),
    state: typeLabel(row.status),
  };
}

/**
 * Email's tape: each kind of email in the list once, in its order. Never the masked address the
 * reference's tape scrolls: who an email went to stays in the table and its sheet.
 */
export function emailTape(
  rows: readonly Pick<OpsMailRow, 'type'>[],
): { id: string; content: string }[] {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (seen.has(row.type)) return [];
    seen.add(row.type);
    return [{ id: row.type, content: typeLabel(row.type) }];
  });
}

/** Visibility's chip: the window today's read covers. */
export function visibilityChip(days: number): string {
  return `Visibility · ${days} days`;
}

const GROUPED = new Intl.NumberFormat('en');

/** How visitors arrive, as the reference's table: Came from, Visits, Share of all visits. */
export function channelRows(
  byChannel: readonly { channel: string; visits: number }[],
  visits: number,
): { key: string; from: string; visits: string; share: string }[] {
  return byChannel.map((row) => ({
    key: row.channel,
    from: CHANNELS[row.channel] ?? row.channel,
    visits: GROUPED.format(row.visits),
    share: visits === 0 ? '—' : `${Math.round((row.visits / visits) * 100)}%`,
  }));
}

/** One observation as the reference's table: what was observed, its value, category and day. */
export function marketRow(
  entry: Pick<
    MarketEntry,
    'name' | 'metric' | 'value' | 'text' | 'category' | 'observedOn'
  >,
): { observed: string; value: string; category: string; when: string } {
  return {
    observed: `${entry.name} · ${entry.metric}`,
    value: entry.value !== null ? String(entry.value) : (entry.text ?? '—'),
    category: CATEGORIES[entry.category],
    when: shortDay(`${entry.observedOn}T12:00:00Z`),
  };
}

// ---- The Record group (plan 2026-12-14-ops-poster-record) ----------------------------------------

/** One audit entry's Who and What, in today's words (app/ops/audit): ids as their last six only. */
export function auditRow(
  entry: Pick<OpsAuditEntry, 'staffUserId' | 'subjectType' | 'subjectId'>,
): { who: string; what: string } {
  return {
    who: entry.staffUserId ? `Staff …${entry.staffUserId.slice(-6)}` : 'System',
    what: entry.subjectType
      ? `${entry.subjectType} …${(entry.subjectId ?? '').slice(-6)}`
      : '—',
  };
}

/**
 * The Audit log's tape (reference: "<b>Did</b> What"): each entry's action and the kind of thing it
 * was done to. Never an id, a person or a reason: those stay in the table and its sheet.
 */
export function auditTape(
  rows: readonly Pick<OpsAuditEntry, 'seq' | 'action' | 'subjectType'>[],
): { id: string; did: string; what: string }[] {
  return rows.map((row) => ({
    id: String(row.seq),
    did: row.action,
    what: row.subjectType ?? '',
  }));
}

/** Who reads an entry, as today's entry page words it; staff only is the reference's dash. */
const CHANGELOG_AUDIENCE: Record<string, string> = {
  everyone: 'Everyone',
  pro: 'Pro pages',
  early_access: 'Pro pages with early access',
};

/**
 * One changelog entry as the reference's table: Change (today's list line, the staff text's first
 * line), For users (who sees it: the list read carries no user text), State (today's stamp; Live is
 * the reference's Published, the good tone), Merged, and today's notes.
 */
export function changelogRow(
  row: Pick<
    OpsChangelogRow,
    | 'staffText'
    | 'audience'
    | 'state'
    | 'stagingAt'
    | 'liveAt'
    | 'mergedAt'
    | 'unapprovedEdit'
    | 'waitingRequestId'
    | 'editedSinceAsking'
    | 'forDevelopers'
  >,
): {
  change: string;
  forUsers: string;
  /** Public API step 13: on the developer docs too (board W1's Docs tag). */
  docs: boolean;
  state: string;
  tone: OpsTagTone;
  merged: string;
  notes: string[];
} {
  return {
    change: firstLine(row.staffText),
    forUsers: CHANGELOG_AUDIENCE[row.audience] ?? '—',
    docs: row.forDevelopers === true,
    state: changelogStamp(row),
    tone: row.state === 'live' ? 'ok' : 'plain',
    merged: shortDay(row.mergedAt),
    notes: changelogNotes(row),
  };
}

/** The Changelog's giant count: today's Drafts read, "50+" past its first page. */
export function draftsCount(list: OpsChangelogList | null): string {
  if (!list) return '—';
  return listCount(list.rows.length, list.nextBefore !== null);
}

const ANNOUNCEMENT_TONES: Record<OpsAnnouncement['state'], OpsTagTone> = {
  draft: 'plain',
  waiting: 'warn',
  sending: 'p',
  sent: 'ok',
  cancelled: 'plain',
};

/**
 * One announcement as the reference's table: Subject, To (a service notice goes to everyone),
 * State in today's words and its tone, When (the day sending started; — before).
 */
export function announcementRow(
  row: Pick<
    OpsAnnouncement,
    | 'subject'
    | 'kind'
    | 'audience'
    | 'state'
    | 'queuedCount'
    | 'recipientCount'
    | 'sendStartedAt'
  >,
  paused: boolean,
): {
  subject: string;
  kind: string;
  to: string;
  state: string;
  tone: OpsTagTone;
  when: string;
} {
  return {
    subject: row.subject,
    kind: announcementKind(row.kind),
    to: announcementTo(row),
    state: stateWords(row, paused),
    tone: ANNOUNCEMENT_TONES[row.state],
    when: row.sendStartedAt ? shortDay(row.sendStartedAt) : '—',
  };
}

/**
 * Announcements' giant count ("One email to 78"): who the newest announcement goes to, counted now
 * for a draft, or at approval once sending started. "—" with none, or none counted.
 */
export function announcementsBig(
  rows:
    readonly Pick<OpsAnnouncement, 'audienceCount' | 'recipientCount'>[] | null,
): string {
  const newest = rows?.[0];
  const n = newest ? (newest.recipientCount ?? newest.audienceCount) : null;
  return n === null || n === undefined ? '—' : n.toLocaleString('en-NG');
}

/**
 * Whether the announcement the sheet has open (kept in step with each read of the list) is no
 * longer the one held, as it was when held: another one, gone, another state or revision, or the
 * read failed. The confirm then closes rather than ask about a stale one. A draft saved a moment
 * ago and not yet in the list is still the open one, so it is not stale.
 */
export function announcementAskStale(
  held: Pick<OpsAnnouncement, 'id' | 'state' | 'revision'>,
  failed: boolean,
  open: Pick<OpsAnnouncement, 'id' | 'state' | 'revision'> | null,
): boolean {
  return (
    failed ||
    !open ||
    open.id !== held.id ||
    open.state !== held.state ||
    open.revision !== held.revision
  );
}

// ---- The Staff group (plan 2026-12-14-ops-poster-staff) ------------------------------------------

/** Today's badge for where a person's set-up stands (app/ops/staff/people). */
function staffState(
  person: Pick<OpsStaffPerson, 'enrolled' | 'invitation'>,
): string {
  if (person.enrolled) return 'Set up';
  return person.invitation?.linkOpen ? 'Invited' : 'Invitation expired';
}

/**
 * One person as the reference's table (OT.staff): Name (today's words when there is no email),
 * Role, Additions, Removals, today's state and its otg tone, and On staff since (no read has the
 * reference's Last seen).
 */
export function staffRow(
  person: Pick<
    OpsStaffPerson,
    | 'email'
    | 'roleName'
    | 'additions'
    | 'removals'
    | 'enrolled'
    | 'invitation'
    | 'grantedAt'
  >,
): {
  name: string;
  role: string;
  additions: string[];
  removals: string[];
  state: string;
  tone: OpsTagTone;
  since: string;
} {
  const state = staffState(person);
  return {
    name: person.email ?? 'No email on the account',
    role: person.roleName,
    additions: person.additions,
    removals: person.removals,
    state,
    tone: opsTagTone(state),
    since: shortDay(person.grantedAt),
  };
}

/** Staff's tape: how many hold each role, in the list's order. Never an address. */
export function staffTape(
  people: readonly Pick<OpsStaffPerson, 'roleId' | 'roleName'>[],
): { id: string; count: number; role: string }[] {
  const roles = new Map<string, { id: string; count: number; role: string }>();
  for (const person of people) {
    const held = roles.get(person.roleId);
    if (held) held.count += 1;
    else
      roles.set(person.roleId, {
        id: person.roleId,
        count: 1,
        role: person.roleName,
      });
  }
  return [...roles.values()];
}

/**
 * The reference's "Who can do what" (SCREENS.roles): every permission, alphabetical as the
 * reference lists them, by every role in today's order. Each box is locked by today's rules: a
 * built-in role can't be edited (as the reference's Owner column), and, as today's
 * PermissionPicker, nobody ticks a permission they don't hold (`held`), while taking one off is
 * always allowed.
 */
export function rolesMatrix(
  roles: readonly Pick<OpsRole, 'id' | 'name' | 'system' | 'permissions'>[],
  permissions: readonly string[],
  held: readonly string[],
): {
  roles: { id: string; name: string; editable: boolean }[];
  rows: { permission: string; ticked: boolean[]; locked: boolean[] }[];
} {
  return {
    roles: roles.map((role) => ({
      id: role.id,
      name: role.name,
      editable: !role.system,
    })),
    rows: [...permissions].sort().map((permission) => {
      const ticked = roles.map((role) => role.permissions.includes(permission));
      return {
        permission,
        ticked,
        locked: roles.map(
          (role, j) =>
            role.system || (!ticked[j] && !held.includes(permission)),
        ),
      };
    }),
  };
}

/** A role's ticks with one permission changed: where today's editor starts after a matrix tick. */
export function matrixTicked(
  role: Pick<OpsRole, 'permissions'>,
  permission: string,
  on: boolean,
): string[] {
  const has = role.permissions.includes(permission);
  if (on === has) return [...role.permissions];
  return on
    ? [...role.permissions, permission]
    : role.permissions.filter((p) => p !== permission);
}

/**
 * Your access's giant word (OT.access): "Owner." as the reference, another role by its id as
 * today's page names it. The reference's sentence is about owners, so it is said for them only.
 */
export function accessHead(role: string): {
  word: string;
  say: PosterSay | null;
} {
  if (role === 'owner')
    return {
      word: 'Owner.',
      say: {
        text: 'You can do everything. Serious actions still wait for a second person.',
        highlight: 'everything',
      },
    };
  return { word: `${role}.`, say: null };
}

/** Your access's table: each permission you hold and what it lets you do, alphabetical. */
export function accessRows(
  permissions: readonly string[],
  describe: (permission: string) => string,
): { permission: string; does: string }[] {
  return [...permissions]
    .sort()
    .map((permission) => ({ permission, does: describe(permission) }));
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * Whether the latest read no longer shows the person as they were when held: gone, another role,
 * set up or not, other access, or the read failed. The confirm then closes rather than act on a
 * stale person.
 */
export function staffAskStale(
  held: Pick<OpsStaffPerson, 'userId' | 'roleId' | 'enrolled' | 'permissions'>,
  failed: boolean,
  people:
    | readonly Pick<
        OpsStaffPerson,
        'userId' | 'roleId' | 'enrolled' | 'permissions'
      >[]
    | null,
): boolean {
  const live = people?.find((person) => person.userId === held.userId);
  return (
    failed ||
    !live ||
    live.roleId !== held.roleId ||
    live.enrolled !== held.enrolled ||
    !sameList(live.permissions, held.permissions)
  );
}

/** As staffAskStale, for a role: gone, held by someone now, other permissions, or a failed read. */
export function roleAskStale(
  held: Pick<OpsRole, 'id' | 'people' | 'permissions'>,
  failed: boolean,
  roles: readonly Pick<OpsRole, 'id' | 'people' | 'permissions'>[] | null,
): boolean {
  const live = roles?.find((role) => role.id === held.id);
  return (
    failed ||
    !live ||
    live.people !== held.people ||
    !sameList(live.permissions, held.permissions)
  );
}

// ---- Giving (plan 2026-12-14-ops-poster-giving) --------------------------------------------------

/** Today's list filter words for an organisation's status (OPS_GIVING_FILTERS). */
const GIVING_STATUS_TAGS: Record<OpsGivingOrganisationRow['status'], string> = {
  pending: 'Waiting',
  verified: 'Verified',
  suspended: 'Paused',
};

/** An organisation's status as the table's tag: today's filter word. */
export function givingStatusTag(
  status: OpsGivingOrganisationRow['status'],
): string {
  return GIVING_STATUS_TAGS[status];
}

/** One organisation as the table writes it: Organisation, Address on TipMe, Plan, Status, Since. */
export function givingOrgRow(
  row: Pick<
    OpsGivingOrganisationRow,
    'name' | 'slug' | 'status' | 'plan' | 'createdAt'
  >,
) {
  return {
    name: row.name,
    address: `/give/${row.slug}`,
    plan: row.plan === 'pro' ? 'Giving Pro' : 'Free',
    status: GIVING_STATUS_TAGS[row.status],
    since: shortDay(row.createdAt),
  };
}

/** An organisation page's giant word: its filter word, said as an answer. */
export function givingStatusWord(
  status: OpsGivingOrganisationRow['status'],
): string {
  return `${givingStatusTag(status)}.`;
}

/** The queue's voice line: the filter's own words (OPS_GIVING_QUEUE_FILTERS). */
export function givingQueueHi(filter: OpsGivingQueueRow['state']): string {
  return filter === 'submitted'
    ? 'Sent, waiting for staff:'
    : 'Waiting on the organisation:';
}

/**
 * The Giving landing's head: the organisations sent and waiting for staff (today's `waiting`, the
 * same as Verifications' "Sent, waiting for staff"), in that page's own words. Today's
 * `pending` also counts those that haven't sent their details, so it is a stamp, not the giant.
 */
export function givingLandingHead(overview: { waiting: number } | null): {
  hi: string;
  count: number | null;
} {
  return { hi: givingQueueHi('submitted'), count: overview?.waiting ?? null };
}

/**
 * The queue row whose sheet is open: none once the list failed to read (no Verify live against
 * it), unless a send is in flight, whose answer is said in that sheet.
 */
export function givingQueueOpened<Row extends { verificationId: string }>({
  rows,
  openedId,
  failed,
  busy,
}: {
  rows: readonly Row[] | null;
  openedId: string | null;
  failed: boolean;
  busy: boolean;
}): Row | null {
  if (failed && !busy) return null;
  return rows?.find((row) => row.verificationId === openedId) ?? null;
}

/** One queue row: Organisation, Address on TipMe, Sent (the Lagos day). */
export function givingQueueRow(
  row: Pick<OpsGivingQueueRow, 'name' | 'slug' | 'submittedAt'>,
) {
  return {
    name: row.name,
    address: `/give/${row.slug}`,
    sent: row.submittedAt ? shortDay(row.submittedAt) : '—',
  };
}

/**
 * Whether the queue's latest read no longer shows the held row as it was: gone, sent back, changed
 * here, or the read failed. The verify confirm then closes rather than act on a stale row.
 */
export function verifyAskStale(
  held: Pick<OpsGivingQueueRow, 'verificationId' | 'state'>,
  failed: boolean,
  rows:
    | readonly (Pick<OpsGivingQueueRow, 'verificationId' | 'state'> & {
        changed?: unknown;
      })[]
    | null,
): boolean {
  const live = rows?.find((row) => row.verificationId === held.verificationId);
  return (
    failed || !live || live.changed !== undefined || live.state !== held.state
  );
}

/** As verifyAskStale, for an organisation's page: another status or verification, or a failed read. */
export function orgAskStale(
  held: { status: string; state: string },
  failed: boolean,
  org: { status: string; verification: { state: string } | null } | null,
): boolean {
  return (
    failed ||
    !org ||
    org.status !== held.status ||
    (org.verification?.state ?? 'not_started') !== held.state
  );
}
