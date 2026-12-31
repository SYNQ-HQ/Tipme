import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/me.json';
import { onIphone, open, wordsOn } from './open';
import { linkOf, sharedPictures } from './shared-picture';
import { pullChoice } from './pull';

jest.mock('react-native-view-shot', () => ({
  captureRef: async () => 'file:///tmp/taken.png',
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/');
    }
    move() {
      return Promise.resolve();
    }
  }
  return { File, Directory: File, Paths: { cache: { uri: 'file:///cache' } } };
});

const server = stubServer();
beforeEach(() => localStorage.clear());
type Screen = Awaited<ReturnType<typeof open>>;
const LINK = 'usetipme.xyz/@adaeze';
const PATCH = 'PATCH /v1/me/profile';
const saved = () => server.sent.filter((one) => one.url === '/v1/me/profile');
const jewel = (locked: boolean) => ({
  'GET /v1/me/qr-art': () =>
    json({
      data: {
        items: [
          {
            id: 'jewel',
            name: 'Jewel',
            kind: 'style',
            locked,
            thumb: '/v1/me/qr-art/thumbs/jewel.png',
            note: null,
          },
        ],
      },
    }),
});
const qr = async (path = '/dashboard/qr', link = LINK) => {
  const screen = await open(path);
  await screen.findByText(link);
  return screen;
};
const press = async (screen: Screen, name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const pick = async (screen: Screen, name: string) =>
  fireEvent.press(await screen.findByRole('radio', { name }));
const design = async (screen: Screen) => {
  await fireEvent.press(screen.getByText('Design'));
  await screen.findByRole('radio', { name: 'Night' });
};
// Words this large make the two parts buttons, not the phone's own control.
const colours = (screen: Screen) => pick(screen, 'Colours');

test('the code first, its link, and what can be done with it', async () => {
  const screen = await qr();
  screen.getByLabelText('QR code for www.usetipme.xyz/@adaeze, Purple style');
  screen.getByRole('button', { name: 'Show full screen' });
  screen.getByRole('button', { name: 'Share your code' });
  const words = wordsOn(screen);
  expect(words).toMatch(/Opens\s+Your page/);
  expect(words).toMatch(/Design\s+Purple/);
  for (const row of ['Print', 'Campaigns']) expect(words).toContain(row);
});

test('the drawn code is the website’s own drawing of the tagged link', async () => {
  const screen = await qr();
  const drawn = paperCodeSvg(
    'https://www.usetipme.xyz/@adaeze?src=qr',
    paperCode('purple', null),
  );
  const modules = / d="(M[^"]{400,})"/.exec(drawn)?.[1];
  expect(modules).toBeTruthy();
  expect(
    screen.container.queryAll((one) => one.props.d === modules).length,
  ).toBeGreaterThan(0);
});

onIphone(
  'Opens is a menu of the page and each campaign, and the code follows it',
  async () => {
    const screen = await qr();
    await waitFor(() => expect(pullChoice('Salon mirror')).not.toBeNull());
    expect(pullChoice('Your page')?.on).toBe(true);
    expect(pullChoice('New campaign')?.all.at(-1)).toBe('New campaign');
    await pullChoice('Salon mirror')?.press();
    await screen.findByText(`${LINK}/mirror`);
    screen.getByLabelText(/QR code for www.usetipme.xyz\/@adaeze\/mirror/);
    await screen.findByText('Tips from this code count under this campaign.');
    await pullChoice('New campaign')?.press();
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/campaigns/new'),
    );
  },
);

test('a campaign that is gone says so and shows the page’s code, never a dead link', async () => {
  const screen = await qr('/dashboard/qr?c=nowhere');
  await screen.findByText(
    'We couldn’t find that campaign, so this code opens your page.',
  );
  expect(wordsOn(screen)).not.toContain('/nowhere');
});

test('what is shared is a picture named for the page, with its link', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({
    action: Share.dismissedAction,
    activityType: undefined,
  });
  const screen = await qr('/dashboard/qr?c=mirror', `${LINK}/mirror`);
  await press(screen, 'Share your code');
  await waitFor(() => expect(sharedPictures(share)).toHaveLength(1));
  expect(sharedPictures(share)[0]).toEqual({
    file: 'file:///cache/tipme-adaeze-mirror-qr.png',
    ...linkOf('https://www.usetipme.xyz/@adaeze/mirror'),
  });
});

