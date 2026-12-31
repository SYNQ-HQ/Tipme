import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { AppState, Platform, StatusBar, TextInput } from 'react-native';
import {
  KeyboardController,
  KeyboardEvents,
} from 'react-native-keyboard-controller';
import { SEEN_KEY } from '@/lib/tip-arrival';
import { opening } from '~/account/opening';
import { wakeLock } from '~/lock/lock';
import type { FaceRead } from '~/native/face';
import { json, refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { flip, isOn, onIphone, ROUTES, wordsOn } from './open';
import { at, button, press, type, words } from './seen';

// TipMe locked with a PIN of its own (ADR-0025, the board, batch 48). The phone keeps a mark of the PIN, made with a
// key of its own, and a word behind the person's face; neither is sent anywhere.
const phone = {
  /** The key the mark is made with. */
  key: false,
  kind: 'face' as 'face' | 'touch' | null,
  looks: true,
  /** They chose the box's own button (Android). */
  types: false,
  behind: null as string | null,
  /** Another face was added since. */
  gone: false,
  asked: 0,
  /** Its keys can't be read just now. */
  stuck: false,
  /** The list of open apps shows no picture of it. */
  hides: false,
};
jest.mock('~/native/app-pin', () => ({
  appPin: {
    there: () => true,
    mark: jest.fn(async (pin: string, make: boolean) => {
      if (phone.stuck) throw new Error('errSecInteractionNotAllowed');
      phone.key ||= make;
      return phone.key ? `mark of ${pin}` : null;
    }),
    forget: jest.fn(async () => void (phone.key = false)),
    hide: jest.fn(async (on: boolean) => void (phone.hides = on)),
    clock: jest.fn(),
  },
}));
jest.mock('~/native/face', () => {
  const none = {
    kind: () => phone.kind,
    ask: async () => false,
    keep: async () => undefined,
    read: async () => 'gone',
    forget: async () => undefined,
  };
  return {
    face: none,
    lockFace: {
      kind: () => phone.kind,
      ask: jest.fn(async () => {
        phone.asked += 1;
        return phone.looks;
      }),
      keep: jest.fn(async (word: string) => {
        phone.behind = word;
        phone.gone = false;
      }),
      read: jest.fn(async (): Promise<FaceRead> => {
        if (phone.behind === null || phone.gone) return 'gone';
        phone.asked += 1;
        if (phone.types) return 'type';
        return phone.looks ? { pin: phone.behind } : 'no';
      }),
      forget: jest.fn(async () => void (phone.behind = null)),
    },
  };
});

const ANDROID = Platform.OS === 'android';
const WAY = ANDROID ? 'Use your fingerprint' : 'Use Face ID';
const PIN = '482915';
const KEY = 'tipme.app-lock';
const server = stubServer();
let hear: ((state: string) => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  Object.assign(phone, {
    key: false,
    kind: ANDROID ? 'touch' : 'face',
    looks: true,
    types: false,
    behind: null,
    gone: false,
    asked: 0,
    stuck: false,
    hides: false,
  });
  hear = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    name: string,
    listener: (state: string) => void,
  ) => {
    if (name === 'change') hear.push(listener);
    return {
      remove: () => void (hear = hear.filter((one) => one !== listener)),
    };
  }) as never);
  wakeLock();
});
const later = (ms = 1000) =>
  act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const phoneSays = (state: string) =>
  act(async () => [...hear].forEach((listener) => listener(state)));
/** Left for the phone's own screen, or for Mail, and back. */
async function away(ms: number) {
  await phoneSays('background');
  jest.setSystemTime(Date.now() + ms);
  await phoneSays('active');
}
/** The lock as someone left it, and TipMe opened at a page. */
async function opened({
  face = false,
  wrong = 0,
  path = '/dashboard',
}: { face?: boolean; wrong?: number; path?: string } = {}) {
  startOver();
  phone.key = true;
  if (face) phone.behind = 'open';
  localStorage.setItem(
    KEY,
    JSON.stringify({
      mark: `mark of ${PIN}`,
      face: face ? 'on' : 'off',
      wrong,
    }),
  );
  opening.first = true;
  wakeLock();
  await renderRouter(ROUTES, { initialUrl: path });
}
/** TipMe hears it, and they are nobody here after. */
const signsOut = () => {
  server.answers['POST /v1/auth/sign-out'] = () => {
    server.answers['GET /v1/me/profile'] = () =>
      refused('UNAUTHENTICATED', 401);
    return json({ data: {} });
  };
};
/** The outermost screen says what the tabs do. */
const clock = () =>
  screen.container.queryAll((one) => String(one.type) === 'RNSScreen')[0]?.props
    .statusBarStyle as string | undefined;
