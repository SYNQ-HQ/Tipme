// The admin in the redesigned dashboard's look (owner, 27 Dec 2026), behind the ops_redesign switch:
// its choices and words as pure functions. Relative imports only: node --test reads this file.
import { opsMenuCurrent, type OpsMenuLink } from './ops-menu.ts';
import {
  opsPosterTabs,
  opsTabCurrent,
  type OpsPosterGroup,
  type OpsPosterTab,
} from './ops-poster.ts';

/** Whether it is switched on, from the API's public /health/release. Anything unreadable is off. */
export function opsRedesignOn(release: unknown): boolean {
  return (
    typeof release === 'object' &&
    release !== null &&
    (release as { opsRedesign?: unknown }).opsRedesign === true
  );
}

/**
 * One browser's cookie for tests, apart from the dashboard's own so a test that draws the dashboard
 * leaves the admin alone. It does nothing without the web server's test setting (redesignPreview).
 */
export const OPS_REDESIGN_COOKIE = 'tm-redesign-ops';

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Today's words for a control that is held, for one that is pressed: nothing is held in this look
 * (each serious button opens "Are you sure?", or the sheet that asks why).
 */
export function calmWords(text: string): string {
  return text
    .replace(/ Hold a switch to flip it\./, '')
    .replace(/^Hold the word to (.+)$/, (_, act: string) => capital(act))
    .replace(/^Hold to (.+)$/, (_, act: string) => capital(act))
    .replace(/ Hold to turn /, ' Press to turn ')
    .replace(/ Hold to (.+)\.$/, (_, act: string) => ` ${capital(act)}?`);
}

/**
 * What a page's chip says that its title doesn't: the chip repeats the title, sometimes with one
 * more fact after a dot ("Switches · needs a fresh code").
 */
export function chipNote(chip: string, title: string): string | null {
  const rest = chip
    .split(' · ')
    .slice(1)
    .filter((part) => part !== title);
  return rest.length ? capital(rest.join(' · ')) : null;
}

export type OpsGroupPages = {
  label: string;
  links: (OpsMenuLink & { current: boolean })[];
};

/** The poster's top row, with Search after Issues for whoever may search. */
export function opsRedesignTabs(
  groups: readonly OpsPosterGroup[],
): OpsPosterTab[] {
  const tabs = opsPosterTabs(groups);
  const search = groups
    .flatMap((group) => group.links)
    .find((link) => link.href === '/ops/search');
  if (!search) return tabs;
  const after = tabs.findLastIndex((tab) =>
    ['/ops', '/ops/approvals', '/ops/issues'].includes(tab.href),
  );
  return tabs.toSpliced(after + 1, 0, {
    href: search.href,
    label: 'Search',
    covers: [search.href],
  });
}

/** A tab's aria-current: its own page, or "true" when the page open is another of its group. */
export function opsTabMark(
  tab: OpsPosterTab,
  pathname: string,
  beside: OpsGroupPages | null,
): 'page' | 'true' | undefined {
  if (beside) {
    const link = beside.links.find((one) => one.href === tab.href);
    if (link) return link.current ? 'page' : 'true';
  }
  return opsTabCurrent(tab, pathname) ? 'page' : undefined;
}

/**
 * The open page's group, for the row of pages beside it. Null when it stands alone or has none, and
 * for Now, whose pages are all in the top row already.
 */
export function opsGroupPages(
  groups: readonly OpsPosterGroup[],
  pathname: string,
): OpsGroupPages | null {
  const open = opsMenuCurrent(
    groups.flatMap((group) => group.links),
    pathname,
  );
  const group =
    open && groups.find((one) => one.links.some((l) => l.href === open.href));
  if (!group || group.label === 'Now' || group.links.length < 2) return null;
  return {
    label: group.label,
    links: group.links.map((link) => ({
      ...link,
      current: link.href === open.href,
    })),
  };
}
