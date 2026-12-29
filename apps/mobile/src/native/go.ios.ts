import { router as main } from 'expo-router';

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

/**
 * One tip can be opened in any tab that lists tips, and stays there. Arriving from outside, it opens in Tips:
 * unsaid, the router would pick a tab by the alphabet.
 */
export const ownTab = (to: string): string =>
  to.replace(/^\/dashboard\/tips\/(?=.)/, '/dashboard/(tabs)/(tips)/tips/');

/**
 * Opens one of the app's screens. A page of a tab, asked for from a sheet over the tabs, closes the sheet and
 * opens there: pushed, it would come with a second set of tabs on top of the first.
 */
export function go(router: Goes, to: string, how: 'push' | 'replace'): void {
  if (!onTabs && to.startsWith('/dashboard') && !OVER.test(to))
    main.dismissTo(ownTab(to) as never);
  else router[how](to as never);
}