const kept = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
const locked = () => screen.queryByTestId('app-locked') !== null;
const isLocked = () => waitFor(() => expect(locked()).toBe(true));
const isOpen = () => waitFor(() => expect(locked()).toBe(false));
const security = async () => {
  startOver();
  await renderRouter(ROUTES, { initialUrl: '/dashboard/settings/security' });
};

describe('setting it up', () => {
  test('from Sign-in and security: a PIN, the PIN again, then the phone’s own way too', async () => {
    await security();
    await press('App lock, Off');
    await words('6 digits. Not your withdrawal PIN.');
    await type('New app PIN', PIN);
    await type('Repeat your app PIN', PIN);
    await words(
      ANDROID
        ? 'Open TipMe with your fingerprint too?'
        : 'Open TipMe with Face ID too?',
    );
    await press(WAY);
    await waitFor(() => expect(phone.behind).not.toBeNull());
    await button('Change app PIN');
    // What is kept is no PIN, neither here nor behind the face.
    expect(kept()).toEqual({ mark: `mark of ${PIN}`, face: 'on', wrong: 0 });
    expect(phone.behind).not.toContain(PIN);
    expect(server.sent.map((one) => one.body)).not.toContainEqual(
      expect.objectContaining({ pin: PIN }),
    );
    // They are using it: it doesn't shut on them.
    expect(locked()).toBe(false);
  });
  test('Use PIN only: nothing is asked of the phone', async () => {
    await security();
    await press('App lock, Off');
    await type('New app PIN', PIN);
    await type('Repeat your app PIN', PIN);
    await press('Use PIN only');
    await button('Change app PIN');
    expect(phone.asked).toBe(0);
    expect(kept().face).toBe('off');
  });
  test('a phone with no face or finger set up goes straight on', async () => {
    phone.kind = null;
    await security();
    await press('App lock, Off');
    await type('New app PIN', PIN);
    await type('Repeat your app PIN', PIN);
    await button('Change app PIN');
    expect(wordsOn(screen)).not.toMatch(/Face ID|fingerprint/);
  });
  test.each(['111111', '123456', '987654', '121212', '123123', '112233'])(
    '%s is too easy to guess',
    async (easy) => {
      await security();
      await press('App lock, Off');
      await type('New app PIN', easy);
      await words('That PIN is too easy to guess. Try another.');
      expect(screen.queryByLabelText('Repeat your app PIN')).toBeNull();
    },
  );
  test('typed differently the second time: said, and nothing is locked', async () => {
    await security();
    await press('App lock, Off');
    await type('New app PIN', PIN);
    await type('Repeat your app PIN', '482916');
    await words('That’s not the same PIN. Enter it again.');
    expect(kept()).toBeNull();
    await type('Repeat your app PIN', PIN);
    await press('Use PIN only');
    expect(kept()).not.toBeNull();
  });
});

describe('changing it', () => {
  const page = async (face = false) => {
    await opened({ face, path: '/dashboard/settings/security' });
    if (face) await press('Use PIN');
    await type('App PIN', PIN);
    await isOpen();
    await press('App lock, On');
  };
  test('another PIN needs the one there is', async () => {
    await page();
    await press('Change app PIN');
    await type('Current app PIN', '000000');
    await words('That PIN isn’t right. 4 tries left.');
    await type('Current app PIN', PIN);
    await type('New app PIN', '730164');
    await type('Repeat your app PIN', '730164');
    await waitFor(() => expect(kept().mark).toBe('mark of 730164'));
  });
  test('turning it off needs the PIN too', async () => {
    await page(true);
    await flip(await screen.findByRole('switch', { name: 'Lock TipMe' }));
    expect(kept()).not.toBeNull();
    await type('Current app PIN', PIN);
    await waitFor(() => expect(kept()).toBeNull());
    expect(phone).toMatchObject({ key: false, behind: null, hides: false });
    await away(600_000);
    expect(locked()).toBe(false);
  });
  test('the phone’s own way is turned on with a look, and off with a press', async () => {
    await page();
    const name = ANDROID ? 'Open with your fingerprint' : 'Open with Face ID';
    const row = () => screen.findByRole('switch', { name });
    phone.looks = false;
    await flip(await row());
    expect(kept().face).toBe('off');
    phone.looks = true;
    await flip(await row());
    await waitFor(() =>
      expect(isOn(screen.getByRole('switch', { name }))).toBe(true),
    );
    expect(kept().face).toBe('on');
    await flip(await row());
    expect(kept().face).toBe('off');
    expect(phone.behind).toBeNull();
  });
});

