import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';

import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { barMenu } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/tips.json';
import { onIphone, open, wordsOn } from './open';
import { Ask } from '~/ui/ask';
import { heldChoices } from './pull';
import { typeSearch } from './typed-search';

// Tips as the iPhone has them (the board, batches 20 and 21): rows by date, what can be done with one held or
// swiped, a page for each, and a search of its own.
const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(() => {
  writeAmountsHidden(false);
  jest.restoreAllMocks();
});
const NOTE = 'Merry Christmas from all of us.';
const noted = recorded.items.find((tip) => tip.note === NOTE);
if (!noted) throw new Error('The recorded tips have lost their note');
const TIP = `/dashboard/tips/${noted.tipId}`;
/** Home is mounted behind the tab, and says some of the same. */
const list = async () => within(await screen.findByTestId('tips'));
const page = async () => within(await screen.findByTestId('one-tip'));
const hold = async (title: string) => {
  const [choice] = heldChoices(title);
  if (!choice) throw new Error(`Nothing here offers “${title}”`);
  await choice.press();
};
/** Answers the phone's own question by pressing `answer`. */
const asked = (answer: string) =>
  jest.spyOn(Ask, 'alert').mockImplementation((_title, _body, buttons) => {
    void act(async () =>
      buttons?.find((one) => one.text === answer)?.onPress?.(),
    );
  });

describe('the list', () => {
  test('tips stand by date with what was kept of them', async () => {
    const [newest, older] = recorded.items;
    const now = Date.now();
    server.answers['GET /v1/me/tips?status=all&limit=33'] = () =>
      json({
        data: {
          items: [
            { ...newest, at: new Date(now).toISOString() },
            { ...older, at: new Date(now - 40 * 86_400_000).toISOString() },
          ],
          nextCursor: null,
        },
      });
    await open('/dashboard/tips');
    const tips = await list();
    await tips.findByText('Femi');
    const [today, before] = tips.getAllByRole('header');
    expect(today).toHaveTextContent('Today');
    expect(before).toBeTruthy();
    expect(tips.getAllByText('₦4,850')).toHaveLength(2);
    // Said by the groups and the menu: not a line of counts as well.
    expect(wordsOn(screen)).not.toMatch(/16 tips|You kept/);
  });
  // Android's choices and its three buttons: today.android.test.tsx.
  onIphone(
    'the button at the top shows only some of them, and all of them again',
    async () => {
      await open('/dashboard/tips');
      const tips = await list();
      await tips.findByText('Femi');
      await waitFor(() =>
        expect(barMenu(/^Filter/)?.items).toMatchObject([
          { title: 'All tips', state: 'on', subtitle: '16' },
          { title: 'With a note', state: 'off', subtitle: '8' },
          { title: 'Anonymous', state: 'off', subtitle: '5' },
        ]),
      );
      await act(async () => barMenu(/^Filter/)?.choose('With a note'));
      await waitFor(() => expect(tips.queryByText('Femi')).toBeNull());
      await tips.findByText(NOTE);
      expect(barMenu(/^Filter/)?.name).toBe('Filter, with a note');
      await fireEvent.press(
        tips.getByRole('button', { name: 'Show all tips' }),
      );
      await tips.findByText('Femi');
    },
  );
  test('a tip opens on a page of its own, in this tab', async () => {
    await open('/dashboard/tips');
    const tips = await list();
    await fireEvent.press(await tips.findByRole('button', { name: /Merry/ }));
    await (await page()).findByText(NOTE);
    expect(screen).toHavePathname(TIP);
    expect(screen).toHaveSegments([
      'dashboard',
      '(tabs)',
      '(tips)',
      'tips',
      '[tipId]',
    ]);
  });
  test('no tips yet, and the one thing to do about it', async () => {
    server.answers['GET /v1/me/tips?status=all&limit=33'] = () =>
      json({ data: { items: [], nextCursor: null } });
    await open('/dashboard/tips');
    const tips = await list();
    await tips.findByText('No tips yet');
    expect(tips.getByRole('button', { name: 'Share link' })).toBeVisible();
    expect(barMenu(/^Filter/)).toBeNull();
  });
  test('a list that can’t be read says so and offers another try', async () => {
    const path = 'GET /v1/me/tips?status=all&limit=33';
    server.answers[path] = () => refused('INTERNAL_ERROR');
    await open('/dashboard/tips');
    const tips = await list();
    await tips.findByText('That didn’t load');
    delete server.answers[path];
    await fireEvent.press(tips.getByRole('button', { name: 'Try again' }));
    await tips.findByText('Femi');
  });
});

