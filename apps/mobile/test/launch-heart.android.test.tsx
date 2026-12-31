import '~/native/boot';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { lettersReady } from '~/shell/splash';
import { Launch } from '~/shell/waiting';

// Android's launch picture goes once the page under it has the same heart: a busy phone draws that one late, and
// showed a face with no heart around it meanwhile.
const mockHide = jest.fn();
jest.mock('expo-splash-screen', () => ({
  hideAsync: () => {
    mockHide();
    return Promise.resolve();
  },
}));
beforeEach(() => {
  jest.useFakeTimers();
  mockHide.mockClear();
});
afterEach(() => jest.useRealTimers());

const heart = () =>
  screen.container.queryAll((one) => one.props.onDisplay !== undefined)[0]!;

test('the launch picture stays until the heart under it is drawn', async () => {
  await render(<Launch label="Loading" />);
  lettersReady();
  expect(mockHide).not.toHaveBeenCalled();
  await fireEvent(heart(), 'display');
  expect(mockHide).toHaveBeenCalledTimes(1);
});
test('a heart that never comes doesn’t hold the app up', async () => {
  await render(<Launch label="Loading" />);
  lettersReady();
  await act(async () => void jest.advanceTimersByTime(2000));
  expect(mockHide).toHaveBeenCalledTimes(1);
});
test('a page with no heart is shown as soon as its letters are there', () => {
  lettersReady();
  expect(mockHide).toHaveBeenCalledTimes(1);
});
test('one such page after another: it waits for the heart of the last', async () => {
  const both = await render(
    <>
      <Launch key="first" label="Loading" />
      <Launch key="second" label="Loading your dashboard" />
    </>,
  );
  lettersReady();
  await both.rerender(
    <>
      <Launch key="second" label="Loading your dashboard" />
    </>,
  );
  expect(mockHide).not.toHaveBeenCalled();
  await fireEvent(heart(), 'display');
  expect(mockHide).toHaveBeenCalledTimes(1);
});
