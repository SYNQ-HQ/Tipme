import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Share, StyleSheet } from 'react-native';
import { open, ROUTES, sharedLink, wordsOn } from './open';
import { goBack } from './steps';
import {
  bodies,
  press,
  refuses,
  says,
  server,
  SIGNED_OUT,
  type,
} from './signed-out';

jest.mock('~/native/config', () => {
  // As the real one: the shared client reads its address from here as it loads.
  process.env.NEXT_PUBLIC_API_ORIGIN = 'https://api.test';
  return {
    API_ORIGIN: 'https://api.test',
    WEB_ORIGIN: 'https://web.test',
  };
});
const plain = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = plain;
  sessionStorage.clear();
});

const CODE = 'POST /v1/auth/code';
const VERIFY = 'POST /v1/auth/verify';
const NEW_HERE = {
  userId: 'u',
  isNew: true,
  hasProfile: false,
  managesBusiness: false,
};
const OUT = {
  'GET /v1/me/profile': SIGNED_OUT,
  [CODE]: says({ sent: true }),
};
const BUSINESS_TOO = {
  'GET /health/release': says({ business: true, businessSignup: true }),
};
/** The page in front, by its name in the phone's own bar. */
const pages = () =>
  screen
    .getAllByTestId(/^page:/, { includeHiddenElements: true })
    .map((one) => String(one.props.testID).slice(5));
const digits = (text: string) => type('6-digit code', text);

