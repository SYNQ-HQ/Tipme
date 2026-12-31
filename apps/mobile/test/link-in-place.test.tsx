import '~/native/boot';
import { router } from 'expo-router';
import { act, waitFor } from '@testing-library/react-native';
import { followHref } from '~/native/links';
import { redirectSystemPath } from '../src/app/+native-intent';
import { open } from './open';

/** In a business, or an organisation people give to, with a page open in one tab: a link to another tab's page. */
describe.each([
  [
    'one of an organisation’s pages',
    '/dashboard/giving/people',
    '/dashboard/giving/page/about',
    '/dashboard/giving/page',
  ],
  [
    'an organisation’s gifts',
    '/dashboard/giving/page/plan',
    '/dashboard/giving/gifts',
    null,
  ],
  [
    'a business’s week',
    '/dashboard/business/details/plan',
    '/dashboard/business/week',
    '/dashboard/business',
  ],
  [
    'a page of the same tab',
    '/dashboard/giving/people',
    '/dashboard/giving/reports',
    null,
  ],
])('%s, from another tab', (_, from, to, under) => {
  const ends = async (screen: Awaited<ReturnType<typeof open>>) => {
    await waitFor(() => expect(screen).toHavePathname(to));
    if (!under) return;
    await act(async () => router.back());
    expect(screen).toHavePathname(under);
  };
  test('tapped in another app', async () => {
    const screen = await open(from);
    await waitFor(() => expect(screen).toHavePathname(from));
    await act(async () => {
      redirectSystemPath({
        path: `https://www.usetipme.xyz${to}`,
        initial: false,
      });
    });
    await ends(screen);
  });
  test('pressed in the app', async () => {
    const screen = await open(from);
    await waitFor(() => expect(screen).toHavePathname(from));
    await act(async () => followHref(router, to));
    await ends(screen);
  });
});

/** The first page of a tab, asked for from a page that stands on it: gone back to, not opened again on top. */
describe.each([
  ['/dashboard/business', '/dashboard/business/week', 'business'],
  ['/dashboard/giving', '/dashboard/giving/people', 'giving'],
])('a link to %s', (first, inner, id) => {
  test('goes back to it from one of its own pages', async () => {
    const screen = await open(first);
    await screen.findAllByTestId(id);
    await act(async () => followHref(router, inner));
    await waitFor(() => expect(screen).toHavePathname(inner));
    await act(async () => {
      redirectSystemPath({
        path: `https://www.usetipme.xyz${first}`,
        initial: false,
      });
    });
    await waitFor(() => expect(screen).toHavePathname(first));
    expect(
      screen.getAllByTestId(id, { includeHiddenElements: true }),
    ).toHaveLength(1);
  });
});
