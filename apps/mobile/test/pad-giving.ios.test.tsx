import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';
import { churchAs, forgetAnswers } from './giving-help';
import { open } from './open';
import { backOf, offPad, onPad, turn } from './pad';

// An organisation people give to, on an iPad (the board, batch 29): its own places in the sidebar, and its pages
// laid out as the person's own are.
const AT = '/dashboard/giving';
beforeEach(() => localStorage.clear());
afterEach(() => {
  forgetAnswers();
  offPad();
});

const side = () => within(screen.getByTestId('sidebar'));
const names = () =>
  side()
    .getAllByRole('button')
    .map((one) => one.props.accessibilityLabel as string);
const chosen = () =>
  side()
    .getAllByRole('button')
    .filter((one) => one.props.accessibilityState?.selected)
    .map((one) => one.props.accessibilityLabel as string);
const list = () => within(screen.getByTestId('list-pane'));
/** Whether the row of this name, and no other, is the one that is open. */
const lit = (name: RegExp) => {
  const on = list()
    .getAllByRole('link')
    .filter((one) => one.props.accessibilityState?.selected);
  expect(on).toEqual([list().getByRole('link', { name })]);
};
const choose = async (name: RegExp) =>
  fireEvent.press(await waitFor(() => list().getByRole('link', { name })));
const at = (path: string) =>
  waitFor(() => expect(screen).toHavePathname(`${AT}${path}`));

describe('its places', () => {
  test('stand in the sidebar, with the organisation at the foot of it', async () => {
    onPad();
    await open(AT);
    await screen.findByTestId('giving-balance');
    expect(names()).toEqual([
      'Hide sidebar',
      'Search',
      'Home',
      'Gifts',
      'Codes',
      'Page',
      'Given',
      'People',
      'Reports',
      'Money so far',
      'What changed',
      'Your account, Grace Chapel Lekki',
    ]);
    expect(chosen()).toEqual(['Home']);
    for (const [name, path] of [
      ['Reports', '/reports'],
      ['Codes', '/codes'],
      ['What changed', '/log'],
    ] as const) {
      await fireEvent.press(side().getByLabelText(name));
      await at(path);
      expect(chosen()).toEqual([name]);
    }
  });
  test('are only those this person may see', async () => {
    await churchAs({ role: 'viewer' });
    onPad();
    await open(AT);
    await screen.findByTestId('giving');
    await waitFor(() => expect(names()).not.toContain('Codes'));
    expect(names()).toContain('Gifts');
    expect(names()).not.toContain('Page');
    expect(names()).not.toContain('People');
  });
});

test('Home has its month in one column and the newest gifts in the other', async () => {
  onPad();
  await open(AT);
  await screen.findByTestId('giving-balance');
  await waitFor(() =>
    expect(
      within(screen.getByTestId('aside')).getByText('Latest gifts'),
    ).toBeTruthy(),
  );
  const column = within(screen.getByTestId('column'));
  expect(column.getByText('This month')).toBeTruthy();
  expect(column.getByText('Reports')).toBeTruthy();
  expect(column.queryByText('Latest gifts')).toBeNull();
});

test('in a small window its name stands clear of the window’s own buttons', async () => {
  onPad(430);
  await open(AT);
  const name = await screen.findByRole('header', {
    name: 'Grace Chapel Lekki',
  });
  expect(StyleSheet.flatten(name.props.style).marginTop ?? 0).toBe(0);
});

