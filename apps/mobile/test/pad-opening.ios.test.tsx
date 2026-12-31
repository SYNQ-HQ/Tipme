import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet, type ViewStyle } from 'react-native';
import { MOODS } from '~/ui/heart';
import { open, ROUTES } from './open';
import { offPad, onPad, turn } from './pad';
import { press, refuses, says, server, SIGNED_OUT, type } from './signed-out';

// Opening the app on an iPad (the board, batch 29): the purple keeps one side, and each question takes the other.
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
  offPad();
  globalThis.fetch = plain;
  sessionStorage.clear();
});

const OUT = {
  'GET /v1/me/profile': SIGNED_OUT,
  'POST /v1/auth/code': says({ sent: true }),
};
const hidden = { includeHiddenElements: true };
const purple = () => screen.queryByTestId('purple-side', hidden);
const hearts = () => screen.queryAllByTestId('side-heart', hidden);
const widthOf = (id: string) => {
  const style = screen.getByTestId(id, hidden).props.style as ViewStyle;
  return StyleSheet.flatten(style)?.width;
};
const at = (path: string) => renderRouter(ROUTES, { initialUrl: path });
/** How far in from each side what is on a page starts. */
const inset = (id: string): ViewStyle => {
  const style = screen.getByTestId(id).props.contentContainerStyle as ViewStyle;
  return StyleSheet.flatten(style) ?? {};
};

describe('the first screen', () => {
  test('is purple all over, its name on one line and its buttons in the middle', async () => {
    onPad();
    await at('/start');
    await screen.findByText('A little tip goes a long\u00a0way');
    expect(purple()).toBeNull();
    expect(widthOf('start-acts')).toBe(400);
  });
  test('in a narrow window it is the iPhone’s', async () => {
    onPad(430);
    await at('/start');
    await screen.findByText('A little tip goes\na long\u00a0way');
    expect(widthOf('start-acts')).toBeUndefined();
  });
});

describe('signing in', () => {
  test('is asked beside the purple, in a column of its own', async () => {
    server(OUT);
    onPad();
    await at('/sign-in');
    await screen.findByLabelText('Email');
    // 44 of every 100.
    expect(widthOf('purple-side')).toBe(532);
    expect(hearts()).toHaveLength(1);
    // 460 in the middle of what is left.
    expect(inset('email')).toMatchObject({ paddingHorizontal: 109 });
    await turn(834, 1210);
    expect(widthOf('purple-side')).toBe(367);
    expect(inset('email')).toMatchObject({ paddingHorizontal: 24 });
  });
  test('the purple stays where it is from the email to its code', async () => {
    server(OUT);
    onPad();
    await at('/sign-in');
    const side = await screen.findByTestId('purple-side', hidden);
    await type('Email', 'ada@example.com');
    await press('Email me a code');
    await screen.findByLabelText('6-digit code');
    expect(screen.getAllByTestId('purple-side', hidden)).toEqual([side]);
    // The iPad's own keyboard, which offers the code from Mail.
    expect(
      screen.getByLabelText('6-digit code').props.showSoftInputOnFocus,
    ).not.toBe(false);
  });
  test('what is typed is kept when the window is made narrow, and wide again', async () => {
    server(OUT);
    onPad();
    await at('/sign-in');
    await type('Email', 'ada@example.com');
    await turn(430);
    expect(purple()).toBeNull();
    expect(inset('email')).toMatchObject({ paddingHorizontal: 16 });
    expect(screen.getByLabelText('Email')).toHaveProp(
      'value',
      'ada@example.com',
    );
    await turn(1210);
    expect(purple()).not.toBeNull();
    expect(screen.getByLabelText('Email')).toHaveProp(
      'value',
      'ada@example.com',
    );
  });
  test('an iPhone has no purple beside it', async () => {
    server(OUT);
    await at('/sign-in');
    await screen.findByLabelText('Email');
    expect(purple()).toBeNull();
  });
});

test('a page with nothing to type stands in the middle; one with something, under the bar', async () => {
  server({
    ...OUT,
    'GET /health/release': says({ business: true, businessSignup: true }),
  });
  onPad();
  await at('/sign-up');
  await screen.findByTestId('choose');
  expect(inset('choose')).toMatchObject({ justifyContent: 'center' });
  await fireEvent.press(screen.getByRole('button', { name: /^Get tipped/ }));
  await screen.findByLabelText('Email');
  expect(inset('email').justifyContent).toBeUndefined();
  expect(purple()).not.toBeNull();
});

test('getting back in is beside the purple too', async () => {
  server(OUT);
  onPad();
  await at('/recover');
  await screen.findByTestId('recover');
  expect(purple()).not.toBeNull();
});

test('the page is live: the heart at the side is the only one', async () => {
  onPad();
  await open('/dashboard/welcome');
  await screen.findByLabelText('Step 3 of 3');
  expect(purple()).not.toBeNull();
  await act(async () => press(/^(Make page live|Save)$/));
  const page = within(await screen.findByTestId('welcome'));
  await waitFor(() => expect(page.getByText('Your page is live')).toBeTruthy());
  expect(hearts()).toHaveLength(1);
  expect(page.queryByTestId('said-heart', hidden)).toBeNull();
});

test('a field being typed in stands clear of the buttons under it, one or two', async () => {
  onPad();
  await open('/dashboard/welcome');
  await screen.findByLabelText('Step 3 of 3');
  const room = () =>
    screen.getByTestId('welcome').props.bottomOffset as unknown;
  const foot = within(screen.getByTestId('page-foot'));
  expect(foot.getByText(/^(Make page live|Save)$/)).toBeTruthy();
  // One button: 24 above it, 50 of it, 10 under it, and room for two lines of what is wrong.
  await tall(84);
  expect(room()).toBe(128);
  await tall(146);
  expect(room()).toBe(190);
});
const tall = (height: number) =>
  fireEvent(screen.getByTestId('page-foot'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 460, height } },
  });

describe('one heart beside a question, with one face', () => {
  const link = (said: ReturnType<typeof says>) => {
    sessionStorage.setItem('tipme.claim-link', 'A'.repeat(24));
    server({
      ...OUT,
      'POST /v1/handles/claim-link/preview': said,
    });
  };
  test('puzzled where the page is', async () => {
    link(refuses(404, 'NOT_FOUND'));
    onPad();
    await at('/sign-up/claim');
    await screen.findByTestId('claim');
    expect(screen.queryByTestId('said-heart', hidden)).toBeNull();
    expect(hearts()).toHaveLength(1);
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn).toContain(MOODS.wonder.mouth);
    expect(drawn).not.toContain(MOODS.glad.mouth);
  });
  test('none at all where someone is locked out', async () => {
    link(refuses(429, 'RATE_LIMITED'));
    onPad();
    await at('/sign-up/claim');
    await screen.findByTestId('claim');
    expect(purple()).not.toBeNull();
    expect(hearts()).toHaveLength(0);
  });
});
