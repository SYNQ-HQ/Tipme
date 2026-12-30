import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';

import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import { barButton } from './bar-menu';
import { flip, open, wordsOn } from './open';
import { press, type } from './signed-out';
import { answer, canLeave, goBack, outOfAccount, pages } from './steps';
import { ownDevice } from '~/pad/room';
import { Ask } from '~/ui/ask';

// Sign-in and security as the iPhone has it (the board, batch 22): one list, and each thing on it a page of
// its own that slides in. A code is checked as soon as its six digits are there.
const server = stubServer();
const asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
beforeEach(() => {
  localStorage.clear();
  asked.mockReset();
});
afterEach(() => say(''));

const security = async (part = 'security') => {
  await open(`/dashboard/settings/${part}`);
  await waitFor(() => expect(pages()[0]).toBe('security'));
};
const row = (name: string | RegExp) => press(name);
const sentTo = (path: string) =>
  server.sent.filter((one) => one.url === path).map((one) => one.body);
const EMAIL_CODE = '/v1/me/email/code';
const CONFIRM = '/v1/me/email/confirm';

test('the list: the ways in, the PIN, where it is signed in, and the apps', async () => {
  await security();
  expect(pages()).toEqual(['security']);
  expect(screen.getByRole('button', { name: /^Email, a•••@example.com/ }));
  await screen.findByRole('button', { name: 'Recovery email, None' });
  await screen.findByRole('button', { name: 'Withdrawal PIN, Not set' });
  await screen.findByRole('button', { name: /^Chrome on Windows, Last used/ });
  await screen.findByRole('button', { name: /^Stream Alerts/ });
  const words = wordsOn(screen);
  expect(words).toContain('Signed in');
  expect(words).toContain('Connected apps');
  expect(words).toContain('They can never move money or change your bank.');
  // It needs its own yes first.
  expect(words).not.toContain('Face ID');
});
test('opened by a link it is a sheet of its own, closed by its cross', async () => {
  await security();
  await outOfAccount();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});
test('the email shows on the page only once the server has saved it', async () => {
  server.answers['PATCH /v1/me/profile'] = () => refused('INTERNAL_ERROR');
  await security();
  const shows = () =>
    screen.getByRole('switch', { name: 'Show email on my page' });
  await flip(shows());
  await screen.findByText('We couldn’t save that. Please try again.');
  expect(shows()).not.toBeChecked();
});

describe('another email to sign in with', () => {
  const upToCodes = async () => {
    await security();
    await row(/^Email, /);
    await type('New', 'okon@example.com');
    expect(wordsOn(screen)).toContain(
      'For 72 hours after, you can’t change your bank, PIN or recovery email.',
    );
    await press('Send code');
    await screen.findByLabelText('Code from your new email');
  };
  test('a code from each address, one page after the other, and then it is changed', async () => {
    await upToCodes();
    expect(pages()).toEqual(['security', 'email', 'email-new']);
    await type('Code from your new email', '111111');
    await screen.findByLabelText('Code from your current email');
    expect(sentTo(CONFIRM)).toEqual([]);
    await type('Code from your current email', '222222');
    await waitFor(() => expect(pages()).toEqual(['security']));
    expect(sentTo(CONFIRM)).toEqual([
      { email: 'okon@example.com', code: '111111', signInCode: '222222' },
    ]);
    await screen.findByRole('button', { name: /^Email, o•••@example.com/ });
  });
  test('refused: said under the boxes, and both can be typed again', async () => {
    server.answers[`POST ${CONFIRM}`] = () => refused('CODE_INVALID', 400);
    await upToCodes();
    await type('Code from your new email', '111111');
    await type('Code from your current email', '222222');
    await waitFor(() => expect(wordsOn(screen)).toMatch(/codes?.*isn’t right/));
    expect(pages()).toEqual(['security', 'email', 'email-new', 'email-now']);
    await goBack();
    await waitFor(() => expect(pages()).toHaveLength(3));
    await type('Code from your new email', '333333');
    await type('Code from your current email', '222222');
    await waitFor(() => expect(sentTo(CONFIRM)).toHaveLength(2));
  });
  test('while the codes are being checked nothing leaves the page, or sends them twice', async () => {
    let answerNow: (response: Response) => void = () => undefined;
    server.answers[`POST ${CONFIRM}`] = () =>
      new Promise<Response>((resolve) => (answerNow = resolve));
    await upToCodes();
    await type('Code from your new email', '111111');
    await type('Code from your current email', '222222');
    await waitFor(() => expect(sentTo(CONFIRM)).toHaveLength(1));
    await goBack();
    expect(pages().at(-1)).toBe('email-now');
    await act(async () => answerNow(refused('CODE_INVALID', 400)));
    await waitFor(() => expect(wordsOn(screen)).toMatch(/codes?.*isn’t right/));
    expect(sentTo(CONFIRM)).toHaveLength(1);
  });
  test('a new code goes to both, and starts at the first', async () => {
    await upToCodes();
    await type('Code from your new email', '111111');
    await screen.findByLabelText('Code from your current email');
    await press('Send a new code');
    await waitFor(() => expect(sentTo(EMAIL_CODE)).toHaveLength(2));
    await waitFor(() => expect(pages().at(-1)).toBe('email-new'));
    expect(screen.getByLabelText('Code from your new email')).toHaveProp(
      'value',
      '',
    );
  });
  test('an address the server won’t take is said under its field', async () => {
    server.answers[`POST ${EMAIL_CODE}`] = () =>
      refused('STAFF_EMAIL_LOCKED', 403);
    await security();
    await row(/^Email, /);
    await type('New', 'okon@example.com');
    await press('Send code');
    await screen.findByText(/Staff can’t change their sign-in email here/);
    expect(pages()).toEqual(['security', 'email']);
  });
  test('the old inbox is gone: the way out is on the page', async () => {
    await security('contact');
    await waitFor(() => expect(pages()).toEqual(['security', 'email']));
    await screen.findByRole('link', {
      name: 'Can’t open your current email?',
    });
  });
});

