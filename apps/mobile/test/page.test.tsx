import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Platform, type AlertButton } from 'react-native';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/me.json';
import { flip, open, wordsOn } from './open';
import { pullChoice } from './pull';
import { Ask } from '~/ui/ask';

jest.mock('expo-web-browser', () => ({
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
  openBrowserAsync: jest.fn(async () => ({ type: 'opened' })),
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: async () => ({
    granted: false,
    canAskAgain: false,
  }),
}));

const server = stubServer();
beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());
type Screen = Awaited<ReturnType<typeof open>>;
const ADA = recorded['/v1/me/profile'].data;
// Android's words where they differ, as its own board has them.
const ANDROID = Platform.OS === 'android';
const CHANGE = ANDROID ? 'Save' : 'Change';
const HOW = ANDROID
  ? {
      many: 'Drag to reorder. Tap one to change or remove it.',
      one: 'Tap one to change or remove it.',
    }
  : { many: 'Drag to reorder, swipe to remove.', one: 'Swipe to remove.' };
const LINKS = [
  { platform: 'instagram', url: 'https://instagram.com/adaezehair' },
  { platform: 'tiktok', url: 'https://tiktok.com/@adaezehair' },
];
/** Her page, but for this; and what saving it answers. */
const page = (but: object, puts: Record<string, object> = {}) => {
  let now = { ...ADA, ...but };
  server.answers['GET /v1/me/profile'] = () => json({ data: now });
  for (const [to, then] of Object.entries(puts))
    server.answers[to] = () => {
      now = { ...now, ...then };
      return json({ data: now });
    };
};
/** An amount in a sentence is a piece of its own: the space around it counts once. */
const seen = (screen: Screen) => wordsOn(screen).replace(/ +/g, ' ');
const said = (screen: Screen, words: string) =>
  waitFor(() => expect(seen(screen)).toContain(words));
const sent = (url: string) =>
  server.sent.filter((one) => one.url === url).map((one) => one.body);
const save = async (name = 'Save') => {
  await waitFor(() => expect(barButton(name)?.off).toBe(false));
  await barButton(name)!.press();
};
const at = (screen: Screen, path: string) =>
  waitFor(() => expect(screen).toHavePathname(path));
/** What the phone asks, and answering it. */
const asks = () => {
  const spy = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
  return {
    spy,
    answer: async (label: string) => {
      await waitFor(() => expect(spy).toHaveBeenCalled());
      const buttons = spy.mock.lastCall?.[2] as AlertButton[];
      await act(async () =>
        buttons.find((one) => one.text === label)?.onPress?.(),
      );
    },
  };
};

test('Page says what each thing is set to', async () => {
  page({ links: LINKS });
  const screen = await open('/dashboard/page');
  await screen.findByText('usetipme.xyz/@adaeze');
  await said(screen, 'Design Linen');
  const words = seen(screen);
  for (const one of [
    'Adaeze Okon',
    'Username @adaeze',
    'Links 2',
    'Tip amounts ₦2,000 to ₦10,000',
    'Your thank-you Not written yet',
    'People can open it and tip you.',
  ])
    expect(words).toContain(one);
  expect(screen.getByRole('switch', { name: 'Page is live' })).toBeChecked();
});

test('the photo has a menu, and only a photo can be removed', async () => {
  const screen = await open('/dashboard/page');
  await screen.findByText('usetipme.xyz/@adaeze');
  expect(pullChoice('Choose photo')?.all).toEqual([
    'Choose photo',
    'Take photo',
  ]);
  screen.getByRole('button', { name: 'Add a photo' });
});

test('a camera that was refused is allowed in Settings', async () => {
  const { spy } = asks();
  const screen = await open('/dashboard/page');
  await screen.findByRole('button', { name: 'Add a photo' });
  await pullChoice('Take photo')!.press();
  await waitFor(() =>
    expect(spy.mock.lastCall?.[0]).toBe('TipMe can’t use your camera'),
  );
});