/** From opening the app to a page of your own (the board, "From opening the app to the first Home"). */
describe('creating a page', () => {
  test('a step’s name is on the page itself, whole, so a long one takes two lines', async () => {
    server(OUT);
    await renderRouter(ROUTES, { initialUrl: '/recover' });
    // The phone's own large name is one line, and cut short.
    await screen.findByRole('header', { name: 'Get back in' });
  });

  test('one press says what it is for, and going back asks again', async () => {
    server({ ...OUT, ...BUSINESS_TOO });
    await renderRouter(ROUTES, { initialUrl: '/sign-up' });
    await fireEvent.press(
      await screen.findByRole('button', { name: /^Get tipped/ }),
    );
    await screen.findByLabelText('Email');
    expect(pages()).toEqual(['choose', 'email']);
    expect(wordsOn(screen)).toContain('What’s your email?');
    await goBack();
    await waitFor(() => expect(pages()).toEqual(['choose']));
    expect(wordsOn(screen)).toContain('What brings you to TipMe?');
    // And the other way on, from there.
    await fireEvent.press(
      screen.getByRole('button', { name: /^For my business/ }),
    );
    await screen.findByLabelText('Email');
    expect(pages()).toEqual(['choose', 'email']);
  });

  test('email, code and username each open over the last, and say how far along they are', async () => {
    const asked = server({
      ...OUT,
      [VERIFY]: says(NEW_HERE),
      'GET /v1/handles/adaeze/availability': says({
        handle: 'adaeze',
        status: 'taken',
      }),
      'GET /v1/handles/adaeze_hair/availability': says({
        handle: 'adaeze_hair',
        status: 'available',
      }),
      'POST /v1/me/page': says({}),
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-up' });
    await screen.findByLabelText('Step 1 of 3');
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    await screen.findByLabelText('6-digit code');
    expect(pages()).toEqual(['email', 'code']);
    await digits('482913');
    await screen.findByLabelText('Step 2 of 3');
    // Signed in: there is no way back to the code.
    expect(pages()).toEqual(['username']);
    await type('Username', 'adaeze');
    await screen.findByText('That username is taken. Try another.');
    expect(
      screen.getByRole('button', { name: 'Claim username' }),
    ).toBeDisabled();
    await type('Username', 'adaeze_hair');
    await screen.findByText('@adaeze_hair is yours if you want it.');
    await press('Claim username');
    await waitFor(() =>
      expect(bodies(asked, 'POST /v1/me/page')).toEqual([
        { handle: 'adaeze_hair' },
      ]),
    );
  });

  test('back from the code asks for the email again, still filled in', async () => {
    server(OUT);
    await renderRouter(ROUTES, { initialUrl: '/sign-up' });
    await type('Email', 'adaeze@exmaple.com');
    await press('Email me a code');
    await screen.findByLabelText('6-digit code');
    await goBack();
    await waitFor(() => expect(pages()).toEqual(['email']));
    expect(screen.getByLabelText('Email')).toHaveProp(
      'value',
      'adaeze@exmaple.com',
    );
  });

  test('an address that can’t be one is said beside the field, and nothing is sent', async () => {
    const asked = server(OUT);
    await renderRouter(ROUTES, { initialUrl: '/sign-up' });
    await type('Email', 'adaeze');
    await press('Email me a code');
    await screen.findByText(/Enter your email address/);
    expect(bodies(asked, CODE)).toEqual([]);
  });

  test('a business gives its own name, then its first place, and can go back', async () => {
    const asked = server({
      ...OUT,
      ...BUSINESS_TOO,
      [VERIFY]: says(NEW_HERE),
      'GET /v1/me/account': says({
        email: 'adaeze@example.com',
        emailVerified: true,
      }),
      'POST /v1/me/businesses': says({ id: 'biz' }),
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-up?for=business' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    await digits('482913');
    await screen.findByLabelText('Step 3 of 4');
    expect(pages()).toEqual(['business']);
    await press('Continue');
    await screen.findByText(
      'Enter your business’s name. Choose an address on TipMe.',
    );
    await type('Name', 'Adaeze Hair');
    expect(screen.getByLabelText('Link')).toHaveProp('value', 'adaeze-hair');
    await press('Continue');
    await screen.findByLabelText('Step 4 of 4');
    expect(pages()).toEqual(['business', 'place']);
    await goBack();
    await waitFor(() => expect(pages()).toEqual(['business']));
    expect(screen.getByLabelText('Name')).toHaveProp('value', 'Adaeze Hair');
    expect(asked.some(({ to }) => to.startsWith('POST /v1/me/busi'))).toBe(
      false,
    );
  });

  test('a business whose account doesn’t load is offered another try, not left waiting', async () => {
    let up = false;
    server({
      ...OUT,
      ...BUSINESS_TOO,
      [VERIFY]: says(NEW_HERE),
      'GET /v1/me/account': () =>
        up
          ? says({ email: 'adaeze@example.com', emailVerified: true })
          : refuses(500, 'INTERNAL_ERROR'),
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-up?for=business' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    jest.useFakeTimers();
    try {
      await digits('482913');
      await screen.findByLabelText('Loading your account');
      await act(async () => jest.advanceTimersByTime(9000));
      up = true;
      await press('Try again');
      await screen.findByLabelText('Step 3 of 4');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the code', () => {
  test('is sent once; the number pad stays up while it is checked, and what is typed meanwhile is dropped', async () => {
    let answer = (_: ReturnType<typeof refuses>) => {};
    const asked = server({
      ...OUT,
      [VERIFY]: () => new Promise((resolve) => (answer = resolve)),
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-in' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    await digits('111111');
    await waitFor(() => expect(bodies(asked, VERIFY)).toHaveLength(1));
    // A field that is switched off closes the pad, and there is nothing to press to open it again.
    const field = screen.getByLabelText('6-digit code');
    expect(field.props.editable).not.toBe(false);
    // Nor may the dimmed box around it come and go: the phone then takes the field out and puts it back.
    expect(field.parent).toHaveProp('collapsable', false);
    await digits('');
    await digits('111111');
    await act(async () => answer(refuses(400, 'CODE_INVALID')));
    await screen.findByText(/^That code isn’t right/);
    expect(bodies(asked, VERIFY)).toHaveLength(1);
  });

  test('is checked as soon as it is all there; a wrong one is said, and typing starts over', async () => {
    let right = false;
    const asked = server({
      ...OUT,
      [VERIFY]: () =>
        right
          ? says({ ...NEW_HERE, isNew: false, hasProfile: true })
          : refuses(400, 'CODE_INVALID'),
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-in' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    const field = await screen.findByLabelText('6-digit code');
    // The phone offers the code from Mail itself.
    expect(field).toHaveProp('textContentType', 'oneTimeCode');
    expect(field).toHaveProp('autoFocus', true);
    // The whole address is not on this page: someone may be looking.
    expect(wordsOn(screen)).toContain('a•••@example.com');
    await digits('12345');
    expect(bodies(asked, VERIFY)).toEqual([]);
    await digits('123 456');
    await screen.findByText(/^That code isn’t right/);
    expect(bodies(asked, VERIFY)).toHaveLength(1);
    expect(bodies(asked, VERIFY)[0]).toMatchObject({
      email: 'adaeze@example.com',
      code: '123456',
    });
    // The next digit typed after the wrong six is the first of the new ones.
    await digits('1234566');
    expect(screen.getByLabelText('6-digit code')).toHaveProp('value', '6');
    expect(screen.queryByText(/^That code isn’t right/)).toBeNull();
    // Typed quickly, the phone's own field still has the old six in front when the next ones arrive.
    await digits('12345665');
    expect(screen.getByLabelText('6-digit code')).toHaveProp('value', '65');
    expect(bodies(asked, VERIFY)).toHaveLength(1);
    right = true;
    await digits('654321');
    await waitFor(() => expect(screen).not.toHavePathname('/sign-in'));
    expect(bodies(asked, VERIFY)).toHaveLength(2);
  });

  test('a check that never reached TipMe can be made again', async () => {
    let up = false;
    const asked = server({
      ...OUT,
      [VERIFY]: () => {
        if (!up) throw new Error('offline');
        return says({ ...NEW_HERE, isNew: false, hasProfile: true });
      },
    });
    await renderRouter(ROUTES, { initialUrl: '/sign-in' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    await digits('482913');
    await screen.findByText(/The connection dropped before your code/);
    up = true;
    await press('Continue');
    await waitFor(() => expect(screen).not.toHavePathname('/sign-in'));
    expect(bodies(asked, VERIFY).length).toBeGreaterThan(1);
  });

  test('another can be sent to the same address, and it says when it has gone', async () => {
    const asked = server(OUT);
    await renderRouter(ROUTES, { initialUrl: '/sign-in' });
    await type('Email', 'adaeze@example.com');
    await press('Email me a code');
    await press('Send a new code');
    await screen.findByText('Sent. Use the newest email.');
    expect(bodies(asked, CODE)).toEqual([
      { email: 'adaeze@example.com' },
      { email: 'adaeze@example.com' },
    ]);
  });
});

/** Moving an account to a new email. It never says whether an email has an account. */
describe('getting back in', () => {
  const START = 'POST /v1/auth/email-recovery/start';
  const PROPOSE = 'POST /v1/auth/email-recovery/propose';
  const CONFIRM = 'POST /v1/auth/email-recovery/confirm';

  test('it is reached from signing in', async () => {
    server(OUT);
    await renderRouter(ROUTES, { initialUrl: '/sign-in' });
    await press('Can’t get into your email?');
    await waitFor(() => expect(screen).toHavePathname('/recover'));
    expect(wordsOn(screen)).toContain('Get back in');
  });

  test('two codes and a new email, one page each; then it says when the account moves', async () => {
    let known = false;
    const asked = server({
      [START]: says({}),
      [PROPOSE]: () => (known ? says({}) : refuses(400, 'CODE_INVALID')),
      [CONFIRM]: says({ effectiveAt: '2026-12-26T14:10:00.000Z' }),
    });
    await renderRouter(ROUTES, { initialUrl: '/recover' });
    await type('Sign-in email', 'old@example.com');
    await press('Send code');
    await digits('111111');
    await type('Email', 'new@example.com');
    expect(pages()).toEqual(['email', 'code', 'new']);
    await press('Continue');
    // The recovery code was wrong: back to where it is typed, with the reason.
    await screen.findByText(/^That code isn’t right/);
    expect(pages()).toEqual(['email', 'code']);
    known = true;
    await digits('222222');
    await press('Continue');
    await screen.findByText(/^The code went to n•••@example.com/);
    expect(pages()).toEqual(['email', 'code', 'new', 'confirm']);
    await digits('333333');
    await screen.findByText('Your account moves in 24 hours');
    expect(pages()).toEqual(['moves']);
    expect(wordsOn(screen)).toContain('26 December, 15:10');
    expect(bodies(asked, PROPOSE).at(-1)).toEqual({
      email: 'old@example.com',
      code: '222222',
      newEmail: 'new@example.com',
    });
    expect(bodies(asked, CONFIRM)).toEqual([
      { email: 'old@example.com', newEmail: 'new@example.com', code: '333333' },
    ]);
  });

  test('with no recovery email, support’s own code moves it', async () => {
    const asked = server({
      [CONFIRM]: says({ effectiveAt: '2026-12-26T14:10:00.000Z' }),
    });
    await renderRouter(ROUTES, { initialUrl: '/recover' });
    await press('No recovery email?');
    expect(await screen.findByText('support@usetipme.xyz')).toBeTruthy();
    await press('I have a code from support');
    await type('Old email', 'old@example.com');
    await type('New email', 'new@example.com');
    await type('Code', '333333');
    expect(pages()).toEqual(['email', 'none', 'support']);
    await press('Move my account');
    await screen.findByText('Your account moves in 24 hours');
    expect(bodies(asked, CONFIRM)).toEqual([
      { email: 'old@example.com', newEmail: 'new@example.com', code: '333333' },
    ]);
  });
});

/** TipMe collects for them, and has nowhere to send it yet. */
const NO_BANK = {
  mode: 'collect',
  verified: false,
  readdBank: false,
  heldMinor: '0',
  keptMinor: '0',
  onItsWayMinor: '0',
  refundHeldMinor: '0',
  disputeHeldMinor: '0',
  paused: false,
  pauseOn: null,
  bank: null,
};
/** Straight after the username. */
describe('the welcome', () => {
  test('the name is already there, and a live page is one to share', async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open('/dashboard/welcome');
    await screen.findByLabelText('Step 3 of 3');
    expect(wordsOn(screen)).toContain('Your name and photo');
    expect(screen.getByLabelText('Name')).toHaveProp('value', 'Adaeze Okon');
    await act(async () => press(/^(Make page live|Save)$/));
    await screen.findByText('Your page is live');
    await press('Share link');
    expect(sharedLink(share)).toBe('https://web.test/@adaeze');
  });
  /** The made-up Adaeze before her page is online. */
  const privately = () => {
    const made = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const answer = await made(url, init);
      if (!url.endsWith('/v1/me/profile')) return answer;
      const { data } = (await answer.json()) as { data: object };
      return new Response(
        JSON.stringify({ data: { ...data, pageState: 'private' } }),
        { headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;
  };
  test('a page with no name can’t go live', async () => {
    privately();
    await open('/dashboard/welcome');
    await type('Name', ' ');
    await press('Make page live');
    await screen.findByText('Add the name people know you by.');
  });
  test('a line about them is kept with the rest', async () => {
    privately();
    const sent: unknown[] = [];
    const made = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') sent.push(JSON.parse(String(init.body)));
      return made(url, init);
    }) as typeof fetch;
    await open('/dashboard/welcome');
    await type('About you', 'Braids and bridal.');
    // An iPhone says so while they type.
    await fireEvent(screen.getByLabelText('About you'), 'focus');
    expect(wordsOn(screen)).toContain('262 left');
    await press('Make page live');
    await waitFor(() =>
      expect(sent).toEqual([
        expect.objectContaining({ bio: 'Braids and bridal.' }),
      ]),
    );
  });
  test('it ends with their own code, and the bank account while there is none', async () => {
    const made = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      url.endsWith('/v1/me/collect')
        ? Promise.resolve(
            new Response(JSON.stringify({ data: NO_BANK }), {
              headers: { 'content-type': 'application/json' },
            }),
          )
        : made(url, init)) as typeof fetch;
    await open('/dashboard/welcome');
    await act(async () => press(/^(Make page live|Save)$/));
    await screen.findByText('Your page is live');
    await screen.findByLabelText(/^QR code for .*\/@adaeze$/);
    await fireEvent.press(
      await screen.findByRole('link', { name: 'Add bank account' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  });
  test('the pen on the photo is whole: Android cuts what stands past a button’s edge', async () => {
    await open('/dashboard/welcome');
    const pen = StyleSheet.flatten(
      (await screen.findByTestId('picture-pen')).props.style,
    ) as { right: number; bottom: number };
    expect(pen.right).toBeGreaterThanOrEqual(0);
    expect(pen.bottom).toBeGreaterThanOrEqual(0);
  });
  test('with a bank account there is nothing more to ask for', async () => {
    await open('/dashboard/welcome');
    await act(async () => press(/^(Make page live|Save)$/));
    await screen.findByText('Your page is live');
    await screen.findByRole('button', { name: /^(Pick a look|Go to Home)$/ });
    expect(screen.queryByText('Add bank account')).toBeNull();
  });
  test('kept private, it goes to Home', async () => {
    privately();
    await open('/dashboard/welcome');
    await press('Keep it private for now');
    await waitFor(() => expect(screen).toHavePathname('/dashboard'));
  });
});
