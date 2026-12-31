import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { answer, forgetAnswers } from './developers-help';
import { open, wordsOn } from './open';
beforeEach(() => localStorage.removeItem('tipme-developer-mode'));
afterEach(forgetAnswers);

test('the tip button’s page: what it looks like, and what to paste', async () => {
  await open('/dashboard/developers/button');
  await waitFor(() => {
    const said = wordsOn(screen);
    for (const fact of ['Tip Adaeze', 'Most websites', 'Copy code'])
      expect(said).toContain(fact);
  });
});

test('Developers that isn’t open here says so and offers nothing', async () => {
  answer('GET', '/overview', () => ({ status: 404, error: { code: 'X' } }));
  await open('/dashboard/developers/keys');
  await screen.findByText('Developer tools aren’t open yet');
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
});