describe('opening TipMe', () => {
  test('nothing of theirs is read or drawn before it is opened', async () => {
    server.sent = [];
    await opened();
    await isLocked();
    await later(3000);
    expect(screen.queryByTestId('home')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/₦/);
    await type('App PIN', PIN);
    await isOpen();
    await screen.findByTestId('home', undefined, { timeout: 4000 });
  });
  test('the page a link asked for is there after', async () => {
    await opened({ path: '/dashboard/tips' });
    await type('App PIN', PIN);
    await isOpen();
    await at('/dashboard/tips');
  });
  test('either way is offered, and the PIN always works', async () => {
    phone.looks = false;
    await opened({ face: true });
    await words('TipMe is locked');
    await later();
    // An iPhone looks once by itself; Android waits to be asked.
    expect(phone.asked).toBe(ANDROID ? 0 : 1);
    await button(WAY);
    await press('Use PIN');
    await type('App PIN', PIN);
    await isOpen();
  });
  onIphone(
    'it looks again when they come back, never after its own box',
    async () => {
      phone.looks = false;
      await opened({ face: true });
      await later();
      expect(phone.asked).toBe(1);
      await phoneSays('inactive');
      await phoneSays('active');
      await later();
      expect(phone.asked).toBe(1);
      await away(1000);
      await later();
      expect(phone.asked).toBe(2);
    },
  );
  test('with a look or a touch', async () => {
    phone.looks = false;
    await opened({ face: true });
    await later();
    phone.looks = true;
    await press(WAY);
    await isOpen();
  });
  onIphone('the iPhone’s first look is enough', async () => {
    await opened({ face: true });
    await later();
    await isOpen();
    expect(phone.asked).toBe(1);
  });
  if (ANDROID)
    test('“Use PIN” in Android’s own box goes to the PIN', async () => {
      phone.types = true;
      await opened({ face: true });
      await press(WAY);
      await screen.findByLabelText('App PIN');
    });
  test('another face was added: the PIN opens it, and the phone’s way works after that', async () => {
    phone.gone = true;
    phone.looks = false;
    await opened({ face: true });
    if (ANDROID) await press(WAY);
    else await later();
    await words(
      ANDROID
        ? 'Enter your PIN this time. Your fingerprint works after that.'
        : 'Enter your PIN this time. Face ID works after that.',
    );
    expect(kept().face).toBe('waits');
    await type('App PIN', PIN);
    await isOpen();
    await waitFor(() => expect(kept().face).toBe('on'));
    expect(phone.gone).toBe(false);
  });
  test('the phone’s face or finger was turned off: only the PIN is offered', async () => {
    phone.kind = null;
    await opened({ face: true });
    await screen.findByLabelText('App PIN');
    expect(wordsOn(screen)).not.toMatch(/Face ID|fingerprint/);
  });
});