describe('Gifts', () => {
  test('keep their list, with the newest open, then whichever is chosen', async () => {
    onPad();
    await open(`${AT}/gifts`);
    await screen.findByTestId('one-gift');
    lit(/^Emeka Nwosu, Tithes, Lekki/);
    await choose(/^Aisha Bello/);
    await waitFor(() => lit(/^Aisha Bello/));
    // Its receipt is a page further in: it has a way back, and its gift stays the one that is open.
    await fireEvent.press(await screen.findByRole('link', { name: 'Receipt' }));
    await waitFor(() => expect(backOf('Receipt')).toBe(true));
    lit(/^Aisha Bello/);
  });
  test('a receipt of the gift that was open already has its way back too', async () => {
    onPad();
    await open(`${AT}/gifts`);
    await screen.findByTestId('one-gift');
    await fireEvent.press(await screen.findByRole('link', { name: 'Receipt' }));
    await waitFor(() => expect(backOf('Receipt')).toBe(true));
  });
  test('in a narrow window it is the iPhone’s list', async () => {
    onPad(430);
    await open(`${AT}/gifts`);
    await screen.findByTestId('giving-gifts');
    expect(screen.queryByTestId('list-pane')).toBeNull();
    expect(screen.queryByTestId('one-gift')).toBeNull();
    await turn(1210);
    await screen.findByTestId('one-gift');
  });
});

test('Codes has the code in one column, and what it is for in the other', async () => {
  onPad();
  await open(`${AT}/codes`);
  await screen.findByText('Print codes');
  const aside = within(screen.getByTestId('aside'));
  expect(aside.getByText('Print codes')).toBeTruthy();
  expect(aside.getByText('Branch')).toBeTruthy();
  expect(
    within(screen.getByTestId('column')).queryByText('Print codes'),
  ).toBeNull();
});

describe('Page', () => {
  test('keeps its list, with what people give to beside it', async () => {
    onPad();
    await open(`${AT}/page`);
    await screen.findByTestId('giving-purposes');
    lit(/^What people give to/);
    await choose(/^Branches/);
    await at('/page/branches');
    lit(/^Branches/);
    await act(async () => router.back());
    await at('/page');
  });
  test('one purpose is a page further in, with a way back', async () => {
    onPad();
    await open(`${AT}/page`);
    await screen.findByTestId('giving-purposes');
    await fireEvent.press(
      await waitFor(() =>
        within(screen.getByTestId('giving-purposes')).getByRole('link', {
          name: /^Tithes/,
        }),
      ),
    );
    await waitFor(() => expect(backOf('Tithes')).toBe(true));
    lit(/^What people give to/);
  });
});

test('People keep their list, with the first who can be changed open beside it', async () => {
  onPad();
  await open(`${AT}/people`);
  await screen.findByTestId('giving-person');
  lit(/^Chinedu Obi/);
  await choose(/^funmi/);
  await screen.findByTestId('giving-invited');
  lit(/^funmi/);
  // The list is there only for them.
  await fireEvent.press(side().getByLabelText('Reports'));
  await at('/reports');
  expect(screen.queryByTestId('list-pane')).toBeNull();
});

test('Given has how much in one column, what for in the other', async () => {
  onPad();
  await open(`${AT}/given`);
  await waitFor(() =>
    expect(
      // How long stands in the first column, over how much.
      within(screen.getAllByTestId('aside').at(-1)!).getByText('What for'),
    ).toBeTruthy(),
  );
});

test('Money so far has its sums in one column, the withdrawals in the other', async () => {
  onPad();
  await open(`${AT}/money`);
  await waitFor(() =>
    expect(
      within(screen.getByTestId('aside')).getByText('Withdrawals'),
    ).toBeTruthy(),
  );
  expect(
    within(screen.getByTestId('column')).getByText('Still to come'),
  ).toBeTruthy();
});

test('Design has the page on a phone, and what changes it in a pane beside it', async () => {
  onPad();
  await open(`${AT}/look`);
  const pane = within(await screen.findByTestId('design-pane'));
  expect(pane.getByText('Style')).toBeTruthy();
  expect(pane.getByText('Cover photo')).toBeTruthy();
  expect(
    screen.getByTestId('giving-look-preview', { includeHiddenElements: true }),
  ).toBeTruthy();
  expect(
    pane.queryByTestId('giving-look-preview', { includeHiddenElements: true }),
  ).toBeNull();
});
