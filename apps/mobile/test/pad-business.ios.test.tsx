import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { AT, PEOPLE } from './business-help';
import { stubServer } from './growing-server';
import { open } from './open';
import { backOf, offPad, onPad, turn } from './pad';

// A business on an iPad (the board, batch 29): its own places in the sidebar, and its pages laid out as the
// person's own are.
stubServer();
beforeEach(() => localStorage.clear());
afterEach(offPad);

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

describe('its places', () => {
  test('stand in the sidebar, with the business at the foot of it', async () => {
    onPad();
    await open(AT);
    await screen.findByTestId('business-balance');
    expect(names()).toEqual([
      'Hide sidebar',
      'Home',
      'Team',
      'Codes',
      'Details',
      'Given',
      'From customers',
      'Withdrawals',
      'Your account, Mama Put Lekki',
    ]);
    expect(chosen()).toEqual(['Home']);
    await fireEvent.press(side().getByLabelText('Given'));
    await waitFor(() => expect(screen).toHavePathname(`${AT}/week`));
    expect(chosen()).toEqual(['Given']);
    await fireEvent.press(side().getByLabelText('Team'));
    await waitFor(() => expect(screen).toHavePathname(`${AT}/team`));
    expect(chosen()).toEqual(['Team']);
  });
  test('the person’s own places come back with the account', async () => {
    onPad();
    await open(AT);
    await screen.findByTestId('business-balance');
    await fireEvent.press(
      side().getByLabelText('Your account, Mama Put Lekki'),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/more'));
    expect(names()).toContain('Tips');
  });
});

test('Home has two columns, and its balance beside its buttons', async () => {
  onPad();
  await open(AT);
  await screen.findByTestId('business-balance');
  const column = within(await screen.findByTestId('column'));
  const aside = within(screen.getByTestId('aside'));
  await waitFor(() => expect(column.getByText('This week')).toBeTruthy());
  expect(column.getByText('On shift')).toBeTruthy();
  await waitFor(() => expect(aside.getByText('From customers')).toBeTruthy());
  expect(aside.getByText('Shares on the way in')).toBeTruthy();
});

describe('Team', () => {
  test('keeps its list, with the first of it open, then whoever is chosen', async () => {
    onPad();
    await open(`${AT}/team`);
    await screen.findByTestId('business-person');
    lit(/^Adaeze, /);
    await fireEvent.press(list().getByRole('link', { name: /^Zuri/ }));
    await waitFor(() =>
      expect(screen).toHavePathname(`${AT}/team/${PEOPLE.zuri}`),
    );
    lit(/^Zuri/);
    // From one to the next, the way back stays the list.
    await fireEvent.press(list().getByRole('link', { name: /^Share of tips/ }));
    await waitFor(() => expect(screen).toHavePathname(`${AT}/team/share`));
    lit(/^Share of tips/);
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(`${AT}/team`));
  });
  test('an invitation has its own row open', async () => {
    onPad();
    await open(`${AT}/team`);
    await screen.findByTestId('business-person');
    await fireEvent.press(
      await waitFor(() => list().getByRole('link', { name: /Waiting$/ })),
    );
    await screen.findByTestId('business-invitation');
    lit(/Waiting$/);
  });
  test('the code of whoever was open already has a way back', async () => {
    onPad();
    await open(`${AT}/team`);
    await screen.findByTestId('business-person');
    await fireEvent.press(
      await screen.findByRole('link', { name: 'Their code' }),
    );
    await waitFor(() => expect(backOf(/code/i)).toBe(true));
  });
  test('in a narrow window it is the iPhone’s list', async () => {
    onPad(430);
    await open(`${AT}/team`);
    await screen.findByTestId('business-team');
    expect(screen.queryByTestId('list-pane')).toBeNull();
    expect(screen.queryByTestId('business-person')).toBeNull();
    await turn(1210);
    await screen.findByTestId('business-person');
  });
});

describe('Codes', () => {
  test('has every place beside the next, and keeps them beside what is opened', async () => {
    onPad();
    await open(`${AT}/codes`);
    await screen.findAllByTestId('business-place');
    expect(
      within(screen.getByTestId('places')).getAllByTestId('business-place'),
    ).toHaveLength(2);
    await fireEvent.press(await screen.findByText('Print codes'));
    await screen.findByTestId('business-print');
    expect(list().getAllByTestId('business-place')).toHaveLength(2);
    expect(list().queryByTestId('places')).toBeNull();
    lit(/^Print codes/);
  });
});

test('Details keeps its list, with whom TipMe writes to beside it', async () => {
  onPad();
  await open(`${AT}/details`);
  await screen.findByLabelText('Email');
  lit(/^Contact for TipMe/);
  await fireEvent.press(list().getByRole('link', { name: /^Plan/ }));
  await waitFor(() => expect(screen).toHavePathname(`${AT}/details/plan`));
  lit(/^Plan/);
});

test('Given has the week and its places in one column, the team in the other', async () => {
  onPad();
  await open(`${AT}/week`);
  await screen.findByTestId('business-week');
  await waitFor(() =>
    expect(
      within(screen.getByTestId('column')).getByText('Places'),
    ).toBeTruthy(),
  );
  expect(within(screen.getByTestId('aside')).getByText('Team')).toBeTruthy();
});