test('removing the photo tells the server, and the menu forgets it', async () => {
  page(
    { avatarPath: '/v1/avatars/0b5f3f5e-2f4e-4c55-9d57-0a1b2c3d4e5f/1.webp' },
    { 'DELETE /v1/me/avatar': { avatarPath: null } },
  );
  const screen = await open('/dashboard/page');
  await screen.findByRole('button', { name: 'Change photo' });
  expect(pullChoice('Remove photo')?.bad).toBe(true);
  await pullChoice('Remove photo')!.press();
  await screen.findByRole('button', { name: 'Add a photo' });
  expect(pullChoice('Remove photo')).toBeNull();
  expect(sent('/v1/me/avatar')).toHaveLength(1);
});

test('the page is off only once the server has saved it', async () => {
  const screen = await open('/dashboard/page');
  const own = () => screen.getByRole('switch', { name: 'Page is live' });
  await screen.findByRole('switch', { name: 'Page is live' });
  server.answers['PUT /v1/me/page/state'] = () => refused('INTERNAL_ERROR');
  await flip(own());
  await said(screen, 'We couldn’t change that. Please try again.');
  expect(own()).toBeChecked();
  server.answers = {};
  await flip(own());
  await said(screen, 'Nobody can open it or tip you.');
  expect(own()).not.toBeChecked();
});

test('a page TipMe paused can’t be put back live from here', async () => {
  page({ suspended: true, pageState: 'not_live' });
  const screen = await open('/dashboard/page');
  await said(
    screen,
    'TipMe has paused your page, so it can’t go live for now.',
  );
  expect(screen.getByRole('switch', { name: 'Page is live' })).toBeDisabled();
});

test('a username TipMe needs back is said first, and leads to choosing', async () => {
  page({
    usernameTakeBack: {
      kind: 'current',
      handle: 'adaeze',
      dueAt: '2027-01-12T09:00:00.000Z',
    },
  });
  const screen = await open('/dashboard/page');
  await said(screen, 'Choose a new username');
  await fireEvent.press(screen.getByRole('link', { name: 'Choose' }));
  await at(screen, '/dashboard/page/username');
});

test('the eye opens the real page over this one', async () => {
  const screen = await open('/dashboard/page');
  await screen.findByText('usetipme.xyz/@adaeze');
  await barButton('See your page')!.press();
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(
    expect.stringMatching(/\/@adaeze$/),
    expect.objectContaining({ dismissButtonStyle: 'close' }),
  );
});

test.each([
  ['page', '/dashboard/page'],
  ['photo', '/dashboard/page'],
  ['handle', '/dashboard/page/username'],
  ['links', '/dashboard/page/links'],
  ['tip-amounts', '/dashboard/page/amounts'],
  ['yours', '/dashboard/page/thanks'],
])(
  'the old address of %s still leads to it, with Page under it',
  async (part, to) => {
    const screen = await open(`/dashboard/settings/${part}`);
    await at(screen, to);
    if (to === '/dashboard/page') return;
    await act(async () => router.back());
    await at(screen, '/dashboard/page');
  },
);

describe('name and bio', () => {
  test('nothing to save until something is changed; then Page has the new name', async () => {
    const screen = await open('/dashboard/page');
    await fireEvent.press(await screen.findByText('Name and bio'));
    const name = await screen.findByLabelText('Name');
    expect(barButton('Save')?.off).toBe(true);
    await fireEvent.changeText(name, 'Ada Okon');
    await save();
    await at(screen, '/dashboard/page');
    await said(screen, 'Ada Okon');
    expect(sent('/v1/me/profile')).toMatchObject([{ displayName: 'Ada Okon' }]);
  });

  test('what the server won’t take is said under its field', async () => {
    const screen = await open('/dashboard/page/about');
    server.answers['PATCH /v1/me/profile'] = () =>
      json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'x',
            fields: ['displayName'],
          },
        },
        422,
      );
    await fireEvent.changeText(await screen.findByLabelText('Name'), '!');
    await save();
    await said(screen, 'Check the display name.');
    expect(screen).toHavePathname('/dashboard/page/about');
  });

  test('going back with changes asks first', async () => {
    const { spy, answer } = asks();
    const screen = await open('/dashboard/page/about');
    await fireEvent.changeText(await screen.findByLabelText('Bio'), 'Bridal');
    await act(async () => router.back());
    expect(spy.mock.lastCall?.[0]).toBe('Discard changes?');
    expect(screen).toHavePathname('/dashboard/page/about');
    await answer('Discard');
    await at(screen, '/dashboard/page');
    expect(server.sent).toEqual([]);
  });
});

