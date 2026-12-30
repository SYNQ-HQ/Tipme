import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { screen, type RenderRouterResult } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import type { WebhookEndpointView } from '@tipme/contracts';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { answer, forgetAnswers, HOOK, watch } from './developers-help';
import { flip, open, wordsOn } from './open';
import { at, button, follow, press, type, words } from './seen';
import { answer as choose, pages } from './steps';

// What is made in Developers on the iPhone: each in a sheet, and a key or a secret shown this once.
const AT = '/dashboard/developers';
const KEY = 'key_demo00000000000000000001';
const CODE = '6-digit code';
let copy: jest.SpyInstance;
let alert: jest.SpyInstance;
beforeEach(() => {
  localStorage.removeItem('tipme-developer-mode');
  copy = jest.spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true);
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  forgetAnswers();
  copy.mockRestore();
  alert.mockRestore();
  say('');
});
/** A button of the sheet's own bar, once it is there. */
const tap = async (name: string) => {
  await waitFor(() => expect(barButton(name)?.off).toBe(false), {
    timeout: 4000,
  });
  await barButton(name)!.press();
};
const shown = async () =>
  String((await screen.findByTestId('dev-once-value')).props.children);
const later = (ms: number) =>
  act(async () => jest.advanceTimersByTimeAsync(ms));
const refusedCode = () => ({
  status: 400,
  error: { code: 'CODE_INVALID' },
});
const liveHook = (more: Partial<WebhookEndpointView> = {}) =>
  answer('GET', '/webhook-endpoints', ({ query }) => ({
    data:
      query.get('mode') === 'live'
        ? [
            {
              id: HOOK,
              mode: 'live',
              url: 'https://bookings.example.com/live',
              events: ['*'],
              description: null,
              enabled: true,
              disabledReason: null,
              disabledAt: null,
              secretLast4: '0001',
              previousSecretUntil: null,
              createdAt: '2026-12-01T09:00:00.000Z',
              ...more,
            } satisfies WebhookEndpointView,
          ]
        : [],
  }));

test('a new key is shown once: held until it is copied, then gone and kept nowhere', async () => {
  const writes = [localStorage, sessionStorage].map((all) =>
    jest.spyOn(all, 'setItem'),
  );
  const logged = (['log', 'info', 'warn', 'error'] as const).map((how) =>
    jest.spyOn(console, how),
  );
  await open(`${AT}/keys`);
  await words('Bookings site');
  await barButton('New key')!.press();
  await at('/dashboard/dev/key');
  await type('Name', 'Till');
  await tap('Make');
  const value = await shown();
  expect(value).toContain('not_a_real_key');
  await words('You won’t see it again.');
  // Its tick is the only way out, and asks while nothing has been copied.
  expect(barButton('Close')).toBeNull();
  await tap('Done');
  expect(alert).toHaveBeenCalledWith(
    'Close without copying?',
    'You won’t see this key again.',
    expect.anything(),
  );
  await shown();
  await press('Copy key');
  expect(copy).toHaveBeenCalledWith(value);
  await tap('Done');
  await at(`${AT}/keys`);
  await words('Till');
  expect(wordsOn(screen)).not.toContain(value);
  expect(alert).toHaveBeenCalledTimes(1);
  const seen = screen as RenderRouterResult;
  const kept = JSON.stringify([
    writes.map((one) => one.mock.calls),
    seen.getSearchParams(),
    seen.getPathname(),
  ]);
  // The mode is kept, so the watch works; the key isn't.
  expect(kept).toContain('tipme-developer-mode');
  expect(kept).not.toContain(value);
  for (const how of logged) {
    expect(JSON.stringify(how.mock.calls)).not.toContain(value);
    how.mockRestore();
  }
  writes.forEach((one) => one.mockRestore());
});

