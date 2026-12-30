import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { open, wordsOn, ROUTES } from './open';
import { bodies, press, server, SIGNED_OUT, type } from './signed-out';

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
  await renderRouter(ROUTES, { initialUrl: '/sign-in' });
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
  await renderRouter(ROUTES, { initialUrl: '/recover' });
  await screen.findByLabelText('Your sign-in email');
  expect(wordsOn(screen)).toContain('Can’t get into your email?');
  expect(wordsOn(screen)).toContain('I have a code from support');
});

test('the welcome opens with the name already there', async () => {
  await open('/dashboard/welcome');
  await screen.findByText('Who are people tipping?');
  expect(screen.getByLabelText('Name')).toHaveProp('value', 'Adaeze Okon');
});
