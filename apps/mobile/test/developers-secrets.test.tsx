import '~/native/boot';
import * as Clipboard from 'expo-clipboard';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { APP, forgetAnswers } from './developers-help';
import { open, wordsOn } from './open';

let copy: jest.SpyInstance;
beforeEach(() => {
  localStorage.removeItem('tipme-developer-mode');
  copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
});
afterEach(() => {
  forgetAnswers();
  copy.mockRestore();
  writeAmountsHidden(false);
});

test('what the app earned is hidden with every other amount', async () => {
  writeAmountsHidden(true);
  await open(`/dashboard/developers/apps/${APP}?tab=earnings`);
  await screen.findByText('Ready to withdraw');
  expect(wordsOn(screen)).toContain('₦••••');
  // Only the fixed prices keep their figures.
  expect(wordsOn(screen)).not.toMatch(/₦\d/);
});