describe('username', () => {
  const type = async (screen: Screen, name: string) => {
    await fireEvent.changeText(await screen.findByLabelText('Username'), name);
    await save(CHANGE);
  };
  test('is asked about before it is changed', async () => {
    const { spy, answer } = asks();
    server.answers['GET /v1/handles/adaeze_hair/availability'] = () =>
      json({ data: { status: 'available' } });
    page({}, { 'PUT /v1/me/handle': { handle: 'adaeze_hair' } });
    const screen = await open('/dashboard/page/username');
    await said(screen, '3 changes left. Going back to an old one counts too.');
    expect(barButton(CHANGE)?.off).toBe(true);
    await type(screen, 'adaeze_hair');
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.lastCall?.slice(0, 2)).toEqual([
      'Change to @adaeze_hair?',
      'You’ll have 2 changes left. Your old link keeps working.',
    ]);
    expect(sent('/v1/me/handle')).toEqual([]);
    await answer('Change');
    await at(screen, '/dashboard/page');
    await said(screen, 'usetipme.xyz/@adaeze_hair');
    expect(sent('/v1/me/handle')).toEqual([{ handle: 'adaeze_hair' }]);
  });
  test('one that’s taken is said under it', async () => {
    server.answers['GET /v1/handles/adaezehair/availability'] = () =>
      json({ data: { status: 'taken' } });
    const screen = await open('/dashboard/page/username');
    await type(screen, 'adaezehair');
    await said(screen, 'That username is taken. Please choose another.');
  });
  test('on Free it can’t be changed, and Pro is a row away', async () => {
    page({ plan: 'free', handleChanges: { used: 0, allowed: 0 } });
    const screen = await open('/dashboard/page/username');
    await screen.findByRole('link', { name: 'Change it with Pro' });
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(barButton(CHANGE)).toBeNull();
  });
  test('with none left, TipMe can change it', async () => {
    page({ handleChanges: { used: 3, allowed: 3 } });
    const screen = await open('/dashboard/page/username');
    await screen.findByRole('link', { name: 'Ask TipMe' });
    await said(screen, 'You’ve used all your changes.');
  });
  test('one TipMe takes back says what stops working', async () => {
    const { spy } = asks();
    server.answers['GET /v1/handles/adaeze_hair/availability'] = () =>
      json({ data: { status: 'available' } });
    page({
      plan: 'free',
      usernameTakeBack: {
        kind: 'current',
        handle: 'adaeze',
        dueAt: '2027-01-12T09:00:00.000Z',
      },
    });
    const screen = await open('/dashboard/page/username');
    await type(screen, 'adaeze_hair');
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.lastCall?.[1]).toBe(
      'Links and QR codes with @adaeze will stop working now.',
    );
  });
});