test('on the whole screen the code is alone on white, until it is closed', async () => {
  const screen = await qr();
  await press(screen, 'Show full screen');
  const close = await screen.findByRole('button', { name: 'Close' });
  await fireEvent.press(close);
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull(),
  );
});

describe('Design', () => {
  test('only the code is seen above it, and the rest keeps its place: made shorter, the page would scroll back', async () => {
    server.answers['GET /v1/me/qr-art'] = jewel(true)['GET /v1/me/qr-art'];
    const screen = await qr();
    const rest = () =>
      ['Print', 'Campaigns', 'Show full screen'].map((words) =>
        screen.getByText(words, { includeHiddenElements: true }),
      );
    for (const one of rest()) expect(one).toBeVisible();
    await design(screen);
    for (const one of rest()) expect(one).not.toBeVisible();
    // A Pro design, on Free: there is no printing it, but the row stays till the sheet has gone.
    await pick(screen, 'Jewel (Pro)');
    expect(rest()).toHaveLength(3);
  });
  test('is tried on the code, and the tick keeps it all in one go', async () => {
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Night');
    await screen.findAllByLabelText(/Night style/);
    await colours(screen);
    await pick(screen, 'All black');
    await pick(screen, 'White card');
    expect(saved()).toEqual([]);
    await press(screen, 'Done');
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]?.body).toEqual({
      qrStyle: 'night',
      qrCodeColour: 'black',
      qrCardColour: 'white',
    });
    await waitFor(() => expect(wordsOn(screen)).toMatch(/Design\s+Night/));
  });
  test('a free design brings the card it is drawn with; a card chosen after it is kept', async () => {
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Night');
    await press(screen, 'Done');
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]?.body).toEqual({
      qrStyle: 'night',
      qrCardColour: 'black',
    });
    await waitFor(() =>
      expect(screen.queryByRole('radio', { name: 'Night' })).toBeNull(),
    );
    // The one already chosen, touched again: its own card.
    await design(screen);
    await colours(screen);
    await pick(screen, 'White card');
    await pick(screen, 'Designs');
    await pick(screen, 'Night');
    await press(screen, 'Done');
    await waitFor(() => expect(wordsOn(screen)).toMatch(/Design\s+Night/));
    expect(saved()).toHaveLength(1);
  });
  test('the cross leaves it as it was', async () => {
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Night');
    await press(screen, 'Close');
    await waitFor(() =>
      expect(screen.queryAllByLabelText(/Night style/)).toEqual([]),
    );
    screen.getAllByLabelText(/Purple style/);
    expect(saved()).toEqual([]);
  });
  test('not saved, it says so and stays, with what was chosen', async () => {
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Night');
    server.answers[PATCH] = () => refused('INTERNAL_ERROR', 500);
    await press(screen, 'Done');
    await waitFor(() =>
      expect(wordsOn(screen)).toContain(
        'We couldn’t save that. Please try again.',
      ),
    );
    expect(
      screen.getByRole('radio', { name: 'Night' }).props.accessibilityState,
    ).toMatchObject({ checked: true });
  });
  test('a Pro design on Free can be looked at, and the way on is Pro', async () => {
    Object.assign(server.answers, jewel(true), {
      'GET /v1/me/profile': () =>
        json({ data: { ...recorded['/v1/me/profile'].data, plan: 'free' } }),
    });
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Jewel (Pro)');
    await screen.findByText('Jewel, a Pro design');
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Get Pro' }));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/pro'));
    expect(saved()).toEqual([]);
  });
  test('a new design comes in its own colours, whatever was chosen for the one before', async () => {
    Object.assign(server.answers, jewel(false), {
      'GET /v1/me/profile': () =>
        json({
          data: { ...recorded['/v1/me/profile'].data, qrCodeColour: 'black' },
        }),
    });
    const screen = await qr();
    await design(screen);
    await pick(screen, 'Jewel');
    await press(screen, 'Done');
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]?.body).toEqual({ qrStyle: 'jewel', qrCodeColour: null });
  });
});

test('with nothing changed, the tick only closes', async () => {
  const screen = await qr();
  await design(screen);
  await press(screen, 'Done');
  await act(async () => jest.advanceTimersByTimeAsync(800));
  expect(screen.queryByRole('radio', { name: 'Night' })).toBeNull();
  expect(saved()).toEqual([]);
});
