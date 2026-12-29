import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { Platform, Share } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { paperCode, paperCodeSvg } from '@/lib/qr-paper';
import { open, wordsOn } from './open';

const mockTaken = jest.fn(async () => 'file:///tmp/taken.png');
jest.mock('react-native-view-shot', () => ({
  captureRef: () => mockTaken(),
}));
const mockShared = jest.fn(async (..._: unknown[]) => undefined);
jest.mock('expo-sharing', () => ({
  shareAsync: (...what: unknown[]) => mockShared(...what),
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

const sent: { url: string; body: unknown }[] = [];
const plain = globalThis.fetch;
/** What the server answers instead, by path. */
let answers: Record<string, () => Promise<Response> | Response> = {};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
beforeEach(() => {
  sent.length = 0;
  answers = {};
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    const path = String(url).replace(/^https:\/\/[^/]+/, '');
    if (init?.method && init.method !== 'GET')
      sent.push({ url: path, body: JSON.parse(String(init.body ?? 'null')) });
    const own = Object.keys(answers).find((key) => path.startsWith(key));
    return own ? Promise.resolve(answers[own]!()) : plain(url, init);
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = plain;
});

test('My QR shows the page’s own code, its link and every way to pass it on', async () => {
  const screen = await open('/dashboard/qr');
  await screen.findByText('www.usetipme.xyz/@adaeze');
  for (const name of [
    'Show full screen',
    'Share',
    'Save picture',
    'Copy link',
    'Which link? Your page link',
  ])
    expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Print' })).toBeTruthy();
  expect(
    screen.getByLabelText('QR code for www.usetipme.xyz/@adaeze, Purple style'),
  ).toBeTruthy();
  expect(wordsOn(screen)).toContain('File for a print shop');
});

test('the drawn code is the website’s own drawing of the tagged link', async () => {
  const screen = await open('/dashboard/qr');
  await screen.findByText('www.usetipme.xyz/@adaeze');
  const drawn = paperCodeSvg(
    'https://www.usetipme.xyz/@adaeze?src=qr',
    paperCode('purple', null),
  );
  const modules = / d="(M[^"]{400,})"/.exec(drawn)?.[1];
  expect(modules).toBeTruthy();
  const paths: unknown[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    const { props, children } = (node ?? {}) as {
      props?: { d?: unknown };
      children?: unknown[];
    };
    if (props?.d) paths.push(props.d);
    children?.forEach(walk);
  };
  walk(screen.toJSON());
  expect(paths).toContain(modules);
});

test('a campaign’s code holds that campaign’s link', async () => {
  const screen = await open('/dashboard/qr?c=mirror');
  await screen.findByText('www.usetipme.xyz/@adaeze/mirror');
  expect(wordsOn(screen)).toContain(
    'Tips from this code count under this campaign.',
  );
});

test('a campaign that is gone says so and shows the page’s code, never a dead link', async () => {
  const screen = await open('/dashboard/qr?c=nowhere');
  await screen.findByText(
    'We couldn’t find that campaign, so this code opens your page.',
  );
  expect(wordsOn(screen)).toContain('www.usetipme.xyz/@adaeze');
  expect(wordsOn(screen)).not.toContain('/nowhere');
});

test('what is shared is a picture named for the page, with its link; closing the sheet says nothing', async () => {
  const share = jest.spyOn(Share, 'share').mockResolvedValue({
    action: Share.dismissedAction,
    activityType: undefined,
  });
  const screen = await open('/dashboard/qr?c=mirror');
  await screen.findByText('www.usetipme.xyz/@adaeze/mirror');
  await fireEvent.press(screen.getByRole('button', { name: 'Share' }));
  const url = 'file:///cache/tipme-adaeze-mirror-qr.png';
  // Android's sheet takes a file alone.
  if (Platform.OS === 'ios') {
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(share.mock.calls[0]?.[0]).toEqual({
      url,
      message: 'https://www.usetipme.xyz/@adaeze/mirror',
    });
  } else {
    await waitFor(() =>
      expect(mockShared).toHaveBeenCalledWith(url, { mimeType: 'image/png' }),
    );
  }
  expect(wordsOn(screen)).not.toContain('Picture saved');
  mockTaken.mockRejectedValueOnce(new Error('no picture'));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Save picture' }).props
        .accessibilityState,
    ).toMatchObject({ disabled: false }),
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Save picture' }));
  await screen.findAllByText('We couldn’t make the picture. Please try again.');
});

