import '~/native/boot';
import { act, fireEvent, render } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Text } from 'react-native';
import { Cover } from '~/lock/cover';
import { appPin } from '~/native/app-pin';

let mockLook = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  default: () => mockLook,
}));
// The cover draws nothing until it knows the phone's edges.
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 412, height: 915 },
    insets: { top: 40, right: 0, bottom: 34, left: 0 },
  },
}));
jest.mock('~/native/app-pin', () => ({ appPin: { clock: jest.fn() } }));

const told = appPin.clock as jest.Mock;
const cover = (white?: boolean) => (
  <Cover onBack={() => undefined} white={white}>
    <Text testID="page">Locked</Text>
  </Cover>
);
const shows = () =>
  act(async () => void fireEvent(screen.getByTestId('page'), 'show'));
beforeEach(() => told.mockClear());

// The cover is a window of its own. It copies the clock of the page under it as it opens, which may still be white
// then: once it is there, it is told itself.
test.each([
  ['light', true],
  ['dark', false],
])('in the %s look the locked page’s own clock is said', async (look, dark) => {
  mockLook = look;
  await render(cover());
  expect(told).not.toHaveBeenCalled();
  await shows();
  expect(told).toHaveBeenLastCalledWith(dark);
});

test('the QR code is on white whatever the look, and so is its clock', async () => {
  mockLook = 'dark';
  await render(cover());
  await shows();
  await screen.rerender(cover(true));
  expect(told).toHaveBeenLastCalledWith(true);
  await screen.rerender(cover());
  expect(told).toHaveBeenLastCalledWith(false);
});
