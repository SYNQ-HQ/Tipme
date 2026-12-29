import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { open } from './open';

const at = () => (screen as unknown as { getPathname(): string }).getPathname();
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  location.hash = '';
});
const signOutAnswers = (answer: () => Response) => {
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    /auth\/sign-out/.test(input)
      ? answer()
      : answerMadeUp(input, init)) as typeof fetch;
};
const signOut = async () => {
  await open('/dashboard/more');
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Sign out' }),
  );
  const buttons = await screen.findAllByRole('button', { name: 'Sign out' });
  await fireEvent.press(buttons.at(-1)!);
};

test.each([
  [
    'nobody answered',
    () => {
      throw new TypeError('Network request failed');
    },
  ],
  [
    'the server failed',
    () => Response.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 }),
  ],
])('%s: still signed in, and told so', async (_, answer) => {
  signOutAnswers(answer);
  await signOut();
  await screen.findByText(/We couldn’t sign you out/);
  expect(at()).toBe('/dashboard/more');
  // And it can be asked again.
  globalThis.fetch = answerMadeUp;
  const buttons = screen.getAllByRole('button', { name: 'Sign out' });
  await fireEvent.press(buttons.at(-1)!);
  await waitFor(() => expect(at()).toBe('/start'));
});
test('a visit the server had already ended is signed out', async () => {
  signOutAnswers(() =>
    Response.json({ error: { code: 'UNAUTHENTICATED' } }, { status: 401 }),
  );
  await signOut();
  await waitFor(() => expect(at()).toBe('/start'));
});
test('an invitation one person left unanswered is not the next person’s', async () => {
  location.hash = '#join=ABCDEFGHIJKLMNOP';
  await signOut();
  await waitFor(() => expect(at()).toBe('/start'));
  expect(location.hash).toBe('');
});
