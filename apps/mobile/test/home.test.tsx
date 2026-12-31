import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { router } from 'expo-router';
import { offerNoMore } from '~/alerts/alerts';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { tipArrives } from './made-up/arriving';
import { onIphone, flip, open, wordsOn } from './open';

// Home as the iPhone has it (the board, batches 20 and 21): the balance on purple, the two things people do
// with it, one thing to know at a time, and what came in.
const server = stubServer();
beforeEach(() => localStorage.clear());

type Drawn = {
  type?: string;
  props?: Record<string, unknown>;
  children?: unknown[] | null;
} | null;
const all = (node: unknown): NonNullable<Drawn>[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  const one = node as Drawn;
  if (!one || typeof one !== 'object') return [];
  return [one, ...(one.children ?? []).flatMap(all)];
};
type BarItem = {
  accessibilityLabel?: string;
  badge?: { value: string };
};
type Screen = Awaited<ReturnType<typeof open>>;
const barItems = (screen: Screen): BarItem[] =>
  all(screen.toJSON()).flatMap((one) =>
    one.type === 'RNSScreenStackHeaderConfig'
      ? ((one.props?.headerRightBarButtonItems as BarItem[] | undefined) ?? [])
      : [],
  );
const barTitles = (screen: Screen) =>
  all(screen.toJSON())
    .filter((one) => one.type === 'RNSScreenStackHeaderConfig')
    .map((one) => one.props?.title);
const home = async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  return screen;
};
const summary = (more: object) => () =>
  json({ data: { ...me['/v1/me/dashboard'].data, ...more } });
const days = (at: string, by = 0) =>
  new Date(Date.parse(at) + by * 86_400_000).toISOString();
const withdrawal = (state: string, at = new Date().toISOString()) => ({
  kind: 'withdrawal',
  id: `out-${state}`,
  at,
  amountMinor: '1995000',
  state,
  supporterLabel: null,
  bank: null,
});
const activity =
  (...rows: object[]) =>
  () =>
    json({ data: [...rows, ...me['/v1/me/activity'].data] });