describe('the second way in', () => {
  test('added with a code from each address, and the list says so', async () => {
    await security();
    await row('Recovery email, None');
    await type('Email', 'okon.home@example.com');
    await press('Send code');
    await type('Code from your recovery email', '222222');
    await type('Code from your sign-in email', '333333');
    await waitFor(() => expect(pages()).toEqual(['security']));
    await screen.findByRole('button', {
      name: 'Recovery email, o••••@example.com',
    });
    expect(sentTo('/v1/me/recovery-email')).toEqual([
      {
        email: 'okon.home@example.com',
        code: '222222',
        signInCode: '333333',
      },
    ]);
  });
  test('taken away: a question, then the code from the sign-in email', async () => {
    let there = true;
    server.answers['GET /v1/me/recovery-email'] = () =>
      json({
        data: there
          ? { confirmed: true, hint: 'o••••@example.com', changesFrom: null }
          : { confirmed: false, hint: null, changesFrom: null },
      });
    await security('recovery');
    await press('Remove recovery email');
    expect(asked.mock.calls[0]![0]).toBe('Remove your recovery email?');
    expect(server.sent).toEqual([]);
    await answer(asked, 'Remove');
    there = false;
    await type('6-digit code', '123456');
    await waitFor(() =>
      expect(sentTo('/v1/me/recovery-email/remove')).toEqual([
        { signInCode: '123456' },
      ]),
    );
    await waitFor(() => expect(pages()).toEqual(['security']));
    await screen.findByRole('button', { name: 'Recovery email, None' });
  });
  test('for 72 hours after the sign-in email changed, it says when it can change', async () => {
    server.answers['GET /v1/me/recovery-email'] = () =>
      json({
        data: {
          confirmed: false,
          hint: null,
          changesFrom: '2026-12-31T13:05:00.000Z',
        },
      });
    await security('recovery');
    await screen.findByText(/from .*31 Dec/);
    expect(screen.queryByLabelText('Email')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull();
  });
});

test('a first PIN is set from here, and the list then says it is on', async () => {
  await security();
  await row('Withdrawal PIN, Not set');
  await press('Email me a code');
  await type('6-digit code', '123456');
  await type('New PIN', '4829');
  await type('Repeat your PIN', '4829');
  await screen.findByRole('button', { name: 'Withdrawal PIN, On' });
  expect(pages()).toEqual(['security']);
  // Another one: what it costs is said first.
  await row('Withdrawal PIN, On');
  expect(asked.mock.calls[0]).toEqual([
    'Set a new PIN?',
    expect.stringContaining('withdrawals wait 24 hours'),
    expect.anything(),
  ]);
});

describe('where it is signed in', () => {
  test('one is signed out from its own page', async () => {
    await security();
    await row(/^Chrome on Windows/);
    await screen.findByText('Last used');
    await press('Sign out');
    await waitFor(() => expect(pages()).toEqual(['security']));
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Chrome on Windows'),
    );
  });
  test('refused: it stays, and says so', async () => {
    await security();
    await row(/^Chrome on Windows/);
    globalThis.fetch = ((plain) =>
      ((url: string, init?: RequestInit) =>
        init?.method === 'DELETE'
          ? Promise.resolve(refused('INTERNAL_ERROR'))
          : plain(url, init)) as typeof fetch)(globalThis.fetch);
    await press('Sign out');
    await screen.findByText('That didn’t go through. Please try again.');
    expect(pages()).toEqual(['security', 'device']);
  });
  test('everywhere else: asked first, and this iPhone stays', async () => {
    await security();
    await press('Sign out everywhere else');
    expect(asked.mock.calls[0]!.slice(0, 2)).toEqual([
      'Sign out everywhere else?',
      `Other phones and computers will need a new code. This ${ownDevice()} stays signed in.`,
    ]);
    await answer(asked, 'Sign out');
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Chrome on Windows'),
    );
    expect(wordsOn(screen)).toContain(`This ${ownDevice()}`);
    // Nothing is left to sign out.
    expect(
      screen.queryByRole('button', { name: 'Sign out everywhere else' }),
    ).toBeNull();
  });
});

describe('an app that is connected', () => {
  test('what it can do, and disconnecting it after a question', async () => {
    await security('connected-apps');
    await row(/^Stream Alerts/);
    await screen.findByText('Website');
    await press('Disconnect');
    expect(asked.mock.calls[0]![0]).toBe('Disconnect Stream Alerts?');
    const gone = () => server.sent.some((one) => /revoke$/.test(one.url));
    expect(gone()).toBe(false);
    await answer(asked, 'Disconnect');
    await waitFor(() => expect(gone()).toBe(true));
    await waitFor(() => expect(pages()).toEqual(['security']));
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Connected apps'),
    );
  });
  test('a list that didn’t load can be read again', async () => {
    server.answers['GET /v1/me/connected-apps'] = () =>
      refused('INTERNAL_ERROR');
    await security();
    await screen.findByText('They didn’t load.');
    server.answers = {};
    await press('Try again');
    await screen.findByRole('button', { name: /^Stream Alerts/ });
  });
});
