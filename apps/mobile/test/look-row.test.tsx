import '~/native/boot';
import { screen } from 'expo-router/testing-library';
import { Appearance, Platform } from 'react-native';
import { wearLook } from '~/shell/look';
import { stubServer } from './growing-server';
import { noPage } from './no-page';
import { open } from './open';
import { offPad, onPad } from './pad';
import { pullChoice } from './pull';

// The Look row in Account (the board, batch 44): light or dark as the phone is, or whatever it is.
const server = stubServer();
const set = jest.spyOn(Appearance, 'setColorScheme');
beforeEach(() => {
  localStorage.clear();
  set.mockClear();
});
afterAll(() => set.mockRestore());

const SAME = Platform.OS === 'ios' ? 'Same as iPhone' : 'Same as phone';
const account = async () => {
  await open('/dashboard/more');
  await screen.findByRole('button', { name: 'Sign out' });
};

test('it is as the phone is until something is chosen, and says so', async () => {
  wearLook();
  expect(set).not.toHaveBeenCalled();
  await account();
  expect(screen.getByText('Look')).toBeOnTheScreen();
  expect(screen.getByText(SAME)).toBeOnTheScreen();
  const same = pullChoice(SAME)!;
  expect(same.all).toEqual([SAME, 'Light', 'Dark']);
  expect(same.on).toBe(true);
});
test('dark is dark at once, and still is when the app is opened again', async () => {
  await account();
  await pullChoice('Dark')!.press();
  expect(set).toHaveBeenLastCalledWith('dark');
  expect(screen.getByText('Dark')).toBeOnTheScreen();
  expect(screen.queryByText(SAME)).toBeNull();
  set.mockClear();
  wearLook();
  expect(set).toHaveBeenCalledWith('dark');
});
test('back to the phone’s own, nothing is kept', async () => {
  localStorage.setItem('tm-app-look', 'light');
  await account();
  expect(pullChoice('Light')!.on).toBe(true);
  await pullChoice(SAME)!.press();
  expect(set).toHaveBeenLastCalledWith('auto');
  expect(localStorage.getItem('tm-app-look')).toBeNull();
});
test('a word it doesn’t know is nothing chosen', () => {
  localStorage.setItem('tm-app-look', 'purple');
  wearLook();
  expect(set).not.toHaveBeenCalled();
});
test('a login with no page has it too', async () => {
  noPage(server);
  await open('/dashboard/more');
  expect(await screen.findByText('Look')).toBeOnTheScreen();
});
test('on a tablet it says what it is the same as', async () => {
  onPad();
  try {
    await account();
    expect(
      screen.getByText(
        Platform.OS === 'ios' ? 'Same as iPad' : 'Same as tablet',
      ),
    ).toBeOnTheScreen();
  } finally {
    offPad();
  }
});