test('the balance has the two things people do with it, and nothing else asks for a press', async () => {
  const screen = await home();
  await screen.findByRole('button', { name: 'Withdraw' });
  const words = wordsOn(screen);
  expect(words).toContain('Ready to withdraw');
  expect(words).toContain('₦72,400');
  expect(screen.getByRole('button', { name: 'Share link' })).toBeVisible();
  // Each of these has a place of its own on the iPhone.
  expect(words).not.toMatch(
    /Good (morning|afternoon|evening)|For your account|Your page is live|Edit page|Privacy/,
  );
});
onIphone('the bell and your own photo are in the phone’s bar', async () => {
  server.answers['GET /v1/me/notifications?unreadOnly=1'] = () =>
    json({ data: me['/v1/me/notifications'].data.slice(0, 2) });
  const screen = await home();
  await waitFor(() =>
    expect(barItems(screen).find((one) => one.badge)?.accessibilityLabel).toBe(
      'Notifications, 2 unread',
    ),
  );
  await fireEvent.press(screen.getByRole('link', { name: 'Your account' }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/more'));
});
test('Withdraw rises over Home', async () => {
  const screen = await home();
  await fireEvent.press(
    await screen.findByRole('button', { name: 'Withdraw' }),
  );
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
});
test('the newest note opens its tip, in this tab', async () => {
  const screen = await home();
  await fireEvent.press(
    await screen.findByRole('button', { name: /Merry Christmas from all/ }),
  );
  await waitFor(() =>
    expect(screen).toHaveSegments(
      expect.arrayContaining(['(home)', 'tips', '[tipId]']) as never,
    ),
  );
});
test('a bar of the week says its day and what was kept on it', async () => {
  server.answers['GET /v1/me/dashboard'] = summary({
    thisWeek: '956000',
    last7Days: [6, 5, 4, 3, 2, 1, 0].map((ago, i) => ({
      date: days(new Date().toISOString(), -ago).slice(0, 10),
      netMinor: String(i * 100_000),
    })),
  });
  const screen = await home();
  const week = within(await screen.findByTestId('home-week'));
  expect(week.getByText('Kept since Monday')).toBeVisible();
  const bars = week
    .getAllByRole('button')
    .filter((one) => /₦/.test(String(one.props.accessibilityLabel)));
  expect(bars).toHaveLength(7);
  await fireEvent.press(bars[2]!);
  expect(week.getByText('₦2,000')).toBeVisible();
  expect(week.queryByText('Kept since Monday')).toBeNull();
  // Pressed again, it is the week's.
  await fireEvent.press(bars[2]!);
  expect(week.getByText('Kept since Monday')).toBeVisible();
});
test('with amounts hidden no bar gives one away, by its height or its name', async () => {
  const screen = await home();
  const heights = () =>
    screen
      .getAllByTestId('home-bar')
      .map((one) => (one.props.style as { height: number }).height);
  expect(new Set(heights()).size).toBeGreaterThan(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(new Set(heights()).size).toBe(1);
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  const names = all(screen.toJSON()).map(
    (one) => one.props?.accessibilityLabel,
  );
  expect(names.join(' ')).not.toMatch(/₦\s?\d/);
  await fireEvent.press(screen.getByRole('button', { name: 'Hide amounts' }));
});
onIphone(
  'scrolled down, the bar says the balance; at the top it says nothing',
  async () => {
    const screen = await home();
    expect(barTitles(screen)).not.toContain('₦72,400');
    const scroll = (y: number) =>
      fireEvent.scroll(screen.getByTestId('home'), {
        nativeEvent: { contentOffset: { x: 0, y } },
      });
    await fireEvent(screen.getByTestId('hero'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 180 } },
    });
    await scroll(600);
    expect(barTitles(screen)).toContain('₦72,400');
    await scroll(0);
    expect(barTitles(screen)).not.toContain('₦72,400');
  },
);

describe('one thing to know at a time', () => {
  test('money on its way, and where to follow it', async () => {
    server.answers['GET /v1/me/activity'] = activity(withdrawal('processing'));
    const screen = await home();
    const card = within(await screen.findByTestId('home-now'));
    expect(card.getByText(/is on its way/)).toBeVisible();
    expect(wordsOn(screen)).not.toContain('Add a recovery email');
    await fireEvent.press(card.getByRole('button', { name: /on its way/ }));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
    expect(screen).toHaveSearchParams({
      follow: 'out-processing',
    });
  });
  test('a first withdrawal takes hours, as the page it was sent from said', async () => {
    const list = (...states: string[]) =>
      json({
        data: {
          items: states.map((state) => ({
            payoutId: `out-${state}`,
            requestedAt: new Date().toISOString(),
            paidAt: null,
            currency: 'NGN',
            amountMinor: '1995000',
            state,
            bank: { bankName: 'Kuda', last4: '4821' },
            parts: null,
          })),
          nextCursor: null,
        },
      });
    server.answers['GET /v1/me/activity'] = activity(withdrawal('processing'));
    server.answers['GET /v1/me/withdrawals'] = () => list('processing');
    const first = within(await (await home()).findByTestId('home-now'));
    await first.findByText('First withdrawals can take a few hours');
    expect(first.queryByText(/30 minutes/)).toBeNull();
  });
  test('and one after it, about half an hour', async () => {
    server.answers['GET /v1/me/activity'] = activity(withdrawal('processing'));
    const later = within(await (await home()).findByTestId('home-now'));
    await later.findByText(/30 minutes/);
  });
  test('money that came back', async () => {
    server.answers['GET /v1/me/activity'] = activity(withdrawal('failed'));
    const screen = await home();
    const card = within(await screen.findByTestId('home-now'));
    expect(card.getByText(/didn’t reach your bank/)).toBeVisible();
    expect(card.getByText(/Your money is back in your balance/)).toBeVisible();
    // The balance still says what can go.
    expect(wordsOn(screen)).toContain('Ready to withdraw');
  });
  test('a milestone, for its first week, with its switch', async () => {
    const moment = (at: string) => () =>
      json({
        data: [
          {
            id: 'moment-1',
            key: 'milestone.10',
            kind: 'milestone',
            title: '10 tips! People keep coming back to tip you.',
            sharedAt: null,
            createdAt: at,
          },
        ],
      });
    server.answers['GET /v1/me/moments'] = moment(new Date().toISOString());
    server.answers['POST /v1/me/moments/moment-1/share'] = () =>
      json({ data: {} });
    const screen = await home();
    // The question about notifications comes first, once.
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Not now' }),
    );
    await screen.findByText('10 tips');
    const card = within(screen.getByTestId('home-now'));
    expect(card.getByText('People keep coming back to tip you.')).toBeVisible();
    await flip(card.getByRole('switch'));
    await waitFor(() =>
      expect(server.sent.map(({ url }) => url)).toContain(
        '/v1/me/moments/moment-1/share',
      ),
    );
    // A week later Home has moved on.
    server.answers['GET /v1/me/moments'] = moment(
      days(new Date().toISOString(), -8),
    );
    const later = await home();
    await later.findByText('Add a recovery email');
    expect(wordsOn(later)).not.toContain('10 tips');
  });
  test('a milestone still on their page keeps its switch after its week, so it can be taken off', async () => {
    const ago = (by: number) => days(new Date().toISOString(), -by);
    server.answers['GET /v1/me/moments'] = () =>
      json({
        data: [
          {
            id: 'moment-1',
            key: 'milestone.10',
            kind: 'milestone',
            title: '10 tips! People keep coming back to tip you.',
            sharedAt: ago(7),
            createdAt: ago(8),
          },
        ],
      });
    server.answers['DELETE /v1/me/moments/moment-1/share'] = () =>
      json({ data: {} });
    offerNoMore('adaeze');
    const screen = await home();
    await screen.findByText('10 tips');
    const card = within(screen.getByTestId('home-now'));
    expect(
      // Said with the switch, not twice.
      card.getByText('For 14 days. It never shows what you were given', {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    await flip(card.getByRole('switch'));
    await waitFor(() =>
      expect(server.sent.map(({ url }) => url)).toContain(
        '/v1/me/moments/moment-1/share',
      ),
    );
  });
});

test('no tips yet: one way on, and what to get ready', async () => {
  const nothing = Object.fromEntries(
    ['availableMinor', 'today', 'yesterday', 'thisWeek', 'lastWeek'].map(
      (key) => [key, '0'],
    ),
  );
  server.answers['GET /v1/me/dashboard'] = summary(nothing);
  server.answers['GET /v1/me/activity'] = () => json({ data: [] });
  const screen = await open('/dashboard');
  await screen.findByText('Share your link to get your first tip');
  await screen.findByRole('button', { name: 'Share link' });
  expect(screen.getByRole('link', { name: 'Show QR' })).toBeVisible();
  const ready = within(screen.getByTestId('home-setup'));
  expect(ready.getByText('Print your QR code')).toBeVisible();
  // Adaeze has said what she does.
  expect(ready.getByLabelText('Say what you do. Done')).toBeVisible();
  expect(wordsOn(screen)).not.toMatch(/₦|Recent tips|This week/);
});
test('what didn’t load says so, and can be tried again', async () => {
  server.answers['GET /v1/me/dashboard'] = () => refused('BROKEN');
  const screen = await open('/dashboard');
  await screen.findByText('That didn’t load');
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  delete server.answers['GET /v1/me/dashboard'];
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await screen.findAllByText(/Femi/);
  expect(wordsOn(screen)).toContain('₦72,400');
});

// Android gives it the whole screen (today.android.test.tsx).
onIphone(
  'a tip arrives in its place: its note takes the card and nothing covers Home',
  async () => {
    const screen = await home();
    // The figure only climbs, and nothing under it comes and goes while the reads catch up.
    const seen: string[] = [];
    const caption = jest.fn();
    const look = () => {
      const words = wordsOn(screen);
      seen.push(/₦[\d,]+/.exec(words)?.[0] ?? '');
      if (/Your balance|Ready to withdraw by/.test(words)) caption(words);
    };
    await act(async () => tipArrives());
    for (let i = 0; i < 60; i += 1) {
      await act(async () => jest.advanceTimersByTimeAsync(20));
      look();
    }
    const worth = seen.map((text) => Number(text.replace(/[₦,]/g, '')));
    expect(worth).toEqual([...worth].sort((a, b) => a - b));
    expect(worth.some((one) => one > 72_400 && one < 77_250)).toBe(true);
    expect(caption).not.toHaveBeenCalled();
    const card = await screen.findByRole(
      'button',
      { name: /Just now.*For the bridal look/s },
      { timeout: 5_000 },
    );
    expect(card).toBeVisible();
    await screen.findAllByText('₦77,250', {}, { timeout: 5_000 });
    expect(screen.queryByTestId('tip-moment')).toBeNull();
    expect(screen.queryByTestId('tip-line')).toBeNull();
    // What had the card is in the list now.
    expect(
      within(screen.getByTestId('home-recent')).getByText('Femi'),
    ).toBeVisible();
  },
  20_000,
);
test('with its details hidden, a tip that comes is announced without them', async () => {
  const said = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => undefined);
  // It is a mock already, with what earlier tests announced.
  said.mockClear();
  server.answers['GET /v1/me/notification-preferences'] = () =>
    json({ data: { hideTipDetailsInPopups: true } });
  const screen = await home();
  await act(async () => tipArrives());
  await waitFor(() => expect(said).toHaveBeenCalledWith('You got a new tip'), {
    timeout: 5_000,
  });
  expect(said.mock.calls.flat().join(' ')).not.toMatch(/Halima|bridal|₦/);
  // Among the others, as any note is: nothing holds it up for the room to read.
  expect(screen.queryByRole('button', { name: /^Just now/ })).toBeNull();
  said.mockRestore();
}, 20_000);
test('a tip that comes while another page is open says nothing over it', async () => {
  const screen = await home();
  await act(async () => router.push('/dashboard/earnings'));
  await act(async () => tipArrives());
  await act(async () => jest.advanceTimersByTimeAsync(1_500));
  expect(wordsOn(screen)).not.toMatch(/tipped you/);
  await act(async () => router.back());
  await screen.findByRole('button', { name: /For the bridal look/ });
}, 20_000);

test('every withdrawal is one step from Home', async () => {
  server.answers['GET /v1/me/activity'] = activity(withdrawal('sent'));
  server.answers['GET /v1/me/withdrawals'] = () =>
    json({
      data: {
        items: ['sent', 'failed'].map((state) => ({
          payoutId: `out-${state}`,
          requestedAt: '2026-12-12T15:04:00.000Z',
          paidAt: null,
          currency: 'NGN',
          amountMinor: '1995000',
          state,
          bank: { bankName: 'Kuda', last4: '4821' },
          parts: null,
        })),
        nextCursor: null,
      },
    });
  const screen = await home();
  await fireEvent.press(
    await screen.findByRole('button', { name: /Withdrawals$/ }),
  );
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdrawals'));
  const list = within(await screen.findByTestId('withdrawals'));
  await list.findByText('Failed');
  expect(list.getByText('Back in your balance')).toBeVisible();
  await fireEvent.press(list.getByRole('button', { name: /Failed/ }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  expect(screen).toHaveSearchParams({ follow: 'out-failed' });
});

/** The phone reads the clock's colour from the screen that holds the tabs, never from inside them. */
const clock = (screen: Screen) =>
  all(screen.toJSON()).find(
    (one) =>
      one.type === 'RNSScreen' &&
      String(one.props?.screenId).startsWith('(tabs)'),
  )?.props?.statusBarStyle;
const scrolled = async (screen: Screen, y: number) => {
  await fireEvent(screen.getByTestId('hero'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 180 } },
  });
  await fireEvent.scroll(screen.getByTestId('home'), {
    nativeEvent: { contentOffset: { x: 0, y } },
  });
};
const backdrop = (screen: Screen) =>
  JSON.stringify(
    all(screen.toJSON()).find((one) => one.props?.testID === 'page')?.props
      ?.style,
  );

onIphone(
  'the clock is white while purple is behind it, and only then',
  async () => {
    const screen = await home();
    expect(clock(screen)).toBe('light');
    await scrolled(screen, 600);
    expect(clock(screen)).not.toBe('light');
    await scrolled(screen, 0);
    expect(clock(screen)).toBe('light');
    await act(async () => router.push('/dashboard/notifications'));
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/notifications'),
    );
    expect(clock(screen)).not.toBe('light');
  },
);
onIphone('scrolled down, no purple is left behind the bar', async () => {
  const screen = await home();
  expect(backdrop(screen)).toContain('#823cfb');
  await scrolled(screen, 600);
  expect(backdrop(screen)).not.toContain('#823cfb');
});

onIphone('and it stays white while a sheet stands over Home', async () => {
  const screen = await open('/dashboard');
  await screen.findAllByText(/Femi/);
  await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  // Over a sheet the phone asks neither the sheet nor the tabs, but the screen that holds them both.
  const outer = () =>
    all(screen.toJSON()).filter((one) => one.type === 'RNSScreen')[0]?.props;
  await waitFor(() => expect(outer()?.statusBarStyle).toBe('light'));
  expect(clock(screen)).toBe('light');
  // And it is the page's own again once the sheet has gone and the purple is out of sight.
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
  await scrolled(screen, 600);
  expect(clock(screen)).toBeUndefined();
  expect(outer()?.statusBarStyle).toBeUndefined();
});

test('with no bank yet, Add bank opens the sheet that asks where the money should go', async () => {
  server.answers['GET /v1/me/withdrawal-quote'] = () =>
    json({ data: { state: 'no_destination', inReview: false } });
  server.answers['GET /v1/me/payout-destination'] = () =>
    json({ data: { destination: null, bankChangesFrom: null } });
  const screen = await open('/dashboard');
  await fireEvent.press(await screen.findByText('Add bank'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  await screen.findByText('Where should your money go?');
});
