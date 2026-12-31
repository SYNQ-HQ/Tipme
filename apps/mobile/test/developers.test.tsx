import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { screen } from 'expo-router/testing-library';

import type { WebhookEndpointView } from '@tipme/contracts';
import { firstCall } from '@/lib/redesign-developers';
import { say } from '~/ui/toast';
import { barButton, barMenu } from './bar-menu';
import { answer, forgetAnswers, HOOK, watch } from './developers-help';
import { flip, open, wordsOn } from './open';
import { at, follow, link, press, words } from './seen';
import { answer as choose } from './steps';
import { Ask } from '~/ui/ask';
import { typeSearch } from './typed-search';

// Developers on the iPhone (the board, batch 26): its own page and what each part shows. What is made or
// changed in a sheet is in developers-sheets.test.tsx; apps in developers-apps.test.tsx.
const AT = '/dashboard/developers';
const KEY = 'key_demo00000000000000000001';
const MODE = 'Test or live';
let alert: jest.SpyInstance;
beforeEach(() => {
  localStorage.removeItem('tipme-developer-mode');
  alert = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  forgetAnswers();
  alert.mockRestore();
  say('');
});
const steps = {
  testKey: true,
  testCall: false,
  testCheckoutPaid: false,
  testEndpoint: false,
  liveKey: false,
};
const overview = (more: Record<string, unknown> = {}) =>
  answer('GET', '/overview', () => ({
    data: {
      modes: { test: true, live: true },
      oauthApps: true,
      steps,
      ...more,
    },
  }));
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

describe('its first page', () => {
  test('what is left to set up, then every part with how many it has', async () => {
    overview();
    await open(AT);
    await words(/Get set up\s+Make a test key\s+Make your first call/);
    expect(await screen.findByLabelText('Make a test key. Done')).toBeTruthy();
    await link('Make your first call. Not yet');
    await link(/^Keys\s*2$/);
    await link(/^Webhooks\s*2$/);
    await link(/^Apps\s*2$/);
    await link(/^Log/);
    await link(/^Usage/);
    await link(/^Tip button/);
    await words('Test never moves real money.');
    // Nothing here says how TipMe itself is doing: it is not known.
    await link('Status');
    for (const guide of [
      'Quick start',
      'Keys and scopes',
      'Test mode',
      'Webhooks',
      'Errors',
      'API reference',
    ])
      expect(
        (await screen.findAllByRole('link', { name: `Guide: ${guide}` }))
          .length,
      ).toBeGreaterThan(0);
    expect(wordsOn(screen)).not.toContain('All working');
  });
  test('Live has no setting up, and its own counts', async () => {
    overview();
    await open(AT);
    await link(/^Keys\s*2$/);
    await barMenu(MODE)!.choose('Live');
    await link(/^Keys\s*0$/);
    expect(wordsOn(screen)).not.toContain('Get set up');
    await words('Live keys take real money.');
    expect(localStorage.getItem('tipme-developer-mode')).toBe('live');
  });
  test('Live can’t be chosen while it is closed, and Apps isn’t offered while it is', async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
    overview({ modes: { test: true, live: false }, oauthApps: false });
    await open(AT);
    await words('Get set up');
    const live = barMenu(MODE)!.items.find((one) => one.title === 'Live');
    expect(live).toMatchObject({ disabled: true });
    await words('Live isn’t open yet');
    expect(screen.queryByRole('link', { name: /^Apps/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Go live/ })).toBeNull();
  });
  test('all set up, the steps are gone', async () => {
    overview({
      steps: {
        testKey: true,
        testCall: true,
        testCheckoutPaid: true,
        testEndpoint: true,
        liveKey: true,
      },
    });
    await open(AT);
    await link(/^Keys/);
    expect(wordsOn(screen)).not.toContain('Get set up');
  });
  test('not open here: it says so, and offers nothing', async () => {
    answer('GET', '/overview', () => ({ status: 404, error: { code: 'X' } }));
    await open(`${AT}/keys`);
    await words('Developer tools aren’t open yet');
    expect(barMenu(MODE)).toBeNull();
    expect(barButton('New key')).toBeNull();
  });
  test('it didn’t load: trying again brings it', async () => {
    answer('GET', '/overview', () => ({ status: 500, error: { code: 'X' } }));
    await open(AT);
    await words('That didn’t load');
    forgetAnswers();
    await press('Try again');
    await link(/^Keys/);
  });
  test('the first call is copied whole', async () => {
    overview();
    const copy = jest
      .spyOn(Clipboard, 'setStringAsync')
      .mockResolvedValue(true);
    await open(AT);
    await follow(/^Make your first call/);
    await at(`${AT}/step/call`);
    await press('Copy');
    await waitFor(() => expect(copy).toHaveBeenCalledWith(firstCall));
    await words('Copied');
    copy.mockRestore();
  });
});