describe('links', () => {
  test('with none, there is one thing to do', async () => {
    const screen = await open('/dashboard/page/links');
    await said(screen, 'No links yet');
    await fireEvent.press(screen.getByRole('link', { name: 'Add link' }));
    await at(screen, '/dashboard/page/links/add');
  });
  test('one is added by its address, as people type it', async () => {
    page(
      { links: LINKS },
      {
        'PUT /v1/me/links': {
          links: [
            ...LINKS,
            { platform: 'youtube', url: 'https://youtube.com/@ada' },
          ],
        },
      },
    );
    const screen = await open('/dashboard/page/links');
    await fireEvent.press(
      await screen.findByRole('link', { name: 'Add link' }),
    );
    await fireEvent.changeText(
      await screen.findByLabelText('Link'),
      'youtube.com/@ada',
    );
    await save('Add');
    await at(screen, '/dashboard/page/links');
    await said(screen, 'YouTube youtube.com/@ada');
    expect(sent('/v1/me/links')).toMatchObject([
      { links: [...LINKS, { url: 'https://youtube.com/@ada' }], show: true },
    ]);
  });
  test('a page of links is refused under the field, and nothing is sent', async () => {
    const screen = await open('/dashboard/page/links/add');
    await fireEvent.changeText(
      await screen.findByLabelText('Link'),
      'linktr.ee/adaeze',
    );
    await save('Add');
    await said(
      screen,
      'Link pages and short links aren’t supported. Add each site on its own.',
    );
    expect(server.sent).toEqual([]);
  });
  test('a swipe removes one', async () => {
    page({ links: LINKS }, { 'PUT /v1/me/links': { links: [LINKS[1]] } });
    const screen = await open('/dashboard/page/links');
    await said(screen, 'Instagram instagram.com/adaezehair');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Instagram' }),
    );
    await waitFor(() => expect(wordsOn(screen)).not.toContain('Instagram'));
    expect(sent('/v1/me/links')).toMatchObject([{ links: [LINKS[1]] }]);
  });
  test('Pro puts them in order, without a finger to drag too', async () => {
    page(
      { links: LINKS },
      { 'PUT /v1/me/links': { links: [LINKS[1], LINKS[0]] } },
    );
    const screen = await open('/dashboard/page/links');
    const row = await screen.findByRole('link', { name: /^TikTok/ });
    await said(screen, `2 of 8. ${HOW.many}`);
    await fireEvent(row, 'accessibilityAction', {
      nativeEvent: { actionName: 'up' },
    });
    await waitFor(() =>
      expect(sent('/v1/me/links')).toMatchObject([
        { links: [LINKS[1], LINKS[0]] },
      ]),
    );
  });
  test('Free is told how many, and where more are; what Pro kept can go', async () => {
    const all = [
      ...LINKS,
      { platform: 'youtube', url: 'https://youtube.com/@ada' },
      { platform: 'website', url: 'https://adaeze.ng' },
    ];
    page(
      { plan: 'free', links: all },
      { 'PUT /v1/me/links': { links: all.slice(0, 3) } },
    );
    const screen = await open('/dashboard/page/links');
    await said(screen, `3 of 3. ${HOW.one}`);
    expect(screen.queryByText('Add link')).toBeNull();
    screen.getByRole('link', { name: 'Add up to 8 with Pro' });
    await said(screen, 'Kept from Pro');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Remove Website' }),
    );
    await waitFor(() =>
      expect(sent('/v1/me/links')).toMatchObject([{ hidden: [] }]),
    );
  });
  test('its own page changes it, makes it the big one, and removes it', async () => {
    page({ links: LINKS });
    const screen = await open('/dashboard/page/links');
    await fireEvent.press(await screen.findByRole('link', { name: /^TikTok/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('Link').props.value).toBe(
        'tiktok.com/@adaezehair',
      ),
    );
    await flip(screen.getByRole('switch', { name: 'Show it large' }));
    await waitFor(() =>
      expect(sent('/v1/me/links')).toMatchObject([
        { links: [LINKS[0], { ...LINKS[1], featured: true }] },
      ]),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Remove link' }));
    await at(screen, '/dashboard/page/links');
    expect(sent('/v1/me/links').at(-1)).toMatchObject({ links: [LINKS[0]] });
  });
  test('its address can’t become one that is there already', async () => {
    page({ links: LINKS });
    const screen = await open('/dashboard/page/links');
    await fireEvent.press(await screen.findByRole('link', { name: /^TikTok/ }));
    await fireEvent.changeText(
      await screen.findByLabelText('Link'),
      LINKS[0]!.url,
    );
    await save();
    await said(screen, 'You’ve added this link already.');
    expect(sent('/v1/me/links')).toEqual([]);
  });
  test('they can all be hidden; a save that fails says so and changes nothing', async () => {
    page({ links: LINKS });
    server.answers['PUT /v1/me/links'] = () => refused('INTERNAL_ERROR');
    const screen = await open('/dashboard/page/links');
    const own = await screen.findByRole('switch', {
      name: 'Show links on my page',
    });
    await flip(own);
    await said(screen, 'We couldn’t save that. Please try again.');
    expect(
      screen.getByRole('switch', { name: 'Show links on my page' }),
    ).toBeChecked();
    expect(sent('/v1/me/links')).toMatchObject([{ show: false }]);
  });
});