test('a colour is saved as it is tapped, and put back in words when it is refused', async () => {
  const screen = await open('/dashboard/qr');
  await screen.findByText('www.usetipme.xyz/@adaeze');
  await fireEvent.press(screen.getByRole('radio', { name: 'All black' }));
  await screen.findAllByText('Colour saved');
  expect(sent).toEqual([
    { url: '/v1/me/profile', body: { qrCodeColour: 'black' } },
  ]);
  answers = {
    '/v1/me/profile': () => json({ error: { code: 'INTERNAL_ERROR' } }, 500),
  };
  await fireEvent.press(screen.getByRole('radio', { name: 'Black' }));
  await screen.findAllByText('We couldn’t save that. Please try again.');
  expect(
    screen.getByRole('radio', { name: 'Black' }).props.accessibilityState,
  ).toMatchObject({ checked: false });
});

test('a Pro design on a Free page is a preview: never saved, shared or printed', async () => {
  const profile = await apiFetch<object>('/v1/me/profile');
  answers = {
    '/v1/me/profile': () =>
      json({ data: { ...(profile.ok ? profile.data : {}), plan: 'free' } }),
    '/v1/me/qr-art/': () => json({ error: { code: 'INTERNAL_ERROR' } }, 500),
    '/v1/me/qr-art': () =>
      json({
        data: {
          items: [
            {
              id: 'jewel',
              name: 'Jewel',
              kind: 'style',
              locked: true,
              thumb: '/v1/me/qr-art/thumbs/jewel.png',
              note: null,
            },
          ],
        },
      }),
  };
  const screen = await open('/dashboard/qr');
  await fireEvent.press(
    await screen.findByRole('radio', { name: 'Jewel (Pro)' }),
  );
  await screen.findByText('Jewel is a Pro design');
  expect(sent).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Print' })).toBeNull();
  // The server couldn't draw it: said, with a way to try again.
  await screen.findByText('That didn’t draw');
  await fireEvent.press(
    screen.getByRole('button', { name: 'Use a free style' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy(),
  );
});

test('a design is shown and saved as its own picture shows it, whatever colour was chosen before', async () => {
  const drawn: string[] = [];
  answers = {
    '/v1/me/qr-art/jewel.png': () => new Response('png'),
    '/v1/me/qr-art': () =>
      json({
        data: {
          items: [
            {
              id: 'jewel',
              name: 'Jewel',
              kind: 'style',
              locked: false,
              thumb: '/v1/me/qr-art/thumbs/jewel.png',
              note: null,
            },
          ],
        },
      }),
  };
  const asked = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    if (/\/qr-art\/\w+\.png/.test(String(url))) drawn.push(String(url));
    return asked(url, init);
  }) as typeof fetch;
  const screen = await open('/dashboard/qr');
  await screen.findByText('www.usetipme.xyz/@adaeze');
  await fireEvent.press(screen.getByRole('radio', { name: 'All black' }));
  await screen.findAllByText('Colour saved');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Jewel' }));
  await screen.findAllByText('Style saved');
  expect(drawn.filter((url) => url.includes('jewel.png'))).not.toHaveLength(0);
  expect(drawn.filter((url) => url.includes('colour='))).toEqual([]);
  expect(sent.at(-1)).toEqual({
    url: '/v1/me/profile',
    body: { qrStyle: 'jewel', qrCodeColour: null },
  });
  // A colour can still be put on the design afterwards.
  await fireEvent.press(
    screen.getByRole('radio', { name: 'Black with purple corners' }),
  );
  await waitFor(() =>
    expect(drawn.at(-1)).toMatch(/jewel\.png.*colour=classic/),
  );
});

test('a design that couldn’t be saved leaves the style and the colour as they were', async () => {
  const screen = await open('/dashboard/qr');
  await screen.findByText('www.usetipme.xyz/@adaeze');
  await fireEvent.press(screen.getByRole('radio', { name: 'All black' }));
  await screen.findAllByText('Colour saved');
  answers = {
    '/v1/me/profile': () => json({ error: { code: 'INTERNAL_ERROR' } }, 500),
  };
  await fireEvent.press(screen.getByRole('radio', { name: 'Night' }));
  await screen.findAllByText('We couldn’t save the style. Please try again.');
  expect(
    screen.getByRole('radio', { name: 'All black' }).props.accessibilityState,
  ).toMatchObject({ checked: true });
});
