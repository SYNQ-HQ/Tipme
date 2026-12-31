import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import {
  ActionSheetIOS,
  AppState,
  PixelRatio,
  Platform,
  type AppStateStatus,
} from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { shortcuts } from '~/native/shortcuts';
import { widgets } from '~/native/widgets';
import { json, refused, stubServer } from './growing-server';
import recorded from './made-up/data/me.json';
import { tipArrives } from './made-up/arriving';
import { open } from './open';
import { button } from './seen';

// The Home Screen's widgets (ADR-0023). The phone's own part reads the day and keeps it (test/widgets.swift and
// test/widgets.kt try what it says); the app tells it when, whether amounts are hidden, and what the person's code
// looks like.
jest.mock('~/native/widgets', () => ({
  widgets: {
    refresh: jest.fn(async () => undefined),
    code: jest.fn(async () => undefined),
    forget: jest.fn(async () => undefined),
  },
}));
jest.mock('~/native/shortcuts', () => ({
  shortcuts: {
    set: jest.fn(async () => undefined),
    forget: jest.fn(async () => undefined),
  },
}));
jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(async () => 'file:///tmp/code.png'),
}));
// Reading a picture's bytes is the phone's own.
jest.mock('~/qr/art', () => ({
  ...jest.requireActual<object>('~/qr/art'),
  dataAddress: async () => 'data:image/png;base64,cGljdHVyZQ==',
}));

const server = stubServer();
const refresh = jest.mocked(widgets.refresh);
const code = jest.mocked(widgets.code);
const forget = jest.mocked(widgets.forget);
const spies: jest.SpyInstance[] = [];
const heard: ((now: AppStateStatus) => void)[] = [];
beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  heard.length = 0;
  spies.length = 0;
  const listened = jest.spyOn(AppState, 'addEventListener');
  spies.push(listened);
  listened.mockImplementation((_, hear) => {
    heard.push(hear as (now: AppStateStatus) => void);
    return { remove: () => void heard.splice(heard.indexOf(hear as never), 1) };
  });
});
// Not restoreAllMocks: it takes away what the made-up phone above answers.
afterEach(() => spies.forEach((spy) => spy.mockRestore()));

const page = (change: object) => () =>
  json({ data: { ...recorded['/v1/me/profile'].data, ...change } });
const home = async () => {
  const seen = await open('/dashboard');
  await seen.findAllByText(/Femi/);
  return seen;
};
/** Long enough for a picture to have been taken. The router's tests have a pretend clock. */
const aWhile = () =>
  act(async () => void (await jest.advanceTimersByTimeAsync(6_000)));
/** The app again, as if it had been closed. */
const later = async () => {
  await screen.unmount();
  code.mockClear();
  await home();
  await aWhile();
};

test('the day is read for them when TipMe opens, when a tip comes and when it is left', async () => {
  await home();
  expect(refresh.mock.calls).toEqual([[false]]);
  await act(async () => tipArrives());
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2), {
    timeout: 5_000,
  });
  await act(async () => heard.forEach((hear) => hear('inactive')));
  expect(refresh).toHaveBeenCalledTimes(2);
  await act(async () => heard.forEach((hear) => hear('background')));
  expect(refresh).toHaveBeenCalledTimes(3);
});

test('amounts hidden in TipMe are hidden there at once, and back when they are shown', async () => {
  await home();
  await fireEvent.press(await button('Hide amounts'));
  await waitFor(() => expect(refresh).toHaveBeenLastCalledWith(true));
  await fireEvent.press(await button('Hide amounts'));
  await waitFor(() => expect(refresh).toHaveBeenLastCalledWith(false));
});

test('the code is drawn for them once, and again only when it looks different', async () => {
  await home();
  await waitFor(() =>
    expect(code).toHaveBeenCalledWith('file:///tmp/code.png'),
  );
  await later();
  expect(code).not.toHaveBeenCalled();
  server.answers['GET /v1/me/profile'] = page({ qrCodeColour: 'black' });
  await later();
  await waitFor(() => expect(code).toHaveBeenCalledTimes(1));
});

test('a code that couldn’t be kept is drawn again next time', async () => {
  code.mockRejectedValueOnce(new Error('full'));
  await home();
  await waitFor(() => expect(code).toHaveBeenCalledTimes(1));
  await later();
  await waitFor(() => expect(code).toHaveBeenCalledTimes(1));
});

test('TipMe is still opening and the drawing isn’t on the phone yet: it is tried again', async () => {
  jest
    .mocked(captureRef)
    .mockRejectedValueOnce(new Error('No view found with reactTag: 104'));
  await home();
  await aWhile();
  expect(captureRef).toHaveBeenCalledTimes(2);
  expect(code).toHaveBeenCalledTimes(1);
});

test('the picture is as large as the widget needs on every phone', async () => {
  await home();
  await waitFor(() => expect(captureRef).toHaveBeenCalled());
  const asked = jest.mocked(captureRef).mock.calls[0]![1]!;
  // An iPhone is told in points, Android in pixels.
  expect(
    asked.width! * (Platform.OS === 'ios' ? PixelRatio.get() : 1),
  ).toBeCloseTo(512);
});

test('holding TipMe’s icon can share the person’s own page', async () => {
  await home();
  expect(shortcuts.set).toHaveBeenCalledWith(
    expect.stringMatching(/\/@adaeze$/),
    'Tip Adaeze on TipMe',
  );
  expect(shortcuts.set).toHaveBeenCalledTimes(1);
});

test('a Pro design is the picture TipMe drew; one that won’t come leaves what was there', async () => {
  server.answers['GET /v1/me/profile'] = page({
    plan: 'pro',
    qrStyle: 'jewel',
  });
  const path = 'GET /v1/me/qr-art/jewel.png?size=512';
  server.answers[path] = () => refused('INTERNAL_ERROR');
  await home();
  await aWhile();
  expect(code).not.toHaveBeenCalled();
  server.answers[path] = () => new Response('picture');
  await later();
  await waitFor(() =>
    expect(code).toHaveBeenCalledWith('data:image/png;base64,cGljdHVyZQ=='),
  );
});

test('signed out, they have nothing left of theirs', async () => {
  const choices = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
  spies.push(choices);
  choices.mockImplementation((_options, choose) => void choose(0));
  await home();
  await waitFor(() => expect(code).toHaveBeenCalled());
  await screen.unmount();
  await open('/dashboard/more');
  await fireEvent.press(await button('Sign out'));
  if (Platform.OS === 'android')
    await fireEvent.press(
      within(await screen.findByTestId('question')).getByRole('button', {
        name: 'Sign out',
      }),
    );
  await waitFor(() => expect(screen).toHavePathname('/start'));
  expect(forget).toHaveBeenCalled();
  expect(shortcuts.forget).toHaveBeenCalled();
  // The next person's code is drawn, though it may look the same.
  code.mockClear();
  await screen.unmount();
  await home();
  await waitFor(() => expect(code).toHaveBeenCalledTimes(1));
});

test('found signed out, the same', async () => {
  server.answers['GET /v1/me/profile'] = () => refused('UNAUTHENTICATED', 401);
  await open('/dashboard');
  await waitFor(() => expect(forget).toHaveBeenCalled());
  expect(shortcuts.forget).toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
