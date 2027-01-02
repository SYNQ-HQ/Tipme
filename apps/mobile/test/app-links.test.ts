import config from '../app.config';
import { redirectSystemPath } from '~/app/+native-intent';
import { appleLinks } from '@web/lib/app-links';

const filters = config.android?.intentFilters ?? [];
const data = filters.flatMap((f) => (Array.isArray(f.data) ? f.data : []));
/** Android's rule for a verified link: the host, then a whole path or the start of one. */
const opensApp = (path: string) =>
  data.some(
    (d) =>
      d.path === path ||
      (d.pathPrefix !== undefined && path.startsWith(d.pathPrefix)),
  );

test('the phone is asked about one address, the one that answers without a redirect', () => {
  expect(config.ios?.associatedDomains).toEqual(['applinks:www.usetipme.xyz']);
  expect(new Set(data.map((d) => d.host))).toEqual(
    new Set(['www.usetipme.xyz']),
  );
  expect(data.every((d) => d.scheme === 'https')).toBe(true);
  expect(filters.every((f) => f.autoVerify && f.action === 'VIEW')).toBe(true);
});

test('Android: a tip, a withdrawal, a report and an invitation to work open the app', () => {
  for (const path of [
    '/dashboard',
    '/dashboard/withdraw',
    '/dashboard/collecting',
    '/dashboard/tips/abc',
    '/dashboard/reports/2026-W52',
    '/dashboard/work',
    '/dashboard/giving/settlement',
    '/sign-up/claim',
  ])
    expect([path, opensApp(path)]).toEqual([path, true]);
});

// Android can't tell /dashboard/settings from the same page coming back from a payment: it sees no
// `?` and no `#`. So the pages a payment or a bank set-up comes back to stay in the browser there.
test('Android: pages a payment comes back to, and everything public, stay in the browser', () => {
  for (const path of [
    '/dashboard/settings',
    '/dashboard/giving',
    '/dashboard/business',
    '/@ada',
    '/sign-in',
    '/sign-up',
    '/recover',
    '/ops',
    '/pay/1',
    '/dashboardx',
  ])
    expect([path, opensApp(path)]).toEqual([path, false]);
});

test('the website names this very app', () => {
  const id = appleLinks({ APP_LINKS_APPLE_TEAM_ID: 'ABCDE12345' })!.applinks
    .details[0]!.appIDs[0];
  expect(id).toBe(`ABCDE12345.${config.ios?.bundleIdentifier}`);
  expect(config.android?.package).toBe(config.ios?.bundleIdentifier);
});

test('every link the phone hands over leads to a screen', () => {
  for (const d of data) {
    const path = d.path ?? d.pathPrefix ?? '';
    expect(
      redirectSystemPath({ path: `https://${d.host}${path}`, initial: true }),
    ).toBe(path);
  }
});
