import '~/native/boot';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { ActionSheetIOS, Platform } from 'react-native';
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
/** The iPhone asks with its own list of choices, whose first is to sign out; Android with a question. */
const choices = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
beforeEach(() => {
  choices.mockReset();
  choices.mockImplementation((_options, choose) => void choose(0));
});
const ask = async () => {
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Sign out' }),
  );
  if (Platform.OS === 'ios') return;
  const question = within(await screen.findByTestId('question'));
  await fireEvent.press(question.getByRole('button', { name: 'Sign out' }));
};
const signOut = async () => {
  await open('/dashboard/more');
  await ask();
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
  await ask();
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
