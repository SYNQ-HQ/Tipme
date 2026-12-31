import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { stubServer } from './growing-server';
import { noPage } from './no-page';
import { open } from './open';

// A login with only a business has an account all the same: it is the one way to sign out.
const server = stubServer();
beforeEach(() => localStorage.clear());

test('a login with only a business can open its account, and stays there', async () => {
  noPage(server);
  await open('/dashboard/business');
  await act(async () => router.push('/dashboard/more'));
  // Every change of address asks again who this is, and may send them elsewhere.
  await act(async () => jest.advanceTimersByTimeAsync(500));
  expect(screen).toHavePathname('/dashboard/more');
  await waitFor(() =>
    expect(screen.getAllByText('Sign out').length).toBeGreaterThan(0),
  );
});