describe('Keys', () => {
  test('each key, what it is for and when it was used; the ones turned off under them', async () => {
    await open(`${AT}/keys`);
    await words(/Bookings site\s+Secret\. Used today/);
    await words(/Tip button on my blog\s+For websites\. Used yesterday/);
    await words(/Turned off\s+First try\s+Turned off on/);
  });
  test('none yet', async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
    await open(`${AT}/keys`);
    await words('No live keys yet');
    await press('New live key');
    await at('/dashboard/dev/key');
    await words('We’ll email you a code first.');
  });
  test('one key: what it is and what it can do, and turned off only after it is asked about', async () => {
    const off = watch('DELETE', `/keys/${KEY}`);
    await open(`${AT}/keys`);
    await follow(/^Bookings site/);
    await at(`${AT}/keys/${KEY}`);
    await words(/Kind\s+Secret/);
    await words(/It can\s+Your page/);
    await press('Turn off');
    expect(alert).toHaveBeenCalledWith(
      'Turn off this key?',
      expect.stringContaining('You can’t turn it back on.'),
      expect.anything(),
    );
    expect(off).not.toHaveBeenCalled();
    await choose(alert, 'Turn off');
    await waitFor(() => expect(off).toHaveBeenCalledTimes(1));
    await at(`${AT}/keys`);
    await words(/Turned off\s+Bookings site/);
  });
  test('a key that isn’t there', async () => {
    await open(`${AT}/keys/key_demo00000000000000000099`);
    await words('We can’t find this key');
  });
  test('live keys paused for payments that failed say so, and until when', async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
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
          pausedUntil: '2099-12-01T09:00:00.000Z',
          expiresAt: null,
          revokedAt: null,
        },
      ],
    }));
    await open(`${AT}/keys`);
    await words(/Your live keys are paused until/);
    await link('See the log');
  });
});

describe('Webhooks', () => {
  test('each with its address, and whether it is on', async () => {
    await open(`${AT}/webhooks`);
    await words(/Bookings server\s+bookings\.example\.com\/tipme\s+On/);
    await words(/old\.example\.com\/hooks\s+Turned off by TipMe\s+Off/);
  });
  test('one: turned off and on, tested, and what was sent', async () => {
    const changed = watch('PATCH', `/webhook-endpoints/${HOOK}`);
    const tested = watch('POST', `/webhook-endpoints/${HOOK}/test-event`);
    await open(`${AT}/webhooks`);
    await follow(/^Bookings server/);
    await words(/Address\s+bookings\.example\.com\/tipme/);
    await words(/Signing secret\s+Ends in 0001/);
    await words(/Sent lately\s+tip\.paid/);
    await press('Send a test');
    await words('Test event sent');
    await words(/Sent lately\s+ping/);
    expect(tested).toHaveBeenCalledTimes(1);
    await flip(await screen.findByRole('switch', { name: 'On' }));
    await waitFor(() =>
      expect(changed.mock.lastCall?.[0].body).toEqual({ enabled: false }),
    );
  });
  test('one that TipMe turned off says why, and can be turned on again', async () => {
    const changed = watch(
      'PATCH',
      '/webhook-endpoints/we_demo00000000000000000002',
    );
    await open(`${AT}/webhooks?id=we_demo00000000000000000002`);
    await words(/TipMe turned this off/);
    expect(screen.queryByRole('switch')).toBeNull();
    await press('Turn on again');
    await screen.findByRole('switch', { name: 'On' });
    expect(changed.mock.lastCall![0].body).toEqual({ enabled: true });
  });
  test('turned off after a recovery: to check the address first', async () => {
    liveHook({ enabled: false, disabledReason: 'recovered' });
    await open(`${AT}/webhooks?id=${HOOK}`);
    await words(/when your account was recovered/);
    await words(/Check the address is yours/);
    // A test can only be sent in Test.
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull();
  });
  test('one is removed only after it is asked about, then the list is there', async () => {
    const asked = watch('DELETE', `/webhook-endpoints/${HOOK}`);
    await open(`${AT}/webhooks`);
    await follow(/^Bookings server/);
    await press('Remove');
    expect(asked).not.toHaveBeenCalled();
    await choose(alert, 'Remove');
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await words(/old\.example\.com/);
  });
  test('one message: what the server answered, and sending it again', async () => {
    const again = watch(
      'POST',
      `/webhook-endpoints/${HOOK}/deliveries/whd_demo00000000000000000001/resend`,
    );
    await open(`${AT}/webhooks`);
    await follow(/^Bookings server/);
    await fireEvent.press(
      (await screen.findAllByRole('link', { name: /^tip\.paid/ }))[0]!,
    );
    await words(/Your server answered\s+200/);
    await words(/Tries\s+1/);
    await press('Send again');
    await waitFor(() => expect(again).toHaveBeenCalledTimes(1));
    await words('Sent again');
  });
  test('one still being tried can’t be sent again yet', async () => {
    await open(`${AT}/webhooks`);
    await follow(/^Bookings server/);
    await follow(/^checkout\.expired/);
    await words(/Next try/);
    await words('Something went wrong on the bookings server.');
    expect(screen.queryByRole('button', { name: 'Send again' })).toBeNull();
  });
  test('live, with no live key: a key comes first', async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
    await open(`${AT}/webhooks`);
    await words(
      /No webhooks yet\s+TipMe tells your server when a tip arrives\. Make a live key first\./,
    );
    await press('New live key');
    await at('/dashboard/dev/key');
  });
});