describe('tip amounts', () => {
  test('Pro sets them, up to four, and what the page starts on', async () => {
    const screen = await open('/dashboard/page/amounts');
    expect((await screen.findByLabelText('First')).props.value).toBe('2,000');
    expect(screen.queryByLabelText('Fourth')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Add amount' }));
    await fireEvent.changeText(screen.getByLabelText('Fourth'), '20000');
    expect(screen.queryByText('Add amount')).toBeNull();
    await pullChoice('₦20,000')!.press();
    await save();
    await at(screen, '/dashboard/page');
    expect(sent('/v1/me/tip-amounts')).toEqual([
      {
        presetsMinor: ['200000', '500000', '1000000', '2000000'],
        minMinor: '200000',
        startMinor: '2000000',
      },
    ]);
    await said(screen, '₦2,000 to ₦20,000');
  });
  test('one that is too small is said under the field it is in', async () => {
    const screen = await open('/dashboard/page/amounts');
    server.answers['PUT /v1/me/tip-amounts'] = () =>
      json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'x',
            fields: ['minMinor'],
          },
        },
        422,
      );
    await fireEvent.changeText(
      await screen.findByLabelText('Smallest tip'),
      '5',
    );
    await save();
    await said(screen, 'The smallest tip must be at least ₦');
  });
  test('on Free they are only to read', async () => {
    page({ plan: 'free' });
    const screen = await open('/dashboard/page/amounts');
    await said(screen, 'First ₦2,000 Second ₦5,000 Third ₦10,000');
    screen.getByRole('link', { name: 'Set your own with Pro' });
    expect(barButton('Save')).toBeNull();
  });
});

describe('your thank-you', () => {
  test('is seen as it is written, and Page has it after', async () => {
    const screen = await open('/dashboard/page/thanks');
    await fireEvent.changeText(
      await screen.findByLabelText('Message'),
      'You made my week.',
    );
    const card = screen.getByTestId('thanks-card');
    expect(card).toHaveTextContent('You made my week.');
    await flip(screen.getByRole('switch', { name: 'Sign it “Adaeze”' }));
    expect(card).toHaveTextContent('You made my week.Adaeze');
    await fireEvent.press(screen.getByRole('radio', { name: 'Violet' }));
    await save();
    await at(screen, '/dashboard/page');
    await said(screen, 'Your thank-you You made my week.');
    expect(sent('/v1/me/thanks')).toEqual([
      { line: 'You made my week.', style: 'violet', signed: true },
    ]);
  });
  test('no links in it', async () => {
    const screen = await open('/dashboard/page/thanks');
    await fireEvent.changeText(
      await screen.findByLabelText('Message'),
      'See https://x.com/ada',
    );
    await save();
    await said(screen, 'Keep it to 140 characters, with no links.');
    expect(server.sent).toEqual([]);
  });
  test('on Free there are words only, and what Pro kept is said', async () => {
    page({
      plan: 'free',
      thanks: { line: 'Thanks', style: 'night', signed: true },
    });
    const screen = await open('/dashboard/page/thanks');
    await said(
      screen,
      'Your card style and signature are kept for when you’re back on Pro.',
    );
    expect(screen.queryByRole('radio', { name: 'Violet' })).toBeNull();
    screen.getByRole('link', { name: 'Style and sign it with Pro' });
  });
});
