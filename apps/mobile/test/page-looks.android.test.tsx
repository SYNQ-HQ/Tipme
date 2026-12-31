import '~/native/boot';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/me.json';
import { open, wordsOn } from './open';

// My QR, Page and what changes them on Android, as the board has them (batches 32 and 34).

const mockKept: string[] = [];
const mockPhone = {
  place: 'downloads' as string | null,
  asked: [] as string[][],
};
jest.mock('expo', () => {
  const real = jest.requireActual<typeof import('expo')>('expo');
  return {
    ...real,
    requireOptionalNativeModule: (name: string) =>
      name === 'PhoneFiles'
        ? {
            keep: async (...asked: string[]) => {
              mockPhone.asked.push(asked);
              return mockPhone.place;
            },
          }
        : real.requireOptionalNativeModule(name),
  };
});
jest.mock('react-native-view-shot', () => ({
  captureRef: async () => 'file:///tmp/taken.png',
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    name: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/');
      this.name = this.uri.split('/').at(-1)!;
    }
    move = async () => undefined;
    bytes = async () => new Uint8Array();
  }
  const Directory = {
    pickDirectoryAsync: async () => ({
      createFile: (name: string) => ({
        write: async () => void mockKept.push(name),
      }),
    }),
  };
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } };
});

const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  mockKept.length = 0;
  mockPhone.place = 'downloads';
  mockPhone.asked = [];
});
const LINK = 'usetipme.xyz/@adaeze';
const hidden = { includeHiddenElements: true };
const profile = (own: object) => {
  server.answers['GET /v1/me/profile'] = () =>
    json({ data: { ...recorded['/v1/me/profile'].data, ...own } });
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const RED = '#ba1a1a';

describe('My QR', () => {
  const qr = async () => {
    await open('/dashboard/qr');
    await screen.findByText(LINK);
  };

  test('shared, kept or copied from under the code, and not from the bar', async () => {
    const copied = jest
      .spyOn(Clipboard, 'setStringAsync')
      .mockResolvedValue(true);
    await qr();
    expect(barButton('Share your code')).toBeNull();
    const acts = within(screen.getByTestId('acts'));
    expect(
      acts.getAllByRole('button').map((one) => one.props.accessibilityLabel),
    ).toEqual(['Share your code', 'Save your code', `Copy link, ${LINK}`]);
    await fireEvent.press(button('Share your code'));
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(button('Save your code')).toBeEnabled());
    await fireEvent.press(button('Save your code'));
    // In Downloads, and nobody was asked for a folder.
    await screen.findByText('Saved to Downloads');
    expect(mockPhone.asked).toEqual([
      [
        expect.stringMatching(/^file:.*tipme-adaeze-qr\.png$/),
        'tipme-adaeze-qr.png',
        'image/png',
      ],
    ]);
    expect(mockKept).toEqual([]);
    await fireEvent.press(button(`Copy link, ${LINK}`));
    expect(copied).toHaveBeenCalledWith(expect.stringContaining('/@adaeze'));
  });

  test('an older phone, which can’t be given a file without asking, asks where', async () => {
    mockPhone.place = null;
    await qr();
    await fireEvent.press(button('Save your code'));
    await screen.findByText('Saved');
    expect(mockKept).toEqual(['tipme-adaeze-qr.png']);
  });

  test('what the code opens is chosen on a sheet, and the code follows', async () => {
    await qr();
    await fireEvent.press(
      await screen.findByRole('button', { name: /^Opens/ }),
    );
    await screen.findByText('What the code opens');
    expect(screen.getByRole('radio', { name: 'Your page' })).toBeChecked();
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Salon mirror. Campaign' }),
    );
    await screen.findByText(`${LINK}/mirror`);
    await waitFor(() =>
      expect(screen.queryByText('What the code opens')).toBeNull(),
    );
    screen.getByText('Tips from this code count under this campaign.');
  });

  test('a new campaign is made from there', async () => {
    await qr();
    await fireEvent.press(
      await screen.findByRole('button', { name: /^Opens/ }),
    );
    await fireEvent.press(
      await screen.findByRole('button', { name: 'New campaign' }),
    );
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/campaigns/new'),
    );
  });

  test('a design is kept with a tick, not a word', async () => {
    await qr();
    await fireEvent.press(screen.getByText('Design'));
    await screen.findByRole('radio', { name: 'Night' });
    expect(within(button('Done')).queryByText('Done')).toBeNull();
  });
});

describe('what changes the page', () => {
  test('a box has its name in it, and is red while what is in it can’t be', async () => {
    server.answers['GET /v1/handles/adaezehair/availability'] = () =>
      json({ data: { status: 'taken' } });
    await open('/dashboard/page/username');
    await fireEvent.changeText(
      await screen.findByLabelText('Username'),
      'adaezehair',
    );
    const box = within(screen.getByTestId('box Username'));
    box.getByText('Username', hidden);
    expect(screen.getByTestId('box Username')).not.toHaveStyle({
      borderColor: RED,
    });
    await barButton('Save')!.press();
    await screen.findByText(/That username is taken/);
    expect(screen.getByTestId('box Username')).toHaveStyle({
      borderColor: RED,
    });
  });

  test('a link that can’t be added turns its box red', async () => {
    await open('/dashboard/page/links/add');
    await fireEvent.changeText(
      await screen.findByLabelText('Link'),
      'linktr.ee/adaeze',
    );
    await barButton('Add')!.press();
    await waitFor(() =>
      expect(screen.getByTestId('box Link')).toHaveStyle({ borderColor: RED }),
    );
  });

  test('only the amount that is too small is red', async () => {
    profile({ plan: 'pro' });
    server.answers['PUT /v1/me/tip-amounts'] = () =>
      refused('VALIDATION_FAILED', 422);
    await open('/dashboard/page/amounts');
    await fireEvent.changeText(await screen.findByLabelText('First'), '500');
    await barButton('Save')!.press();
    await waitFor(() =>
      expect(screen.getByTestId('box First')).toHaveStyle({
        borderColor: RED,
      }),
    );
    expect(screen.getByTestId('box Second')).not.toHaveStyle({
      borderColor: RED,
    });
  });

  test('a link is changed or removed by pressing it, and the page says so', async () => {
    profile({
      plan: 'pro',
      links: [
        { platform: 'instagram', url: 'https://instagram.com/adaezehair' },
        { platform: 'tiktok', url: 'https://tiktok.com/@adaezehair' },
      ],
    });
    await open('/dashboard/page/links');
    await screen.findByText('Instagram');
    expect(wordsOn(screen)).toContain(
      'Drag to reorder. Tap one to change or remove it.',
    );
    expect(wordsOn(screen)).not.toMatch(/swipe/i);
  });
});
