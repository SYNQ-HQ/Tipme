import '~/native/boot';
import { ROUTES } from './open';
import { renderRouter, screen } from 'expo-router/testing-library';

test('the first screen offers a page or signing in, and nothing else', async () => {
  await renderRouter(ROUTES, { initialUrl: '/start' });
  await screen.findByRole('button', { name: 'Create your page' });
  const names = screen
    .getAllByRole('button')
    .map((one) => String(one.props.accessibilityLabel));
  expect(names).toEqual(['Create your page', 'Sign in']);
});
