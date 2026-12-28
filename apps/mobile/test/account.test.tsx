import '~/native/boot';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PREVIEW_ASKED, PREVIEW_REQUIRED } from '@/lib/preview-expired';
import { checkBridge, checkSays } from '~/account/check-page';
import {
  PreviewPassword,
  tryPreviewPassword,
} from '~/account/preview-password';
import { setDemo } from '~/demo/mode';
import { open, wordsOn } from './open';

// The phone's web view (the robot check) has no native half here.

jest.mock('~/native/config', () => {
  // As the real one: the shared client reads its address from here as it loads.
  process.env.NEXT_PUBLIC_API_ORIGIN = 'https://api.test';
  return {
    API_ORIGIN: 'https://api.test',
    WEB_ORIGIN: 'https://web.test',
    DEMO_ORIGIN: 'https://demo.tipme.invalid',
    HAS_SERVER: true,
  };
});

const PHONE = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const demo = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = demo;
});
type Said = { status?: number; body?: unknown };
/** TipMe's server, as far as a test needs it: the last matching end of an address answers. */
function server(says: Record<string, Said | (() => Said)>) {
  const asked: { to: string; init: RequestInit | undefined }[] = [];
  setDemo(false);
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const to = `${init?.method ?? 'GET'} ${input.replace(/^https:\/\/\w+\.test/, '')}`;
    asked.push({ to, init });
    const found = says[to];
    const {
      status = 404,
      body = { error: { code: 'NOT_FOUND', message: 'x' } },
    } = typeof found === 'function' ? found() : (found ?? {});
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return asked;
}
const SIGNED_OUT = {
  status: 401,
  body: { error: { code: 'UNAUTHENTICATED', message: 'x' } },
};
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const bodies = (asked: ReturnType<typeof server>, to: string) =>
  asked
    .filter((one) => one.to === to)
    .map((one) => JSON.parse(one.init?.body as string) as unknown);

test('the first screen offers a page, signing in and a look around, and keeps where someone was going', async () => {
  server({ 'GET /v1/me/profile': SIGNED_OUT });
  await renderRouter('./src/app', { initialUrl: '/start?next=/dashboard/qr' });
  for (const name of ['Create your page', 'Sign in', 'Look around first'])
    expect(await screen.findByRole('button', { name })).toBeTruthy();
  await press('Sign in');
  await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  expect(screen).toHaveSearchParams({ next: '/dashboard/qr' });
});

test('a code is asked for once, a wrong one is said and can be typed again, and only the server signs in', async () => {
  let right = false;
  const verify = 'POST /v1/auth/verify';
  const asked = server({
    'GET /v1/me/profile': SIGNED_OUT,
    'POST /v1/auth/code': { status: 200, body: { data: { sent: true } } },
    [verify]: () =>
      right
        ? {
            status: 200,
            body: {
              data: {
                userId: 'u',
                isNew: false,
                hasProfile: true,
                managesBusiness: false,
              },
            },
          }
        : {
            status: 400,
            body: { error: { code: 'CODE_INVALID', message: 'x' } },
          },
  });
  await renderRouter('./src/app', { initialUrl: '/sign-in' });
  await type('Email', 'adaeze@example.com');
  await press('Send my code');
  await type('6-digit code', '123 456');
  expect(wordsOn(screen)).toContain('Check your email');
  // The whole address is not on the screen: someone may be looking.
  expect(wordsOn(screen)).not.toContain('adaeze@example.com');
  await press('Continue');
  await waitFor(() => expect(bodies(asked, verify)).toHaveLength(1));
  expect(bodies(asked, verify)[0]).toMatchObject({
    email: 'adaeze@example.com',
    code: '123456',
  });
  await waitFor(() =>
    expect(wordsOn(screen)).toMatch(/isn’t right|not right|didn’t work/),
  );
  expect(wordsOn(screen)).not.toContain('Welcome back');
  right = true;
  await type('6-digit code', '654321');
  await press('Continue');
  await waitFor(() => expect(screen).not.toHavePathname('/sign-in'));
  expect(bodies(asked, verify)).toHaveLength(2);
});

test('someone who can’t get into their email can ask for a code at their recovery email', async () => {
  server({ 'GET /v1/me/profile': SIGNED_OUT });
  await renderRouter('./src/app', { initialUrl: '/recover' });
  await screen.findByLabelText('Your sign-in email');
  expect(wordsOn(screen)).toContain('Can’t get into your email?');
  expect(wordsOn(screen)).toContain('I have a code from support');
});

test('the welcome opens in the demo', async () => {
  await open('/dashboard/welcome');
  await screen.findByText('Who are people tipping?');
  expect(screen.getByLabelText('Name')).toHaveProp('value', 'Adaeze Okon');
});

describe('a test copy’s password', () => {
  const LOGIN = 'POST /preview-login';
  test.each([
    [401, 'That password is not right.'],
    [429, 'Too many tries. Please wait a minute.'],
    [500, 'That didn’t work. Please try again.'],
  ])('an answer of %i is said in words', async (status, words) => {
    server({ [LOGIN]: { status } });
    expect(await tryPreviewPassword('x')).toEqual({ ok: false, words });
  });
  test('it is only done once the server the app talks to lets it in', async () => {
    let open = false;
    server({
      [LOGIN]: { status: 200 },
      'GET /v1/plan-fees': () =>
        open
          ? { status: 200, body: { data: {} } }
          : {
              status: 401,
              body: { error: { code: PREVIEW_REQUIRED, message: '' } },
            },
    });
    expect(await tryPreviewPassword('right')).toMatchObject({ ok: false });
    open = true;
    expect(await tryPreviewPassword('right')).toEqual({ ok: true });
  });
  test('it asks when the server does, and starts the app again only once it is right', async () => {
    server({
      [LOGIN]: { status: 401 },
    });
    const passed = jest.fn();
    const view = await render(
      <SafeAreaProvider initialMetrics={PHONE}>
        <PreviewPassword onPassed={passed} />
      </SafeAreaProvider>,
    );
    expect(view.queryByLabelText('Staging password')).toBeNull();
    await act(async () => {
      window.dispatchEvent(new Event(PREVIEW_ASKED));
    });
    await fireEvent.changeText(
      await view.findByLabelText('Staging password'),
      'wrong',
    );
    await fireEvent.press(
      await view.findByRole('button', { name: 'Open staging' }),
    );
    await view.findByText('That password is not right.');
    expect(passed).not.toHaveBeenCalled();
  });
});

describe('the robot check’s page', () => {
  test('what the widget says reaches the one who asked, and nothing after it is taken away', () => {
    const ran: string[] = [];
    const { api, attach, heard } = checkBridge();
    attach({ injectJavaScript: (script) => ran.push(script) });
    const token = jest.fn();
    const id = api.render(null, { sitekey: 'key', callback: token });
    expect(ran[0]).toContain('"sitekey":"key"');
    expect(ran[0]).toContain('["callback"]');
    heard({ id: String(id), name: 'callback', value: 'passed' });
    expect(token).toHaveBeenCalledWith('passed');
    api.remove(id as string);
    heard({ id: String(id), name: 'callback', value: 'again' });
    expect(token).toHaveBeenCalledTimes(1);
  });
  test('only its own messages are heard', () => {
    expect(checkSays('{"kind":"ready"}')).toEqual({ kind: 'ready' });
    expect(checkSays('{"kind":"other"}')).toBeNull();
    expect(checkSays('not json')).toBeNull();
  });
});
