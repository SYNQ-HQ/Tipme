import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { API } from './business-help';
import { ORG } from './giving-help';
import { json, refused, stubServer } from './growing-server';
import { answerFrom } from './made-up/answer';
import { PARTS } from './made-up/parts';
import { open } from './open';
import { pullChoice } from './pull';
import { at, button, type, words } from './seen';

/** A logo on the two add forms (the board, batch 45): chosen if they like, sent once the place is made. */

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => ({
    canceled: false,
    assets: [{ uri: 'file:///chosen.png', mimeType: 'image/png' }],
  }),
}));
jest.mock('expo-image-manipulator', () => {
  const picture = {
    width: 600,
    height: 600,
    saveAsync: async () => ({
      uri: 'file:///cut.png',
      width: 600,
      height: 600,
    }),
  };
  const work: Record<string, () => unknown> = {
    crop: () => work,
    resize: () => work,
    renderAsync: async () => picture,
  };
  return {
    SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
    ImageManipulator: { manipulate: () => work },
  };
});
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    size = 1000;
    type = 'image/png';
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/');
    }
  }
  return { File, Directory: File, Paths: { cache: { uri: 'file:///cache' } } };
});

const server = stubServer();
afterEach(() => say(''));
const sentTo = (path: string) => server.sent.filter(({ url }) => url === path);
/** Chosen on the phone, and kept as it opens. */
const chooseLogo = async () => {
  await button('Add a logo');
  await pullChoice('Choose photo', { on: 'top' })!.press();
  await fireEvent.press(await screen.findByRole('button', { name: 'Save' }));
  await button('Change your logo');
};
const LOGO = expect.objectContaining({ uri: 'file:///cut.png' });

describe('a new business', () => {
  const PATH = '/v1/me/businesses';
  const fill = async () => {
    const made = (await (await answerFrom(PARTS, API)).json()) as {
      data: object;
    };
    const named = { ...made.data, name: 'Bukka & Co' };
    server.answers[`POST ${PATH}`] = () => json({ data: named }, 201);
    server.answers[`PUT ${API}/logo`] = () => json({ data: named });
    await open('/dashboard/business/apply');
    await type('Business name', 'Bukka & Co');
    await type('Place name', 'Yaba');
    await type('Place address', '3 Commercial Avenue, Yaba');
  };
  test('its logo goes with it, and only once it is made', async () => {
    await fill();
    await chooseLogo();
    expect(server.sent).toHaveLength(0);
    await barButton('Send')!.press();
    await words('Thanks. We’re checking Bukka & Co.');
    expect(sentTo(`${API}/logo`)).toEqual([{ url: `${API}/logo`, body: LOGO }]);
  });
  test('with none chosen, none is sent', async () => {
    await fill();
    await barButton('Send')!.press();
    await words('Thanks. We’re checking Bukka & Co.');
    expect(sentTo(`${API}/logo`)).toHaveLength(0);
  });
  test('taken off again before sending, none is sent', async () => {
    await fill();
    await chooseLogo();
    await pullChoice('Remove logo', { on: 'top' })!.press();
    await button('Add a logo');
    await barButton('Send')!.press();
    await words('Thanks. We’re checking Bukka & Co.');
    expect(sentTo(`${API}/logo`)).toHaveLength(0);
  });
  test('the logo doesn’t save: the business is still made, and they are told where to add it', async () => {
    await fill();
    server.answers[`PUT ${API}/logo`] = () => refused('INTERNAL_ERROR');
    await chooseLogo();
    await barButton('Send')!.press();
    await words(
      'We’re checking Bukka & Co. Its logo didn’t save. Add it in Details.',
    );
    expect(sentTo(PATH)).toHaveLength(1);
  });
});

describe('a new organisation', () => {
  const PATH = '/v1/me/giving/organisations';
  // The made-up church stands in for the one just made: its own place has to open.
  const LOGO_PATH = `${PATH}/${ORG}/logo`;
  const fill = async () => {
    server.answers[`POST ${PATH}`] = () =>
      json({ data: { id: ORG, name: 'Hope Chapel' } }, 201);
    server.answers[`PUT ${LOGO_PATH}`] = () => json({ data: { id: ORG } });
    await open('/dashboard/giving/register');
    await type('Organisation name', 'Hope Chapel');
    await chooseLogo();
  };
  test('its logo goes with it', async () => {
    await fill();
    await barButton('Send')!.press();
    await waitFor(() =>
      expect(sentTo(LOGO_PATH)).toEqual([{ url: LOGO_PATH, body: LOGO }]),
    );
    await at('/dashboard/giving');
  });
  test('the logo doesn’t save: the organisation is still made, and they are told where to add it', async () => {
    await fill();
    server.answers[`PUT ${LOGO_PATH}`] = () => refused('INTERNAL_ERROR');
    await barButton('Send')!.press();
    await at('/dashboard/giving');
    await words(
      'We’re checking Hope Chapel. Its logo didn’t save. Add it in Page.',
    );
    expect(sentTo(PATH)).toHaveLength(1);
  });
});

describe('a new developer app', () => {
  const PATH = '/v1/me/developer/apps';
  const fill = async () => {
    await open('/dashboard/dev/app');
    await type('Name', 'Salon till');
    await type('Website', 'https://salon.example.com');
    await type('Privacy', 'https://salon.example.com/privacy');
    await type('Go back to', 'https://salon.example.com/done');
    await fireEvent.press(
      await screen.findByRole('radio', { name: /^A phone or browser app/ }),
    );
  };
  test('its logo goes up first, and the app is made with it', async () => {
    await fill();
    await chooseLogo();
    expect(sentTo(`${PATH}/logo`)).toHaveLength(0);
    await barButton('Make')!.press();
    await words('Client id and secret');
    expect(sentTo(`${PATH}/logo`)).toEqual([
      { url: `${PATH}/logo`, body: LOGO },
    ]);
    expect(sentTo(PATH)[0]!.body).toMatchObject({ logoUploadId: 'demo-logo' });
  });
  test('with none chosen, or taken off again, it has none', async () => {
    await fill();
    await chooseLogo();
    await pullChoice('Remove logo', { on: 'top' })!.press();
    await button('Add a logo');
    await barButton('Make')!.press();
    await words('Client id and secret');
    expect(sentTo(`${PATH}/logo`)).toHaveLength(0);
    expect(sentTo(PATH)[0]!.body).toMatchObject({ logoUploadId: null });
  });
  test('a logo that is refused is said under it, and no app is made', async () => {
    await fill();
    server.answers[`PUT ${PATH}/logo`] = () => refused('INVALID_IMAGE', 422);
    await chooseLogo();
    await barButton('Make')!.press();
    await words(/JPEG, PNG or WebP/);
    expect(sentTo(PATH)).toHaveLength(0);
  });
});
