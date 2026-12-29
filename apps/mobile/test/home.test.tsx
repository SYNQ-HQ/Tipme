import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { open, wordsOn } from './open';

test('Home says what is ready to withdraw, and who tipped', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  const words = wordsOn(screen);
  expect(words).toContain('₦72,400');
  expect(words).toContain('Merry Christmas from all of us.');
});
test('hiding amounts hides every one of them', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(wordsOn(screen)).toContain('₦72,400');
});
test('coming back to Home reads the balance again', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  const asked = jest.spyOn(globalThis, 'fetch');
  const balances = () =>
    asked.mock.calls.filter(([to]) => String(to).endsWith('/v1/me/dashboard'))
      .length;
  await act(async () => router.push('/dashboard/earnings'));
  const before = balances();
  await act(async () => router.back());
  await waitFor(() => expect(balances()).toBeGreaterThan(before));
});
test('only the tab with something to fix is marked', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  type Drawn = {
    props?: { badgeValue?: string };
    children?: unknown[] | null;
  } | null;
  const marks = (node: Drawn): string[] => [
    ...(node?.props?.badgeValue ? [node.props.badgeValue] : []),
    ...(node?.children ?? []).flatMap((child) => marks(child as Drawn)),
  ];
  // Adaeze has no recovery email yet: that is in Settings, under More. The iPhone has no More: Home says it.
  expect(marks(screen.toJSON() as Drawn)).toEqual(
    Platform.OS === 'ios' ? [] : ['!'],
  );
});