describe('a wrong PIN', () => {
  test('says how many tries are left, and a right one starts the count again', async () => {
    await opened();
    await type('App PIN', '000000');
    await words('That PIN isn’t right. 4 tries left.');
    expect(kept().wrong).toBe(1);
    await type('App PIN', PIN);
    await isOpen();
    expect(kept().wrong).toBe(0);
  });
  if (ANDROID)
    test('its number pad goes before it does: the page under it would keep the pad’s room', async () => {
      await opened();
      const pad = KeyboardController as jest.Mocked<typeof KeyboardController>;
      let away = () => undefined as void;
      pad.isVisible.mockReturnValue(true);
      pad.dismiss.mockImplementationOnce(
        () => new Promise<void>((done) => (away = done)),
      );
      await type('App PIN', PIN);
      expect(screen.getByTestId('app-locked')).toBeTruthy();
      await act(async () => away());
      pad.isVisible.mockReturnValue(false);
      await isOpen();
    });
  test('closing TipMe gives no more tries', async () => {
    await opened({ wrong: 3 });
    await type('App PIN', '000000');
    await words('That PIN isn’t right. 1 try left.');
    await type('App PIN', '000001');
    await words('That was 5 wrong PINs.');
    expect(screen.queryByLabelText('App PIN')).toBeNull();
    expect(kept().wrong).toBe(5);
  });
  test('the clock can be read on it from the first moment: Android’s copies the page under it as it opens', async () => {
    const told = jest.spyOn(StatusBar, 'setBarStyle');
    await opened();
    await isLocked();
    expect(clock()).toBe(ANDROID ? 'dark' : undefined);
    if (ANDROID) expect(told).toHaveBeenLastCalledWith('dark-content');
    await type('App PIN', PIN);
    await isOpen();
    await screen.findByTestId('home', undefined, { timeout: 4000 });
    // Home is purple at the top on an iPhone, and a quiet page on Android.
    await waitFor(() => expect(clock()).toBe(ANDROID ? 'dark' : 'light'));
  });
  (ANDROID ? test : test.skip)(
    'the number pad is asked for again until it comes: a window that has just come in front lets that pass',
    async () => {
      const field = { focus: jest.fn(), blur: jest.fn() };
      const comes: (() => void)[] = [];
      jest.spyOn(KeyboardEvents, 'addListener').mockImplementation(((
        name: string,
        hear: () => void,
      ) => {
        if (name === 'keyboardWillShow') comes.push(hear);
        return { remove: () => undefined };
      }) as never);
      await opened();
      await screen.findByLabelText('App PIN');
      const typing = jest
        .spyOn(TextInput.State, 'currentlyFocusedInput')
        .mockReturnValue(field as never);
      await fireEvent(screen.getByTestId('app-locked'), 'show');
      await later(400);
      expect(field.focus).toHaveBeenCalledTimes(1);
      expect(field.blur).toHaveBeenCalledTimes(1);
      comes.forEach((hear) => hear());
      await later(5000);
      expect(field.focus).toHaveBeenCalledTimes(1);
      typing.mockRestore();
    },
  );
  test('after five, neither the PIN nor a face opens it: they sign in again', async () => {
    await opened({ face: true, wrong: 5 });
    await words('That was 5 wrong PINs.');
    await later();
    expect(phone.asked).toBe(0);
    expect(screen.queryByRole('button', { name: WAY })).toBeNull();
    signsOut();
    await press('Sign in');
    await at('/sign-in');
    expect(server.sent.map((one) => one.url)).toContain('/v1/auth/sign-out');
    expect(locked()).toBe(false);
    expect(kept()).toBeNull();
    expect(phone).toMatchObject({ key: false, behind: null });
  });
  test('forgotten: the same way out, with a way back', async () => {
    await opened();
    await press('Forgot PIN?');
    await words('Forgot your app PIN?');
    await press('Back');
    await screen.findByLabelText('App PIN');
    await press('Forgot PIN?');
    signsOut();
    await press('Sign in again');
    await at('/sign-in');
  });
  test('signing out didn’t go through: it stays locked, and says so', async () => {
    server.answers['POST /v1/auth/sign-out'] = () => refused('INTERNAL_ERROR');
    await opened({ wrong: 5 });
    await press('Sign in');
    await words('That didn’t go through.');
    expect(locked()).toBe(true);
  });
  test('the phone couldn’t look just now: no try is lost', async () => {
    await opened();
    phone.stuck = true;
    await type('App PIN', PIN);
    await words('That didn’t work. Please try again.');
    expect(kept().wrong).toBe(0);
    phone.stuck = false;
    await type('App PIN', PIN);
    await isOpen();
  });
  test('the phone lost the key: only signing in helps', async () => {
    await opened();
    phone.key = false;
    await type('App PIN', PIN);
    await words('Forgot your app PIN?');
    expect(locked()).toBe(true);
  });
});