test('a copy the phone refuses doesn’t count as one; closing anyway does close it', async () => {
  copy.mockResolvedValue(false);
  await open(`${AT}/keys?make=test`);
  await at('/dashboard/dev/key');
  await type('Name', 'Till');
  await tap('Make');
  await shown();
  await press('Copy key');
  await words(/We couldn’t copy it/);
  await tap('Done');
  await choose(alert, 'Close anyway');
  await at(`${AT}/keys`);
  // Asked for by the link once, not each time the list is seen.
  await later(500);
  await at(`${AT}/keys`);
});

test('a website’s key says where it works, and a mistake is said at its field', async () => {
  const made = watch('POST', '/keys');
  await open('/dashboard/dev/key?mode=test');
  await tap('Make');
  await words('Give it a name.');
  await type('Name', 'Blog');
  await fireEvent.press(
    await screen.findByRole('radio', { name: /^A website/ }),
  );
  // A website's key can do two things.
  expect(screen.getAllByRole('switch')).toHaveLength(2);
  await type('Which websites?', 'https://blog.example.com');
  await tap('Make');
  await shown();
  expect(made).toHaveBeenCalledTimes(1);
  expect(made.mock.lastCall![0].body).toMatchObject({
    name: 'Blog',
    kind: 'publishable',
    allowedOrigins: ['https://blog.example.com'],
  });
});

test('a live key is made only with the emailed code, and a wrong one is said there', async () => {
  const sent = watch('POST', '/keys/code');
  const made = answer('POST', '/keys', refusedCode);
  await open('/dashboard/dev/key?mode=live');
  await tap('Make');
  // A mistake is found before a code is sent for it.
  await words('Give it a name.');
  expect(sent).not.toHaveBeenCalled();
  await type('Name', 'Shop');
  await tap('Make');
  await words('Enter the code to make a live key.');
  expect(made).not.toHaveBeenCalled();
  await type(CODE, '000000');
  await words(/That code isn’t right/);
  expect(made).toHaveBeenCalledTimes(1);
  expect(made.mock.lastCall![0].body.emailCode).toBe('000000');
  expect(screen.queryByTestId('dev-once-value')).toBeNull();
});

test('a key is replaced: when the old one stops is chosen first', async () => {
  const rolled = watch('POST', `/keys/${KEY}/roll`);
  await open(`${AT}/keys`);
  await follow(/^Bookings site/);
  await follow('Replace it');
  await at('/dashboard/dev/replace');
  await fireEvent.press(await screen.findByRole('radio', { name: /^Now/ }));
  await tap('Make');
  await shown();
  expect(rolled.mock.lastCall![0].body).toEqual({ old: 'stop_now' });
});

test('a webhook is added for what is chosen, and its secret is shown once', async () => {
  const added = watch('POST', '/webhook-endpoints');
  await open(`${AT}/webhooks?add=test`);
  await at('/dashboard/dev/webhook');
  await tap('Add');
  await words('Type the address on your server.');
  await type('Address', 'https://till.example.com/hook');
  await fireEvent.press(
    await screen.findByRole('radio', { name: 'Only what I choose' }),
  );
  for (const one of await screen.findAllByRole('switch'))
    if (one.props.value) await flip(one);
  await tap('Add');
  await words('Choose at least one.');
  await flip(await screen.findByRole('switch', { name: /^A tip arrived/ }));
  await tap('Add');
  await shown();
  await words('Copy your signing secret');
  expect(added.mock.lastCall![0].body).toMatchObject({
    mode: 'test',
    url: 'https://till.example.com/hook',
    events: ['tip.paid'],
  });
});

test('a live webhook takes the emailed code before its address is added', async () => {
  const sent = watch('POST', '/keys/code');
  const added = answer('POST', '/webhook-endpoints', refusedCode);
  await open('/dashboard/dev/webhook?mode=live');
  await type('Address', 'https://bookings.example.com/live');
  await tap('Add');
  await screen.findByLabelText(CODE);
  expect(sent).toHaveBeenCalledTimes(1);
  expect(added).not.toHaveBeenCalled();
  await type(CODE, '000000');
  await words(/That code isn’t right/);
  expect(added.mock.lastCall![0].body).toMatchObject({
    mode: 'live',
    emailCode: '000000',
  });
});

