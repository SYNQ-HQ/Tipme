import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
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
/** The iPhone asks with its own list of choices, whose first is to sign out. */
const choices = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
beforeEach(() => {
  choices.mockReset();
  choices.mockImplementation((_options, choose) => void choose(0));
});
const ask = async () => {
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Sign out' }),
  );
};
/** Android's question is a sheet, which stays while nobody has answered. */
const confirm = async () => {
  if (Platform.OS === 'ios') return;
  const buttons = await screen.findAllByRole('button', { name: 'Sign out' });
  await fireEvent.press(buttons.at(-1)!);
};
const signOut = async () => {
  await open('/dashboard/more');
  await ask();
  await confirm();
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
  if (Platform.OS === 'ios') await ask();
  else await confirm();
  await waitFor(() => expect(at()).toBe('/start'));
});
(Platform.OS === 'ios' ? test : test.skip)(
  'asked and thought better of, they stay signed in',
  async () => {
    choices.mockImplementation((_options, choose) => void choose(1));
    await signOut();
    expect(choices.mock.calls[0]![0]).toMatchObject({
      options: ['Sign out', 'Cancel'],
      destructiveButtonIndex: 0,
    });
    expect(at()).toBe('/dashboard/more');
  },
);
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