describe('leaving TipMe', () => {
  const inside = async () => {
    await opened();
    await type('App PIN', PIN);
    await isOpen();
    await screen.findByTestId('home', undefined, { timeout: 4000 });
  };
  test('for less than a minute: nothing to do', async () => {
    await inside();
    await away(59_000);
    expect(locked()).toBe(false);
  });
  test('while it is away nothing of theirs shows, and it asks nothing', async () => {
    await inside();
    await phoneSays('background');
    await screen.findByTestId('app-shade');
    expect(phone.hides).toBe(true);
    expect(screen.queryByLabelText('App PIN')).toBeNull();
    await phoneSays('active');
    expect(screen.queryByTestId('app-shade')).toBeNull();
  });
  test('for a minute: locked, and the page they were on is still there', async () => {
    await inside();
    await act(async () => router.push('/dashboard/withdraw' as never));
    await screen.findByTestId('withdraw', undefined, { timeout: 4000 });
    await away(60_000);
    await isLocked();
    await type('App PIN', PIN);
    await isOpen();
    await at('/dashboard/withdraw');
  });
  test('the field they were typing in has the keys again, once they are in', async () => {
    await opened();
    await type('App PIN', PIN);
    await isOpen();
    const field = { focus: jest.fn() };
    jest
      .spyOn(TextInput.State, 'currentlyFocusedInput')
      .mockReturnValueOnce(field as never);
    await away(60_000);
    await isLocked();
    expect(field.focus).not.toHaveBeenCalled();
    await type('App PIN', PIN);
    await isOpen();
    expect(field.focus).toHaveBeenCalledTimes(1);
  });
  onIphone(
    'the clock turns dark for the locked page once TipMe is in front: before that the phone doesn’t listen',
    async () => {
      await inside();
      await waitFor(() => expect(clock()).toBe('light'));
      await phoneSays('background');
      expect(clock()).toBe('light');
      jest.setSystemTime(Date.now() + 60_000);
      await phoneSays('active');
      await isLocked();
      expect(clock()).toBeUndefined();
      await type('App PIN', PIN);
      await isOpen();
      expect(clock()).toBe('light');
    },
  );
  test('the phone’s clock was turned back meanwhile: locked', async () => {
    await inside();
    await away(-3_600_000);
    await isLocked();
  });
  test('without a lock nothing changes', async () => {
    startOver();
    await renderRouter(ROUTES, { initialUrl: '/dashboard' });
    await screen.findByTestId('home', undefined, { timeout: 4000 });
    await away(600_000);
    expect(locked()).toBe(false);
  });
});

describe('Show my QR', () => {
  test('from the locked page, without opening anything', async () => {
    await opened();
    await type('App PIN', PIN);
    await isOpen();
    await waitFor(
      () => expect(localStorage.getItem('tipme.lock-code')).not.toBeNull(),
      { timeout: 4000 },
    );
    await away(60_000);
    await press('Show my QR');
    await screen.findByRole('image', {
      name: 'QR code for www.usetipme.xyz/@adaeze',
    });
    // Home is still under it: what is in front has none of it.
    const front = within(screen.getByTestId('app-locked'));
    front.getByText('@adaeze');
    expect(front.queryByText(/₦/)).toBeNull();
    await press('Close');
    await screen.findByLabelText('App PIN');
  });
  test('not offered before there is one to show', async () => {
    await opened();
    await screen.findByLabelText('App PIN');
    expect(screen.queryByRole('button', { name: 'Show my QR' })).toBeNull();
  });
});

describe('offered once', () => {
  const home = async () => {
    startOver();
    await renderRouter(ROUTES, { initialUrl: '/dashboard' });
    await screen.findByTestId('home', undefined, { timeout: 4000 });
    await later(3000);
  };
  const tipped = () =>
    localStorage.setItem(
      SEEN_KEY,
      JSON.stringify({ handle: 'adaeze', ids: ['one'], since: '' }),
    );
  const QUESTION = /Lock TipMe on this (iPhone|phone|iPad|tablet)\?/;
  test('once a tip has come', async () => {
    tipped();
    await home();
    await words(QUESTION);
    await press('Not now');
    await at('/dashboard');
    expect(kept()).toBeNull();
  });
  test('and never again after that', async () => {
    tipped();
    localStorage.setItem('tipme.app-lock-asked', 'yes');
    await home();
    expect(wordsOn(screen)).not.toMatch(QUESTION);
  });
  test('not before the first tip', async () => {
    await home();
    expect(wordsOn(screen)).not.toMatch(QUESTION);
  });
  test('it leads to the PIN, and ends back on Home', async () => {
    tipped();
    await home();
    await press('Choose a PIN');
    await type('New app PIN', PIN);
    await type('Repeat your app PIN', PIN);
    await press('Use PIN only');
    await at('/dashboard');
    expect(kept()).not.toBeNull();
  });
  test('a link to it never sets another PIN over the one there is', async () => {
    await opened({ path: '/dashboard/lock' });
    await type('App PIN', PIN);
    await isOpen();
    await at('/dashboard/settings/security');
    expect(wordsOn(screen)).not.toMatch(QUESTION);
  });
  test('someone who had a lock and signed in again is asked for a new PIN', async () => {
    await opened({ wrong: 5 });
    signsOut();
    await press('Sign in');
    await at('/sign-in');
    server.answers = {};
    localStorage.setItem('tipme.app-lock-asked', 'yes');
    await act(async () => router.replace('/dashboard' as never));
    await screen.findByTestId('home', undefined, { timeout: 4000 });
    await later(3000);
    await words(QUESTION);
  });
});
