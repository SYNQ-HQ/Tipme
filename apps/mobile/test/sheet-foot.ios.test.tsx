import '~/native/boot';
import { act } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet, Text } from 'react-native';
import { KeyboardEvents } from 'react-native-keyboard-controller';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Screen } from '~/ui/screen';
import { OnSheet } from '~/ui/theme';
import { offPad, onPad } from './pad';

// An iPad moves a whole sheet up to clear its keyboard. The sheet's button goes up by what the keys still cover of
// it, and no more: by all of the keyboard, it stood over the fields.
type Said = { height: number; duration: number };
const listening = new Map<string, Set<(said: Said) => void>>();
const say = (name: string, height = 0) =>
  act(async () => {
    listening.get(name)?.forEach((heard) => heard({ height, duration: 250 }));
  });
/** Where the bottom of the sheet is, in the window. */
let bottom = 0;
const place = jest.fn(async () => ({ x: 0, y: bottom, width: 1, height: 0 }));
const library = jest.requireMock<Record<string, unknown>>(
  'react-native-keyboard-controller',
);

beforeEach(() => {
  onPad(820, 1180);
  listening.clear();
  place.mockClear();
  // A view has a number only on a real phone.
  jest
    .spyOn(
      jest.requireActual<{ findNodeHandle: () => number }>('react-native'),
      'findNodeHandle',
    )
    .mockReturnValue(7);
  library.KeyboardControllerNative = { viewPositionInWindow: place };
  (KeyboardEvents.addListener as jest.Mock).mockImplementation(
    (name: string, heard: (said: Said) => void) => {
      const all = listening.get(name) ?? new Set();
      listening.set(name, all.add(heard));
      return { remove: () => all.delete(heard) };
    },
  );
});
afterEach(() => {
  delete library.KeyboardControllerNative;
  offPad();
});

const INSETS = { top: 24, bottom: 20, left: 0, right: 0 };
const show = async (sheet = true) => {
  const Page = () => (
    <SafeAreaInsetsContext value={INSETS}>
      <OnSheet value={sheet}>
        <Screen root="alone" foot={<Text>Continue</Text>} />
      </OnSheet>
    </SafeAreaInsetsContext>
  );
  await renderRouter({ index: Page }, { initialUrl: '/' });
};
const up = () => {
  const style = StyleSheet.flatten(
    screen.getByTestId('page-foot').props.style as object,
  ) as { transform?: { translateY: number }[] };
  return 0 - (style.transform?.[0]?.translateY ?? 0);
};

test('a sheet the iPad has moved clear of the keys keeps its button at its foot', async () => {
  await show();
  bottom = 751;
  await say('keyboardWillShow', 338);
  await say('keyboardDidShow', 338);
  expect(place).toHaveBeenCalledTimes(2);
  expect(up()).toBe(0);
});

test('one still partly behind the keys has its button just above them', async () => {
  onPad(1180, 820);
  await show();
  bottom = 670;
  await say('keyboardWillShow', 420);
  // The keys start at 400: 270 of the sheet is behind them, and its button has the 20 under it already.
  expect(up()).toBe(250);
  await say('keyboardWillHide');
  expect(up()).toBe(0);
});

test('where the sheet stops is read again once the keys are all there', async () => {
  onPad(1180, 820);
  await show();
  bottom = 760;
  await say('keyboardWillShow', 420);
  expect(up()).toBe(340);
  bottom = 670;
  await say('keyboardDidShow', 420);
  expect(up()).toBe(250);
});

test('keys that went before the sheet was measured leave the button where it was', async () => {
  onPad(1180, 820);
  await show();
  let answer: (said: object) => void = () => undefined;
  place.mockImplementationOnce(
    () => new Promise((done) => (answer = done as typeof answer)),
  );
  await say('keyboardWillShow', 420);
  await say('keyboardWillHide');
  await act(async () => answer({ x: 0, y: 670, width: 1, height: 0 }));
  expect(up()).toBe(0);
});

test('a page that is not on a sheet rides the keyboard, as on a phone', async () => {
  await show(false);
  expect(listening.size).toBe(0);
});