describe('a note', () => {
  test('is hidden from the list only once it is asked and the server has done it', async () => {
    await open('/dashboard/tips');
    const tips = await list();
    await tips.findByText(NOTE);
    const ask = asked('Cancel');
    await hold('Hide note');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(server.sent).toEqual([]);
    asked('Hide note');
    const hide = `POST /v1/me/tips/${noted.tipId}/message/hide`;
    server.answers[hide] = () => refused('INTERNAL_ERROR');
    await hold('Hide note');
    await screen.findByText('That didn’t work. Try again.');
    expect(tips.getByText(NOTE)).toBeVisible();
    delete server.answers[hide];
    // Swiped aside, the row has the same behind it.
    const [newest] = tips.getAllByRole('button', { name: 'Hide this note' });
    if (newest) await fireEvent.press(newest);
    await waitFor(() => expect(tips.queryByText(NOTE)).toBeNull());
  });
  test('only a tip with one offers to copy, hide or report it', async () => {
    server.answers['GET /v1/me/tips?status=all&limit=33'] = () =>
      json({
        data: {
          items: recorded.items.filter((tip) => !tip.note).slice(0, 3),
          nextCursor: null,
        },
      });
    await open('/dashboard/tips');
    await (await list()).findByText('Femi');
    expect(heldChoices('Hide note')).toEqual([]);
    expect(heldChoices('Report note')).toEqual([]);
    expect(heldChoices('Something wrong?').length).toBe(3);
  });
  test('is reported with what is wrong with it, and leaves the list', async () => {
    await open('/dashboard/tips');
    const tips = await list();
    await tips.findByText(NOTE);
    await hold('Report note');
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/report-note'),
    );
    const sheet = within(await screen.findByTestId('report-note'));
    await fireEvent.press(
      sheet.getByRole('radio', { name: 'Spam or advertising' }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
    expect(server.sent.at(-1)).toEqual({
      url: `/v1/me/tips/${noted.tipId}/message/report`,
      body: { reason: 'spam' },
    });
    await waitFor(() => expect(tips.queryByText(NOTE)).toBeNull());
  });
});

describe('one tip', () => {
  test('its note, who sent it, what is kept and where it came from', async () => {
    await open(TIP);
    const tip = await page();
    await tip.findByText(NOTE);
    const words = wordsOn(screen);
    expect(words).toMatch(
      Platform.OS === 'ios'
        ? /Chukwuemeka.* tipped you\s+₦5,000/
        : /₦5,000\s+from\s+Chukwuemeka/,
    );
    expect(words).toMatch(/You keep ₦4,750/);
    expect(words).toMatch(/Came from Your page/);
    expect(words).not.toMatch(/partner|Bachs/i);
  });
  onIphone(
    'its note is hidden from the menu, and the page says so',
    async () => {
      await open(TIP);
      const tip = await page();
      await tip.findByText(NOTE);
      expect(barMenu('More')?.items.map((one) => one.title)).toEqual([
        'Copy note',
        'Hide note',
        'Report note',
      ]);
      asked('Hide note');
      await act(async () => barMenu('More')?.choose('Hide note'));
      await tip.findByText('You hid this note.');
      expect(tip.queryByText(NOTE)).toBeNull();
      expect(barMenu('More')).toBeNull();
      await act(async () => router.back());
      await waitFor(async () =>
        expect((await list()).queryByText(NOTE)).toBeNull(),
      );
    },
  );
  test('one still being checked says how far it got', async () => {
    const own = Object.values(recorded.details).find(
      (one) => one.tipId === noted.tipId,
    );
    server.answers[`GET /v1/me/tips/${noted.tipId}`] = () =>
      json({ data: { ...own, state: 'confirming' } });
    await open(TIP);
    const tip = await page();
    await tip.findByText('Being checked');
    expect(tip.getByText('Usually a few minutes')).toBeVisible();
    expect(wordsOn(screen)).toMatch(
      Platform.OS === 'ios' ? /is tipping you/ : /from\s+Chukwuemeka/,
    );
    expect(wordsOn(screen)).toMatch(/You’ll keep/);
  });
  test('a link to a tip that isn’t theirs says so and leads to the list', async () => {
    await open('/dashboard/tips/01a2afd1-0000-7000-8000-00000000ffff');
    const tip = await page();
    await tip.findByText('We couldn’t find that tip');
    await fireEvent.press(tip.getByRole('button', { name: 'See all tips' }));
    await (await list()).findByText('Femi');
  });
  test('hidden amounts are hidden here and on the list', async () => {
    writeAmountsHidden(true);
    await open(TIP);
    await (await page()).findByText(NOTE);
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
    await act(async () => router.back());
    await (await list()).findByText('Femi');
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  });
});

describe('search', () => {
  onIphone('before a word is typed it offers places to start', async () => {
    await open('/dashboard/find');
    const find = within(await screen.findByTestId('find'));
    await fireEvent.press(
      await find.findByRole('button', { name: /^Tips with a note/ }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/tips'));
    const tips = await list();
    await tips.findByText(NOTE);
    await waitFor(() => expect(tips.queryByText('Femi')).toBeNull());
  });
  onIphone(
    'it finds a name or a word of a note, and says when there is none',
    async () => {
      await open('/dashboard/find');
      const find = within(await screen.findByTestId('find'));
      await find.findByRole('button', { name: /^Tips with a note/ });
      await typeSearch('sister');
      await find.findByText('Ifeoma');
      expect(find.getByText('1 tip')).toBeVisible();
      expect(find.queryByText('Femi')).toBeNull();
      // The word that matched is marked.
      expect(find.getByTestId('match')).toHaveTextContent('sister');
      await typeSearch('zebra');
      await find.findByText('No tips for “zebra”');
      await typeSearch('');
      await find.findByRole('button', { name: /^Tips with a note/ });
    },
  );
});
