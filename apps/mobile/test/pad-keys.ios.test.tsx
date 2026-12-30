import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { showMenus, type MenuEntry } from '~/native/menu-bar';
import { AT as BUSINESS } from './business-help';
import { stubServer } from './growing-server';
import { noPage } from './no-page';
import { open } from './open';
import { offPad, onPad, turn } from './pad';
import { at } from './seen';

// What only an iPad has (the board, batch 27): a menu bar, its shortcuts, and a pointer. The phone draws the bar
// and the card of shortcuts itself, from what it is told here.
jest.mock('~/native/menu-bar', () => ({
  showMenus: jest.fn(),
  onMenu: (run: (id: string) => void) => {
    chosen = run;
    return () => undefined;
  },
}));
let chosen: (id: string) => void = () => undefined;
const shown = showMenus as jest.Mock;
const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  shown.mockClear();
});
afterEach(offPad);

const menus = (): MenuEntry[] => shown.mock.lastCall?.[0] ?? [];
const said = () =>
  menus().map(({ title, key }) => (key ? `${title} ⌘${key}` : title));
const choose = (title: string) => {
  const one = menus().find((entry) => entry.title === title);
  if (!one || one.off) throw new Error(`“${title}” can’t be chosen`);
  return act(async () => chosen(one.id));
};

test('it has what the drawing has', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() =>
    expect(said()).toEqual([
      'Account ⌘,',
      'New campaign ⌘n',
      'Print your code ⌘p',
      'Search ⌘f',
      'Home ⌘1',
      'Tips ⌘2',
      'QR ⌘3',
      'Page ⌘4',
      'Hide amounts',
      'Hide sidebar',
    ]),
  );
  expect(menus().some((one) => one.off)).toBe(false);
});

test('each leads where the sidebar does', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() => expect(said()).toContain('Tips ⌘2'));
  await choose('Tips');
  await at('/dashboard/tips');
  await choose('Print your code');
  await at('/dashboard/qr/print');
  await choose('Search');
  await at('/dashboard/find');
  await choose('Account');
  await at('/dashboard/more');
  // The account is a place too: the rest can still be chosen.
  await waitFor(() => expect(menus().some((one) => one.off)).toBe(false));
  await choose('Home');
  await at('/dashboard');
  await choose('New campaign');
  await at('/dashboard/campaigns/new');
});

test('amounts and the sidebar are said the other way round once they are hidden', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() => expect(said()).toContain('Hide amounts'));
  await choose('Hide amounts');
  await waitFor(() => expect(said()).toContain('Show amounts'));
  await choose('Hide sidebar');
  await waitFor(() => expect(said()).toContain('Show sidebar'));
  expect(screen.queryByTestId('sidebar')).toBeNull();
  await choose('Show sidebar');
  await waitFor(() => expect(said()).toContain('Hide sidebar'));
});

test('under a sheet nothing in it can be chosen', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() => expect(said()).toContain('Tips ⌘2'));
  await act(async () => router.push('/dashboard/withdraw'));
  await waitFor(() => expect(menus().every((one) => one.off)).toBe(true));
  await act(async () => router.back());
  await waitFor(() => expect(menus().some((one) => one.off)).toBe(false));
});

test('a window with no room for a sidebar has none to show', async () => {
  onPad();
  await open('/dashboard');
  await waitFor(() => expect(said()).toContain('Hide sidebar'));
  await turn(430);
  await waitFor(() =>
    expect(
      menus()
        .filter((one) => one.off)
        .map((one) => one.title),
    ).toEqual(['Show sidebar']),
  );
});

test('a business has its own places in it', async () => {
  onPad();
  await open(BUSINESS);
  await waitFor(() =>
    expect(said()).toEqual([
      'Account ⌘,',
      'Home ⌘1',
      'Team ⌘2',
      'Codes ⌘3',
      'Details ⌘4',
      'Hide amounts',
      'Hide sidebar',
    ]),
  );
  await choose('Team');
  await at(`${BUSINESS}/team`);
});

test('a login with no page has what it runs', async () => {
  noPage(server);
  onPad();
  await open('/dashboard/more');
  await waitFor(() => expect(said()).toContain('Mama Put Lekki ⌘1'));
  expect(said()).not.toContain('New campaign ⌘n');
  await choose('Mama Put Lekki');
  await at(BUSINESS);
});

test('an iPhone is told nothing', async () => {
  await open('/dashboard');
  await act(async () => jest.advanceTimersByTimeAsync(500));
  expect(screen).toHavePathname('/dashboard');
  expect(shown).not.toHaveBeenCalled();
});

describe('a pointer', () => {
  const lights = () =>
    screen.container.queryAll(
      (one) =>
        typeof one.type === 'string' &&
        [one.props.style].flat(9).some((style) => style?.cursor === 'pointer'),
    ).length;
  test('lights what can be pressed', async () => {
    onPad();
    await open('/dashboard/tips');
    await waitFor(() => expect(lights()).toBeGreaterThan(5));
  });
  test('changes nothing on an iPhone', async () => {
    await open('/dashboard/tips');
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(screen).toHavePathname('/dashboard/tips');
    expect(lights()).toBe(0);
  });
});
