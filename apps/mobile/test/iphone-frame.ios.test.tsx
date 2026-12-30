import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { redirectSystemPath } from '../src/app-ios/+native-intent';
import { followHref } from '~/native/links';
import { open } from './open';

type Drawn = {
  type?: string;
  props?: Record<string, unknown>;
  children?: unknown[] | null;
} | null;
const all = (node: unknown): NonNullable<Drawn>[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  const one = node as Drawn;
  if (!one || typeof one !== 'object') return [];
  return [one, ...(one.children ?? []).flatMap(all)];
};
const tabs = (tree: unknown) =>
  all(tree).filter((one) => one.type === 'RNSTabsScreenIOS');
const nameOf = (tab: NonNullable<Drawn>) =>
  tab.props?.systemItem === 'search' ? 'Search' : tab.props?.title;

/** The iPhone's frame (the board, batch 20): four places and Search; what you do rises as a sheet. */
test('the bar has four places and Search, and no More', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  expect(tabs(screen.toJSON()).map(nameOf)).toEqual([
    'Home',
    'Tips',
    'QR',
    'Page',
    'Search',
  ]);
});
test.each([
  '/dashboard/withdraw',
  '/dashboard/settings',
  '/dashboard/help',
  '/dashboard/pro',
])('%s rises over the page it came from', async (path) => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => router.push(path as never));
  await waitFor(() => expect(screen).toHavePathname(path));
  const raised = all(screen.toJSON()).filter(
    (one) =>
      one.type === 'RNSModalScreen' && one.props?.stackPresentation === 'modal',
  );
  expect(raised).toHaveLength(1);
  // Home is still there under it.
  expect(tabs(screen.toJSON())).toHaveLength(5);
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
test.each([
  ['/dashboard/earnings', '/dashboard'],
  ['/dashboard/tips/tip_ade_1', '/dashboard/tips'],
  ['/dashboard/qr/print', '/dashboard/qr'],
  ['/dashboard/campaigns', '/dashboard/qr'],
])(
  'a link to %s has the page before it to go back to',
  async (path, before) => {
    const screen = await open(redirectSystemPath({ path, initial: true }));
    await waitFor(() => expect(screen).toHavePathname(path));
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(before));
  },
);

test('one tip opens in the tab it was pressed in', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => followHref(router, '/dashboard/tips/tip_ade_1'));
  expect(screen).toHaveSegments(expect.arrayContaining(['(home)']) as never);
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
test('a link on a sheet to a page of the tabs closes the sheet and opens it there', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await act(async () => followHref(router, '/dashboard/settings'));
  await act(async () => followHref(router, '/dashboard/earnings'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/earnings'));
  const drawn = all(screen.toJSON());
  expect(drawn.filter((one) => one.type === 'RNSModalScreen')).toHaveLength(0);
  expect(drawn.filter((one) => one.type === 'RNSTabsHostIOS')).toHaveLength(1);
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
