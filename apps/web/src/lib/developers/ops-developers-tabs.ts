// Ops → Developers' tabs (public API step 8 Apps, step 10 boards O1–O4). No React, so the list can be
// tested alone; components/ops/developers-tabs.tsx draws it.

const READ = ['developers.view', 'developers.manage'];

export type DevelopersTab = { href: string; label: string };

const TABS: (DevelopersTab & { apps?: true })[] = [
  { href: '/ops/developers', label: 'Overview' },
  { href: '/ops/developers/keys', label: 'Key lookup' },
  { href: '/ops/developers/limits', label: 'Limits' },
  { href: '/ops/developers/alerts', label: 'Leak alerts' },
  // Step 9, boards F8 and F10: the app fee cap and each app's App earnings.
  { href: '/ops/developers/app-fees', label: 'App fees' },
  // Its reads answer 404 while the oauth_apps switch is off.
  { href: '/ops/developers/apps', label: 'Apps', apps: true },
];

/** The tabs this person may read; Apps only while oauth_apps is on. */
export function developersTabs(
  permissions: readonly string[],
  oauthApps: boolean,
): DevelopersTab[] {
  if (!READ.some((permission) => permissions.includes(permission))) return [];
  return TABS.filter((tab) => !tab.apps || oauthApps).map(
    ({ href, label }) => ({ href, label }),
  );
}

/** Overview is current on its own page only; the others on their page and anything under it. */
export function developersTabCurrent(href: string, pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '');
  if (href === '/ops/developers') return path === href;
  return path === href || path.startsWith(`${href}/`);
}
