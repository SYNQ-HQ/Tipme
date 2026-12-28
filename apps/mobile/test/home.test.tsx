import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { open, wordsOn } from './open';

test('Home says what is ready to withdraw, who tipped, and that this is a demo', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  const words = wordsOn(screen);
  expect(words).toContain('₦72,400');
  expect(words).toContain('Merry Christmas from all of us.');
  expect(words).toContain('These people and amounts are made up.');
});
test('hiding amounts hides every one of them', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(wordsOn(screen)).toContain('₦72,400');
});
