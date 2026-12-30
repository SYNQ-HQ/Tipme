import '~/native/boot';
import './open';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Sheet } from '~/ui/sheet';

jest.mock('expo-router', () => ({
  ...jest.requireActual<object>('expo-router'),
  usePathname: () => '/dashboard',
}));

type Node = { type?: string; props?: object; children?: unknown[] } | null;
const native = (): Record<string, unknown> => {
  const find = (node: unknown): Node => {
    if (Array.isArray(node)) return node.map(find).find(Boolean) ?? null;
    const one = node as Node;
    if (!one || typeof one !== 'object') return null;
    if (one.type?.includes('FormSheetHost')) return one;
    return find(one.children ?? []);
  };
  return (find(screen.toJSON())?.props ?? {}) as Record<string, unknown>;
};
const sheet = (more: object = {}) => (
  <Sheet open title="Sign out?" onClose={() => undefined} {...more}>
    <Text>Your page stays live.</Text>
  </Sheet>
);

test('it is the phone’s own sheet, as tall as what is in it', async () => {
  await render(sheet());
  expect(native()).toMatchObject({ isOpen: true, preventNativeDismiss: false });
  screen.getByRole('header', { name: 'Sign out?' });
});
test('closed, it says so to the phone, and is gone once it has slid away', async () => {
  jest.useFakeTimers();
  await render(sheet());
  await screen.rerender(sheet({ open: false }));
  expect(native()).toMatchObject({ isOpen: false });
  await act(async () => jest.advanceTimersByTime(800));
  jest.useRealTimers();
  expect(screen.queryByText('Your page stays live.')).toBeNull();
});
test('the cross and a pull both close it', async () => {
  const onClose = jest.fn();
  await render(sheet({ onClose }));
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  (native().onNativeDismiss as () => void)();
  expect(onClose).toHaveBeenCalledTimes(2);
});
test('while money moves nothing closes it', async () => {
  const onClose = jest.fn();
  await render(sheet({ onClose, busy: true }));
  expect(native()).toMatchObject({ preventNativeDismiss: true });
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  (native().onNativeDismissPrevented as () => void)();
  expect(onClose).not.toHaveBeenCalled();
});
test('held, it has no cross, and pulling asks its own question', async () => {
  const onClose = jest.fn();
  const onHeldDismiss = jest.fn();
  await render(sheet({ onClose, held: true, onHeldDismiss }));
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  (native().onNativeDismissPrevented as () => void)();
  expect(onHeldDismiss).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});
test('Escape does what pulling it does', async () => {
  const onClose = jest.fn();
  const onHeldDismiss = jest.fn();
  const escape = () =>
    fireEvent(
      screen.getByRole('header', { name: 'Sign out?' }),
      'accessibilityEscape',
    );
  await render(sheet({ onClose }));
  await escape();
  expect(onClose).toHaveBeenCalledTimes(1);
  await screen.rerender(sheet({ onClose, busy: true }));
  await escape();
  await screen.rerender(sheet({ onClose, held: true, onHeldDismiss }));
  await escape();
  expect(onHeldDismiss).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});
test('the tick keeps what was changed', async () => {
  const onPress = jest.fn();
  await render(sheet({ done: { label: 'Save', onPress } }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});
test('opened long after its page came, it stays open', async () => {
  jest.useFakeTimers();
  await render(sheet({ open: false }));
  await act(async () => jest.advanceTimersByTime(900));
  await screen.rerender(sheet());
  await act(async () => jest.advanceTimersByTime(900));
  jest.useRealTimers();
  expect(native()).toMatchObject({ isOpen: true });
  screen.getByText('Your page stays live.');
});
test('half a screen tall, what it changes stays bright above it', async () => {
  await render(sheet({ half: true }));
  expect(native()).toMatchObject({
    detents: [0.54],
    largestUndimmedDetentIndex: -2,
  });
});
test('another way on stands where the tick would be', async () => {
  await render(
    sheet({
      way: { label: 'Get Pro', href: '/dashboard/pro' },
      done: { label: 'Done', onPress: () => undefined },
    }),
  );
  screen.getByRole('link', { name: 'Get Pro' });
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
});