describe('Log', () => {
  test('how many calls, and each of them', async () => {
    await open(`${AT}/log`);
    await words(
      /Last 30 days\s+Calls\s+126\s+Refused\s+\d+\s+TipMe errors\s+\d+/,
    );
    await words(/\/v1\/checkouts\s+POST, Today, \d\d:\d\d/);
    await words('If you ask for help, send us the request id.');
  });
  test('the menu narrows it by answer, key, call and time', async () => {
    const asked = watch('GET', '/requests');
    const now = () => asked.mock.lastCall![0].query as URLSearchParams;
    await open(`${AT}/log`);
    await words(/\/v1\/checkouts/);
    await barMenu('Filter')!.choose('Refused');
    await waitFor(() => expect(now().get('status')).toBe('4xx'));
    await barMenu('Filter')!.choose('Bookings site');
    await waitFor(() => expect(now().get('key')).toBe(KEY));
    await barMenu('Filter')!.choose('Last 30 days');
    await waitFor(() => expect(now().get('window')).toBe('30d'));
    await barMenu('Filter')!.choose('/v1/tips');
    await words('Nothing matches');
    await press('Clear filters');
    await words(/\/v1\/checkouts/);
    expect(now().get('status')).toBeNull();
  });
  test('older ones follow the ones shown', async () => {
    const rows = () =>
      screen.queryAllByRole('link', { name: /^\/v1\// }).length;
    await open(`${AT}/log`);
    await waitFor(() => expect(rows()).toBe(34));
    await barMenu('Filter')!.choose('Last 30 days');
    await waitFor(() => expect(rows()).toBe(50));
    await press('Show older');
    await waitFor(() => expect(rows()).toBe(100));
  });
  test('a request id is checked before it is looked for', async () => {
    const asked = watch('GET', '/requests');
    await open(`${AT}/log`);
    await words(/\/v1\/checkouts/);
    const before = asked.mock.calls.length;
    await typeSearch('req_nope');
    await words(/A request id starts with req_/);
    expect(asked).toHaveBeenCalledTimes(before);
    await typeSearch('req_demo00000000000000001004');
    await waitFor(() =>
      expect(asked.mock.lastCall![0].query.get('requestId')).toBe(
        'req_demo00000000000000001004',
      ),
    );
  });
  test('one call: what it was, and its id to copy', async () => {
    const copy = jest
      .spyOn(Clipboard, 'setStringAsync')
      .mockResolvedValue(true);
    await open(`${AT}/log`);
    await fireEvent.press(
      (await screen.findAllByRole('link', { name: /^\/v1\/balance/ }))[0]!,
    );
    await words(/Refused: 403/);
    await words(/Call\s+GET \/v1\/balance/);
    await words(/Took\s+\d+ ms/);
    await press(/^Copy/);
    expect(copy).toHaveBeenCalledWith('req_demo00000000000000001005');
    copy.mockRestore();
  });
  test('none yet', async () => {
    answer('GET', '/requests/summary', () => ({
      data: { calls: 0, refused: 0, errors: 0 },
    }));
    await open(`${AT}/log`);
    await words(/No calls yet\s+Each call you make shows here/);
    expect(barMenu('Filter')).toBeNull();
  });
});

describe('Usage', () => {
  test('in Test, and what each plan allows', async () => {
    await open(`${AT}/usage`);
    await words(/A minute\s+4 of 60/);
    await follow('What each plan allows');
    await at(`${AT}/usage/plans`);
    await screen.findByLabelText(/^Calls a minute\. Free: [\d,]+\. Pro/);
  });
  test('in Live, what is used of the plan', async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
    await open(`${AT}/usage`);
    await words(/A day, from your server\s+5 of [\d,]+/);
    await words(/Secret keys\s+0 of/);
    await words(/Apps\s+2 of/);
  });
  test('nearly full is said', async () => {
    const all = { free: {}, pro: {}, business_pro: {} };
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
    localStorage.setItem('tipme-developer-mode', 'live');
    answer('GET', '/usage', () => ({
      data: {
        mode: 'live',
        plan: 'free',
        plans: Object.fromEntries(Object.keys(all).map((name) => [name, caps])),
        testRequestsPerMinute: 60,
        testWebhookEndpoints: 5,
        thisMinute: { secret: 10, publishable: 0 },
        today: { secret: 5, publishable: 0 },
        todayResetsAt: null,
        checkoutsThisHour: 1,
        liveSecretKeys: 0,
        livePublishableKeys: 0,
        webhookEndpoints: 0,
        monthCalls: 5,
      },
    }));
    await open(`${AT}/usage`);
    await words('Full. New calls are refused until the next minute.');
    await link('See Pro');
  });
});

test('its parts open from QR, one page at a time', async () => {
  await open('/dashboard/qr');
  await follow('Developers');
  await at(AT);
  await follow(/^Webhooks/);
  await at(`${AT}/webhooks`);
});
