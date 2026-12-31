import '~/native/boot';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import { router } from 'expo-router';
import { apiDownload } from '@/lib/session-client';
import { Ask } from '~/ui/ask';
import { barButton, barMenu } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { tipArrives } from './made-up/arriving';
import me from './made-up/data/me.json';
import recorded from './made-up/data/tips.json';
import { open, wordsOn } from './open';

jest.mock('@/lib/session-client', () => ({
  ...jest.requireActual('@/lib/session-client'),
  apiDownload: jest.fn(async () => ({ ok: true })),
}));

// What someone opens every day on Android, as the board has it (batch 31): Home, a tip coming in, Tips, one tip.

const server = stubServer();
beforeEach(() => localStorage.clear());

const NOTE = 'Merry Christmas from all of us.';
const noted = Object.values(recorded.details).find(
  (one) => one.message === NOTE,
)!;
const hidden = { includeHiddenElements: true };
const home = async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
};

describe('Home', () => {
  test('the first of its two buttons is the wider', async () => {
    await home();
    const wide = (name: string) => {
      for (
        let up = screen.getByRole('button', { name }).parent;
        up;
        up = up.parent
      ) {
        const { flex } = ([up.props.style]
          .flat(9)
          .find((one) => (one as { flex?: number } | null)?.flex) ?? {}) as {
          flex?: number;
        };
        if (flex) return flex;
      }
    };
    await screen.findByRole('button', { name: 'Withdraw' });
    expect(wide('Withdraw')).toBe(1.6);
    expect(wide('Share link')).toBe(1);
  });

  test('the week leads to Earnings by its name', async () => {
    await home();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Earnings, This week' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/earnings'));
  });

  test('what to get ready says how far they are, and shows it', async () => {
    const nothing = Object.fromEntries(
      ['availableMinor', 'today', 'yesterday', 'thisWeek', 'lastWeek'].map(
        (key) => [key, '0'],
      ),
    );
    server.answers['GET /v1/me/dashboard'] = () =>
      json({ data: { ...me['/v1/me/dashboard'].data, ...nothing } });
    server.answers['GET /v1/me/activity'] = () => json({ data: [] });
    server.answers['GET /v1/me/tips?limit=10'] = () =>
      json({ data: { items: [], nextCursor: null } });
    await open('/dashboard');
    const setup = within(await screen.findByTestId('home-setup'));
    const said = setup.getByRole('header').props.children as string;
    const [, done, all] = /^Get ready, (\d) of (\d) done$/.exec(said)!;
    expect(setup.getByTestId('setup-line', hidden)).toHaveStyle({
      width: `${Math.round((Number(done) / Number(all)) * 100)}%`,
    });
    expect(setup.queryAllByLabelText(/\. Done$/)).toHaveLength(Number(done));
  });
});

describe('a tip arrives', () => {
  test('while Home is open it has the whole screen until it is pressed, and then the note’s card', async () => {
    await home();
    await act(async () => tipArrives());
    const moment = within(
      await screen.findByTestId('tip-moment', {}, { timeout: 5_000 }),
    );
    expect(moment.getByText('Halima tipped you')).toBeOnTheScreen();
    expect(moment.getByText(/For the bridal look/)).toBeOnTheScreen();
    await fireEvent.press(
      moment.getByRole('button', {
        name: /^Halima tipped you ₦5,000\. For the bridal look/,
      }),
    );
    await waitFor(() => expect(screen.queryByTestId('tip-moment')).toBeNull());
    expect(
      screen.getByRole('button', {
        name: /For the bridal look.*Halima, just now$/s,
      }),
    ).toBeOnTheScreen();
    // Once: nothing brings the same one back.
    await act(async () => jest.advanceTimersByTimeAsync(2_000));
    expect(screen.queryByTestId('tip-moment')).toBeNull();
  }, 20_000);

  test('with amounts hidden it doesn’t give one away', async () => {
    await home();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
    await act(async () => tipArrives());
    const moment = within(
      await screen.findByTestId('tip-moment', {}, { timeout: 5_000 }),
    );
    expect(moment.queryByText(/₦|\d/)).toBeNull();
    expect(moment.getByRole('button').props.accessibilityLabel).not.toMatch(
      /₦|\d/,
    );
    await fireEvent.press(moment.getByRole('button'));
    await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  }, 20_000);

  test('over another page it says nothing', async () => {
    await home();
    await act(async () => router.push('/dashboard/earnings'));
    await act(async () => tipArrives());
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    expect(screen.queryByTestId('tip-moment')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/tipped you/);
    // Nor once they are back: its note has the card by then.
    await act(async () => router.back());
    await screen.findByRole('button', { name: /For the bridal look/ });
    expect(screen.queryByTestId('tip-moment')).toBeNull();
  }, 20_000);
});

