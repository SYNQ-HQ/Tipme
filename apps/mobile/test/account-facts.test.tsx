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
import { ROUTES } from './open';
import { press, server, SIGNED_OUT } from './signed-out';

// The phone's web view (the robot check) has no native half here.

jest.mock('~/native/config', () => {
  // As the real one: the shared client reads its address from here as it loads.
  process.env.NEXT_PUBLIC_API_ORIGIN = 'https://api.test';
  return {
    API_ORIGIN: 'https://api.test',
    WEB_ORIGIN: 'https://web.test',
  };
});

const PHONE = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};
const plain = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = plain;
});
test('the first screen offers a page and signing in, and keeps where someone was going', async () => {
  server({ 'GET /v1/me/profile': SIGNED_OUT });
  await renderRouter(ROUTES, { initialUrl: '/start?next=/dashboard/qr' });
  for (const name of ['Create your page', 'Sign in'])
    expect(await screen.findByRole('button', { name })).toBeTruthy();
  await press('Sign in');
  await waitFor(() => expect(screen).toHavePathname('/sign-in'));
  expect(screen).toHaveSearchParams({ next: '/dashboard/qr' });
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
