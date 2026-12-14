// The admin in the poster style (plan 2026-12-14-ops-poster-shell), behind the dashboard_poster
// switch: the frame's scenes, menu groups and top row, and the Overview's words, from the
// tipme-dashboard skill's reference/admin.html (OSC, ONAV, renderNav, SCREENS.ops) and SCREENS.md's
// route table. Relative imports only: node --test reads this file.
import type { OpsMenuGroup, OpsMenuLink } from './ops-menu.ts';

export type OpsScene = 'ink' | 'purple' | 'lilac';

/**
 * The reference's OSC map on the real routes: one full-bleed scene per screen, rotating like the
 * landing page. A page the map leaves out (Audit log, Usernames, Giving) is the base scene.
 */
const SCENES: Record<string, OpsScene> = {
  '/ops': 'ink',
  '/ops/approvals': 'purple',
  '/ops/issues': 'lilac',
  '/ops/search': 'purple',
  '/ops/users': 'ink',
  '/ops/businesses': 'lilac',
  '/ops/pages': 'purple',
  '/ops/referrals': 'ink',
  '/ops/pro-price': 'purple',
  '/ops/plan-fees': 'ink',
  '/ops/plan-fees/waivers': 'lilac',
  '/ops/collect': 'ink',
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
};

/** The longest listed route that is this page or holds it (an issue sits under Issues). */
function longestMatch<T>(table: Record<string, T>, pathname: string): T | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path in table) return table[path] ?? null;
  const holder = Object.keys(table)
    .filter((href) => href !== '/ops' && path.startsWith(`${href}/`))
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
  ['/ops/pro-price', 'Money'],
  ['/ops/giving/pro-price', 'Money'],
  ['/ops/plan-fees', 'Money'],
  ['/ops/plan-fees/waivers', 'Money'],
  ['/ops/collect', 'Money'],
  ['/ops/split-accounts', 'Money'],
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
const REDESIGNED = new Set(['/ops']);

export function opsPosterRedesigned(pathname: string): boolean {
  return REDESIGNED.has(pathname.replace(/\/+$/, '') || '/');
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
