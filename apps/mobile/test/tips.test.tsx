import '~/native/boot';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import recorded from './made-up/data/tips.json';
import { open, wordsOn } from './open';

const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));
/** Home is mounted behind the tab, and says some of the same. */
const list = async () => within(await screen.findByTestId('tips'));
const NOTE = 'Merry Christmas from all of us.';
const noted = recorded.items.find((tip) => tip.note === NOTE);
/** Every ask of this kind is refused by the server. */
const refuse = (what: RegExp) => {
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    what.test(input)
      ? new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR' } }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        })
      : answerMadeUp(input, init)) as typeof fetch;
};

test('Tips lists who tipped by date, with the counts, and finds one by its words', async () => {
  await open('/dashboard/tips');
  const tips = await list();
  await tips.findByText('Femi');
  const line = screen.getByTestId('tips-line');
  expect(line).toHaveTextContent(/16 tips/);
  expect(screen.getByRole('radio', { name: /^All 16/ })).toBeChecked();
  const search = screen.getByLabelText('Search names and notes');
  await fireEvent.changeText(search, 'sister');
  await waitFor(() => expect(tips.queryByText('Femi')).toBeNull());
  expect(tips.getByText('Ifeoma')).toBeTruthy();
  await fireEvent.changeText(search, 'zebra');
  await screen.findByText('Nothing matches');
  await press('Show all tips');
  await tips.findByText('Femi');
});

test('a note is hidden only after it is asked, and only once the server has done it', async () => {
  await open(`/dashboard/tips/${noted?.tipId}`);
  await screen.findByText('Hide note');
  const sheet = screen.getByTestId('tip-sheet');
  expect(sheet).toHaveTextContent(new RegExp(NOTE));
  refuse(/\/message\/hide$/);
  await press('Hide note');
  await screen.findByText('Hide this note?');
  await press('Hide it');
  await screen.findByText('That didn’t work. Please try again.');
  expect(screen.queryByText('You hid this note.')).toBeNull();
  globalThis.fetch = answerMadeUp;
  await press('Hide it');
  await screen.findByText('You hid this note.');
  expect(wordsOn(screen)).not.toContain(NOTE);
});

test('amounts that are hidden are hidden on the list and on one tip', async () => {
  writeAmountsHidden(true);
  await open(`/dashboard/tips/${noted?.tipId}`);
  await screen.findByText('Hide note');
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
});

test('a link to a tip that isn’t theirs says so and leaves the list', async () => {
  await open('/dashboard/tips/01a2afd1-0000-7000-8000-00000000ffff');
  await screen.findByText('We couldn’t find that tip');
  await press('See all tips');
  await (await list()).findByText('Femi');
});

test('a list that can’t be read says so and offers another try', async () => {
  refuse(/\/v1\/me\/tips(\?|$)/);
  await open('/dashboard/tips');
  const tips = await list();
  await tips.findByText('That didn’t load.');
  globalThis.fetch = answerMadeUp;
  await fireEvent.press(tips.getByRole('button', { name: 'Try again' }));
  await tips.findByText('Femi');
});