describe('Tips', () => {
  test('its rows are handled one way from the start: changing that when the days come in closes the app', async () => {
    // The phone's own list loses the rows it was hiding if it is told to stop hiding them, and then can't be added to.
    const ways = new Set<unknown>();
    await open('/dashboard/tips');
    const hides = () => {
      const list = screen.getByTestId('tips').props as {
        removeClippedSubviews?: boolean;
        stickyHeaderIndices?: number[];
      };
      ways.add(
        (list.removeClippedSubviews ?? true) &&
          !list.stickyHeaderIndices?.length,
      );
      return list.stickyHeaderIndices?.length ?? 0;
    };
    hides();
    await screen.findAllByText(/Femi/);
    expect(hides()).toBeGreaterThan(0);
    expect([...ways]).toEqual([false]);
  });

  test('which are shown is chosen over the list, each choice with its count', async () => {
    await open('/dashboard/tips');
    await screen.findByText('Femi');
    expect(barMenu(/^Filter/)).toBeNull();
    const chips = within(screen.getByTestId('choose Which tips'));
    await waitFor(() =>
      expect(
        chips.getAllByRole('radio').map((one) => one.props.accessibilityLabel),
      ).toEqual(['All, 16', 'With a note, 8', 'Anonymous, 5']),
    );
    expect(chips.getByRole('radio', { name: 'All, 16' })).toBeChecked();
    await fireEvent.press(chips.getByRole('radio', { name: 'With a note, 8' }));
    await waitFor(() => expect(screen.queryByText('Femi')).toBeNull());
    await screen.findByText(NOTE);
    await fireEvent.press(chips.getByRole('radio', { name: 'All, 16' }));
    await screen.findByText('Femi');
  });

  test('the file of them is in the bar', async () => {
    await open('/dashboard/tips');
    await screen.findByText('Femi');
    await barButton('Download your tips')!.press();
    await waitFor(() =>
      expect(apiDownload).toHaveBeenCalledWith(
        '/v1/me/exports/tips.csv',
        expect.stringMatching(/^tipme-tips-/),
      ),
    );
  });

  test('a file that can’t be made says so', async () => {
    jest
      .mocked(apiDownload)
      .mockResolvedValueOnce({ ok: false } as Awaited<
        ReturnType<typeof apiDownload>
      >);
    await open('/dashboard/tips');
    await screen.findByText('Femi');
    await barButton('Download your tips')!.press();
    await screen.findByText('We couldn’t prepare the file. Please try again.');
  });

  test('with no tips there is nothing to choose or download', async () => {
    server.answers['GET /v1/me/tips?status=all&limit=33'] = () =>
      json({ data: { items: [], nextCursor: null } });
    await open('/dashboard/tips');
    await screen.findByText('No tips yet');
    expect(screen.queryByTestId('choose Which tips')).toBeNull();
    expect(barButton('Download your tips')).toBeNull();
  });
});

describe('one tip', () => {
  const TIP = `/dashboard/tips/${noted.tipId}`;
  test('how much, from whom, what they wrote, and what to do with that in sight', async () => {
    await open(TIP);
    await screen.findByText(NOTE);
    expect(screen.getByRole('header', { name: 'Tip' })).toBeOnTheScreen();
    expect(screen.getByText('₦5,000')).toBeOnTheScreen();
    const acts = within(screen.getByTestId('acts'));
    expect(
      acts.getAllByRole('button').map((one) => one.props.accessibilityLabel),
    ).toEqual(['Copy note', 'Hide note', 'Report note']);
    expect(barMenu('More')).toBeNull();
    await fireEvent.press(acts.getByRole('button', { name: 'Report note' }));
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/report-note'),
    );
  });

  test('its note is hidden from there, and the page says so', async () => {
    await open(TIP);
    await screen.findByText(NOTE);
    const ask = jest
      .spyOn(Ask, 'alert')
      .mockImplementation((_title, _body, buttons) => {
        buttons?.find((one) => one.text === 'Hide note')?.onPress?.();
      });
    await fireEvent.press(screen.getByRole('button', { name: 'Hide note' }));
    await screen.findByText('You hid this note.');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.queryByTestId('acts')).toBeNull();
    ask.mockRestore();
  });

  test('one that can’t be read offers another try', async () => {
    server.answers[`GET /v1/me/tips/${noted.tipId}`] = () =>
      refused('INTERNAL_ERROR');
    await open(TIP);
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByTestId('acts')).toBeNull();
  });
});