test('what one is told about is changed, and shows on its page', async () => {
  const changed = watch('PATCH', `/webhook-endpoints/${HOOK}`);
  await open(`${AT}/webhooks`);
  await follow(/^Bookings server/);
  await follow(/^Told about/);
  await at('/dashboard/dev/webhook');
  await fireEvent.press(
    await screen.findByRole('radio', { name: 'Only what I choose' }),
  );
  for (const one of screen.getAllByRole('switch'))
    if (one.props.value) await flip(one);
  await flip(await screen.findByRole('switch', { name: /^A tip arrived/ }));
  await tap('Save');
  await at(`${AT}/webhooks`);
  await words(/Told about\s+A tip arrived/);
  expect(changed.mock.lastCall![0].body.events).toEqual(['tip.paid']);
});

test('a live webhook’s new secret takes the emailed code', async () => {
  liveHook();
  const sent = watch('POST', '/keys/code');
  const rolled = watch('POST', `/webhook-endpoints/${HOOK}/roll-secret`);
  await open(`${AT}/webhooks?id=${HOOK}`);
  await follow(/^Signing secret/);
  await at('/dashboard/dev/signing');
  await press('Make a new one');
  await screen.findByLabelText(CODE);
  expect(sent).toHaveBeenCalledTimes(1);
  expect(rolled).not.toHaveBeenCalled();
  await type(CODE, '123456');
  await shown();
  expect(rolled.mock.lastCall![0].body).toEqual({ emailCode: '123456' });
});

test('live isn’t open: a link for a live key says so and makes nothing', async () => {
  answer('GET', '/overview', () => ({
    data: {
      modes: { test: true, live: false },
      oauthApps: false,
      steps: {
        testKey: false,
        testCall: false,
        testCheckoutPaid: false,
        testEndpoint: false,
        liveKey: false,
      },
    },
  }));
  await open('/dashboard/dev/key?mode=live');
  await words('Live isn’t open yet');
  expect(barButton('Make')).toBeNull();
  await tap('Close');
  await at('/dashboard');
});

test('no room for another live key: said, with nothing to press', async () => {
  answer('GET', '/keys', () => ({
    data: [
      {
        id: KEY,
        name: 'Shop',
        mode: 'live',
        kind: 'secret',
        prefix: 'tm_live_',
        last4: '0001',
        scopes: ['pages:read'],
        allowedOrigins: [],
        returnUrls: [],
        status: 'active',
        createdAt: '2026-12-01T09:00:00.000Z',
        lastUsedAt: null,
        pausedUntil: null,
        expiresAt: null,
        revokedAt: null,
      },
    ],
  }));
  const caps = {
    requests_per_minute: 10,
    requests_per_day: 100,
    checkouts_per_hour: 10,
    open_checkouts: 1,
    failed_payments_per_hour: 1,
    live_secret_keys: 1,
    live_publishable_keys: 1,
    webhook_endpoints: 1,
    oauth_apps: 1,
  };
  answer('GET', '/usage', () => ({
    data: {
      mode: 'live',
      plan: 'free',
      plans: {
        free: caps,
        pro: { ...caps, live_secret_keys: 10 },
        business_pro: caps,
      },
      testRequestsPerMinute: 60,
      testWebhookEndpoints: 5,
      thisMinute: { secret: 0, publishable: 0 },
      today: { secret: 0, publishable: 0 },
      todayResetsAt: null,
      checkoutsThisHour: 0,
      liveSecretKeys: 1,
      livePublishableKeys: 0,
      webhookEndpoints: 0,
      monthCalls: 0,
    },
  }));
  await open('/dashboard/dev/key?mode=live');
  await words(/You’re using your 1 live secret key on Free/);
  expect(barButton('Make')?.off).toBe(true);
  await button('See Pro');
  expect(pages()).toEqual(['form']);
});
