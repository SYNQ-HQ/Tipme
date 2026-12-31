import '~/native/boot';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { useState, type ReactElement } from 'react';
import { KeyboardController } from 'react-native-keyboard-controller';
import { Ask, Asks } from '~/ui/ask';
import { padGone } from '~/ui/pad-gone';
import { Sheet } from '~/ui/sheet';
import { Txt } from '~/ui/type';

// A window that closes with its number pad still up tells the page under it that the pad is there, and nothing takes
// it back: the page's button stays in the middle of the screen. So the pad goes first.
const pad = KeyboardController as jest.Mocked<typeof KeyboardController>;
const show = (page: ReactElement) => renderRouter({ index: () => page });
let waiting: (() => void)[];
const away = () => {
  pad.isVisible.mockReturnValue(false);
  waiting.forEach((done) => done());
};
beforeEach(() => {
  jest.useFakeTimers();
  waiting = [];
  pad.dismiss.mockClear();
  pad.isVisible.mockReturnValue(true);
  pad.dismiss.mockImplementation(
    () => new Promise<void>((done) => void waiting.push(done)),
  );
});
afterEach(() => {
  pad.isVisible.mockReturnValue(false);
  pad.dismiss.mockResolvedValue(undefined);
  jest.useRealTimers();
});

test('a question that was typed in waits for its pad to go', async () => {
  const said = jest.fn();
  await show(<Asks />);
  await act(async () => Ask.prompt('Name it', undefined, said, undefined, ''));
  await fireEvent.press(screen.getByText('OK'));
  expect(screen.getByTestId('question')).toBeTruthy();
  expect(said).not.toHaveBeenCalled();
  await act(async () => away());
  expect(screen.queryByTestId('question')).toBeNull();
  expect(said).toHaveBeenCalledTimes(1);
});

test('a sheet that closes takes its pad along, and stays until it is gone', async () => {
  let close = () => undefined as void;
  const Page = () => {
    const [open, setOpen] = useState(true);
    close = () => setOpen(false);
    return (
      <Sheet open={open} title="Name" onClose={close} testID="name">
        <Txt>In it</Txt>
      </Sheet>
    );
  };
  await show(<Page />);
  await act(async () => close());
  expect(pad.dismiss).toHaveBeenCalled();
  await act(async () => void (await jest.advanceTimersByTimeAsync(300)));
  expect(screen.getByTestId('name')).toBeTruthy();
  await act(async () => away());
  await act(async () => void (await jest.advanceTimersByTimeAsync(400)));
  expect(screen.queryByTestId('name')).toBeNull();
});

test('and never for long, should the phone say nothing', async () => {
  const done = jest.fn();
  void padGone().then(done);
  await act(async () => void (await jest.advanceTimersByTimeAsync(399)));
  expect(done).not.toHaveBeenCalled();
  await act(async () => void (await jest.advanceTimersByTimeAsync(2)));
  expect(done).toHaveBeenCalledTimes(1);
});

test('with no pad up, nothing waits', async () => {
  pad.isVisible.mockReturnValue(false);
  const said = jest.fn();
  await show(<Asks />);
  await act(async () =>
    Ask.alert('Sure?', undefined, [{ text: 'Yes', onPress: said }]),
  );
  await fireEvent.press(screen.getByText('Yes'));
  expect(said).toHaveBeenCalledTimes(1);
  expect(pad.dismiss).not.toHaveBeenCalled();
});
