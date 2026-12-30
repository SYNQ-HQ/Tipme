import '~/native/boot';
import { router } from 'expo-router';
import { act, waitFor } from '@testing-library/react-native';
import { followHref } from '~/native/links';
import { redirectSystemPath } from '../src/app-ios/+native-intent';
import { open } from './open';

/** A link tapped in another app while a sheet is up: a sheet never stands on another. */

const tapped = (path: string) =>
  redirectSystemPath({
    path: `https://www.usetipme.xyz${path}`,
    initial: false,
  });

test('a link to a withdrawal takes the place of the account sheet', async () => {
  const screen = await open('/dashboard/pro');
  await screen.findByText(/^You’re on Pro/);
  let left = 'unanswered';
  await act(async () => {
    left = tapped('/dashboard/withdraw');
  });
  // Nothing is left for the router to open on top.
  expect(left).toBe('');
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  await act(async () => router.back());
  expect(screen).toHavePathname('/dashboard');
});

test('with only the tabs on screen, the router opens it as any other link', async () => {
  await open('/dashboard');
  expect(tapped('/dashboard/withdraw')).toBe('/dashboard/withdraw');
});

/** A place opened straight at one of its pages has the first page of that tab under it: there is a way back. */
const GIFT = 'a1c0de05-0000-4000-8000-000000000002';
const SHOP = '80d4c081-3bc7-402a-88ab-2dbcde1b8e71';
describe.each([
  [
    'a gift',
    `/dashboard/giving?part=gifts&gift=${GIFT}`,
    `/dashboard/giving/gifts/${GIFT}`,
    '/dashboard/giving/gifts',
  ],
  [
    'an organisation’s people',
    '/dashboard/giving/people',
    '/dashboard/giving/people',
    '/dashboard/giving',
  ],
  [
    'an organisation’s plan',
    '/dashboard/giving?part=plan',
    '/dashboard/giving/page/plan',
    '/dashboard/giving/page',
  ],
  [
    'a business’s plan',
    `/dashboard/business?business=${SHOP}&part=plan`,
    '/dashboard/business/details/plan',
    '/dashboard/business/details',
  ],
])('%s', (_, link, at, under) => {
  const back = async (screen: Awaited<ReturnType<typeof open>>) => {
    await waitFor(() => expect(screen).toHavePathname(at));
    await act(async () => router.back());
    expect(screen).toHavePathname(under);
  };
  test('from another app', async () => {
    const screen = await open('/dashboard');
    let left = 'unanswered';
    await act(async () => {
      left = tapped(link);
    });
    expect(left).toBe('');
    await back(screen);
  });
  test('from a page of the person’s own', async () => {
    const screen = await open('/dashboard');
    await act(async () => followHref(router, link));
    await back(screen);
  });
  test('from the account’s sheet', async () => {
    const screen = await open('/dashboard/pro');
    await screen.findByText(/^You’re on Pro/);
    await act(async () => followHref(router, link));
    await back(screen);
  });
});
