import { router as main } from 'expo-router';
import { placeOf } from '@/lib/redesign-settings';

export interface Goes {
  push: (href: never) => void;
  replace: (href: never) => void;
}

/** What rises over the tabs, or stands beside them: every other page of the dashboard is in a tab. */
const OVER =
  /^\/dashboard\/(settings|help|referrals|whats-new|pro|work|welcome|more|withdraw|report-note|studio|business|giving)([/?#]|$)/;
let onTabs = true;
/** Whether the tabs are what is on screen (app-ios/dashboard/_layout.tsx says). */
export const standAt = (tabs: boolean): void => {
  onTabs = tabs;
};

/** What is in Settings on the website and in the Page tab here: where that is. Null: it is in Settings here too. */
export function onPage(part: string): string | null {
  const place = placeOf(part);
  if (place.part === 'yours') return '/dashboard/page/thanks';
  if (place.part !== 'page') return null;
  return place.sheet && place.sheet !== 'photo'
    ? `/dashboard/page/${place.sheet}`
    : '/dashboard/page';
}

/**
 * The address a page has on this phone. One tip can be opened in any tab that lists tips, and stays there;
 * arriving from outside, it opens in Tips: unsaid, the router would pick a tab by the alphabet.
 */
export const ownTab = (to: string): string => {
  const [, part] = /^\/dashboard\/settings\/([^/?#]+)$/.exec(to) ?? [];
  return (
    (part && onPage(part)) ??
    to.replace(/^\/dashboard\/tips\/(?=.)/, '/dashboard/(tabs)/(tips)/tips/')
  );
};

/**
 * Opens one of the app's screens. A page of a tab, asked for from a sheet over the tabs, closes the sheet and
 * opens there: pushed, it would come with a second set of tabs on top of the first.
 */
export function go(router: Goes, href: string, how: 'push' | 'replace'): void {
  const [, part] = /^\/dashboard\/settings\/([^/?#]+)$/.exec(href) ?? [];
  const to = (part && onPage(part)) || href;
  if (!onTabs && to.startsWith('/dashboard') && !OVER.test(to))
    main.dismissTo(ownTab(to) as never);
  else router[how](to as never);
}
