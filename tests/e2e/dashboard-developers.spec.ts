import { expect, test } from '@playwright/test';
import {
  endpoint,
  ID,
  key,
  keySheet,
  NOW,
  ok,
  overview,
  refuse,
  row,
  signedIn,
  stub,
  usage,
  useMode,
  type Api,
} from './developer-stubs';
import { expectAccessible } from './helpers';
import { sql } from './ops-helpers';
import { posterOn } from './poster-preview';

// The developer dashboard (public API step 6b, boards D1–D5): behaviour and accessibility. How it
// looks is checked by eye on the PR's screenshots. The developer routes are answered by the test
// (developer-stubs.ts) so each state is exact; one test at the end makes a test key through the
// real API. The poster is on per browser (posterOn); the live stream is answered with 204.

test.describe('developer dashboard', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('closed: Soon. and no Developers in More', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: 404 });
    await signedIn(page, testInfo);
    await page.goto('/dashboard');
    await page.locator('.dps-me').click();
    const more = page.getByRole('dialog', { name: 'More' });
    await expect(more.getByRole('link', { name: 'Get help' })).toBeVisible();
    await expect(more.getByRole('link', { name: 'Developers' })).toHaveCount(0);
    await page.goto('/dashboard/developers');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Soon.' }),
    ).toBeVisible();
    await expect(
      page.getByText('Developer tools aren’t open on TipMe yet.'),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Back to Home' }),
    ).toHaveAttribute('href', '/dashboard');
    await expectAccessible(page);
  });

  test('open: More leads to Developers; D1 shows the steps', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview({ testKey: true }) });
    await signedIn(page, testInfo);
    await page.goto('/dashboard');
    await page.locator('.dps-me').click();
    await page
      .getByRole('dialog', { name: 'More' })
      .getByRole('link', { name: 'Developers' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/developers$/);
    const home = page.getByTestId('developers-home');
    await expect(
      home.getByRole('heading', { level: 1, name: 'Test.' }),
    ).toBeVisible();
    await expect(
      home.getByRole('region', { name: 'Get started' }),
    ).toContainText('1 of 5 done');
    await expect(
      page
        .getByRole('navigation', { name: 'Developers' })
        .getByRole('link', { name: 'Overview' }),
    ).toHaveAttribute('aria-current', 'page');
    await expectAccessible(page);
  });

  test('D2: a test key is shown once, then masked', async ({
    page,
  }, testInfo) => {
    const api: Api = { keys: [] };
    api.on = {
      'POST /keys': (route, body) => {
        const b = body as { name: string; mode: 'test' };
        const made = key(7, { name: b.name, last4: 'Zx9Q' });
        api.keys = [made];
        return ok(
          route,
          { ...made, key: 'tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx9Q' },
          201,
        );
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByLabel('Name').fill('Shop server');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      'tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx9Q',
    );
    await expect(sheet).toContainText('You won’t see this key again');
    await expectAccessible(page);
    await sheet.getByRole('button', { name: 'I’ve saved it' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('developers-keys')).toContainText(
      'tm_test_sk_••••Zx9Q',
    );
    await expect(
      page.getByText('tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx9Q'),
    ).toHaveCount(0);
  });

  test('D2: a live key needs the emailed code; a wrong code keeps the step', async ({
    page,
  }, testInfo) => {
    const api: Api = { keys: [], usage: usage() };
    const codes: string[] = [];
    api.on = {
      'POST /keys': (route, body) => {
        const b = body as { emailCode?: string; name: string };
        codes.push(b.emailCode ?? '');
        if (b.emailCode !== '123456')
          return refuse(route, 400, {
            code: 'CODE_INVALID',
            message: 'Wrong code.',
          });
        const made = key(8, { name: b.name, mode: 'live', last4: 'Lv01' });
        api.keys = [made];
        return ok(
          route,
          { ...made, key: 'tm_live_sk_bbbbbbbbbbbbbbbbbbbbLv01' },
          201,
        );
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await useMode(page, 'Live');
    await expect(
      page.getByText('Live mode: keys here take real tips.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByLabel('Name').fill('Live server');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await expect(
      sheet.getByRole('heading', { name: 'Check it’s you' }),
    ).toBeVisible();
    expect(api.seen).toContain('POST /keys/code');
    await sheet.getByLabel('Code').fill('111111');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    await expect(sheet).toContainText(
      'That code isn’t right. Check it, or send a new code.',
    );
    await expect(sheet.getByLabel('Code')).toBeVisible();
    await expectAccessible(page);
    await sheet.getByLabel('Code').fill('123456');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      'tm_live_sk_bbbbbbbbbbbbbbbbbbbbLv01',
    );
    expect(codes).toEqual(['111111', '123456']);
  });

  test('D2: the live key limit, held keys and a running roll in plain words', async ({
    page,
  }, testInfo) => {
    const live = [key(1, { mode: 'live' }), key(2, { mode: 'live' })];
    const expiring = key(3, {
      status: 'expiring',
      expiresAt: '2026-12-19T10:00:00.000Z',
    });
    const api: Api = {
      keys: [...live, key(4), expiring],
      usage: usage({ liveSecretKeys: 2 }),
      on: {
        'POST /keys': (route) =>
          refuse(route, 403, {
            code: 'LIVE_KEY_HELD',
            message: 'Held.',
            availableFrom: '2026-12-20T09:00:00.000Z',
          }),
      },
    };
    api.on![`POST /keys/${ID('key', 4)}/roll`] = (route) =>
      refuse(route, 409, { code: 'API_KEY_ROLL_RUNNING', message: 'Running.' });
    await stub(page, api);
    await signedIn(page, testInfo);
    // Test mode: the roll of a key whose sibling is still in its last day is refused.
    await page.goto('/dashboard/developers/keys');
    const screen = page.getByTestId('developers-keys');
    await screen.getByRole('button', { name: 'Roll' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByRole('button', { name: 'Roll key' }).click();
    await expect(sheet).toContainText(
      'A roll is already running for this key type. It ends',
    );
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    // Live: the plan's two secret keys are held.
    await useMode(page, 'Live');
    await expect(screen).toContainText('Live secret keys');
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    await expect(sheet).toContainText(
      'You have 2 live secret keys, the most on Free.',
    );
    await expect(
      sheet.getByRole('button', { name: 'Make key' }),
    ).toBeDisabled();
    // A publishable key has its own count: the email-change hold answers.
    await sheet.getByLabel('Publishable key').check();
    await sheet.getByLabel('Name').fill('Tip button');
    await sheet.getByLabel('Allowed websites').fill('https://shop.example.com');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await sheet.getByLabel('Code').fill('123456');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    await expect(sheet).toContainText(
      /Live keys can be made from .+, 72 hours after your email changed\./,
    );
  });

  test('D2: revoke asks, then the key goes', async ({ page }, testInfo) => {
    const api: Api = { keys: [key(1)] };
    api.on = {
      [`DELETE /keys/${ID('key', 1)}`]: (route) => {
        api.keys = [key(1, { status: 'revoked', revokedAt: NOW })];
        return ok(route, null, 204);
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await page.getByRole('button', { name: 'Revoke' }).click();
    await expect(page.getByText('Revoke Shop server 1?')).toBeVisible();
    await page.getByRole('button', { name: 'Yes, revoke it' }).click();
    await expect(page.getByRole('region', { name: 'Revoked' })).toContainText(
      'Shop server 1',
    );
    expect(api.seen).toContain(`DELETE /keys/${ID('key', 1)}`);
  });

  test('D3: add an endpoint, its secret once; test events on test endpoints only', async ({
    page,
  }, testInfo) => {
    const api: Api = {
      keys: [key(1), key(2, { mode: 'live' })],
      endpoints: [endpoint(1), endpoint(2, { mode: 'live' })],
    };
    api.on = {
      'POST /webhook-endpoints': (route, body) => {
        const b = body as { url: string };
        const made = endpoint(3, { url: b.url });
        api.endpoints = [...api.endpoints!, made];
        return ok(
          route,
          { ...made, secret: 'tm_whsec_cccccccccccccccccccc' },
          201,
        );
      },
      [`POST /webhook-endpoints/${ID('we', 1)}/test-event`]: (route) =>
        ok(route, {
          id: 'whd_1',
          eventId: 'evt_1',
          eventType: 'ping',
          status: 'pending',
          attempts: 0,
          lastAttemptAt: null,
          lastStatusCode: null,
          lastError: null,
          lastResponse: null,
          nextAttemptAt: NOW,
          createdAt: NOW,
        }),
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/webhooks');
    await page.getByRole('button', { name: 'Add an endpoint' }).first().click();
    const sheet = page.getByTestId('dpd-ep-sheet');
    await sheet.getByLabel('Address').fill('https://shop.example.com/new');
    await sheet.getByRole('button', { name: 'Add endpoint' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      'tm_whsec_cccccccccccccccccccc',
    );
    await sheet.getByRole('button', { name: 'I’ve saved it' }).click();
    // A test endpoint: the test event is offered and sent.
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 1)}`);
    await page.getByRole('button', { name: 'Send a test event' }).click();
    await expect(
      page.getByText('Test event sent. It shows in the deliveries below.'),
    ).toBeVisible();
    await expectAccessible(page);
    // A live endpoint: no test event.
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 2)}`);
    await expect(
      page.getByRole('switch', { name: 'Endpoint on' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Send a test event' }),
    ).toHaveCount(0);
  });

  test('D4: filters ask the server; Load more brings the next page', async ({
    page,
  }, testInfo) => {
    const api: Api = { keys: [key(1)] };
    api.on = {
      'GET /requests/summary': (route) =>
        ok(route, { calls: 1284, refused: 31, errors: 2 }),
      'GET /requests': (route) => {
        const q = new URL(route.request().url()).searchParams;
        if (q.get('cursor'))
          return ok(route, { requests: [row(3)], nextCursor: null });
        if (q.get('status') === '4xx')
          return ok(route, { requests: [], nextCursor: null });
        return ok(route, {
          requests: [row(1), row(2, 400)],
          nextCursor: '123_9',
        });
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/log');
    const log = page.getByTestId('developers-log');
    await expect(log).toContainText('Calls, last 30 days');
    await expect(log).toContainText('1,284');
    const table = log.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(3);
    await expect(table).toContainText(ID('req', 1));
    await log.getByRole('button', { name: 'Load more' }).click();
    await expect(table.getByRole('row')).toHaveCount(4);
    expect(api.seen!.some((s) => s.includes('cursor=123_9'))).toBe(true);
    await expectAccessible(page);
    await log.getByLabel('Answer').selectOption('4xx');
    await expect(log).toContainText('No calls match these filters.');
    expect(
      api.seen!.some(
        (s) => s.startsWith('GET /requests?') && s.includes('status=4xx'),
      ),
    ).toBe(true);
    await log.getByRole('button', { name: 'Clear filters' }).click();
    await expect(table.getByRole('row')).toHaveCount(3);
  });

  test('D5: today’s count, the near-limit slip and the plan table', async ({
    page,
  }, testInfo) => {
    await stub(page, {
      usage: usage({ today: { secret: 4210, publishable: 312 } }),
    });
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/usage');
    await useMode(page, 'Live');
    const screen = page.getByTestId('developers-usage');
    await expect(
      screen.getByRole('img', { name: '4,210 server calls today' }),
    ).toBeVisible();
    await expect(screen).toContainText(
      'You’ve used 84% of today’s server calls.',
    );
    await expect(
      screen.getByRole('link', { name: 'See Pro' }).first(),
    ).toHaveAttribute('href', '/dashboard/pro');
    const table = screen.locator('table.dpd-lim');
    await expect(table).toContainText('(your plan)');
    await expect(table).toContainText('50,000');
    await expectAccessible(page);
    await useMode(page, 'Test');
    await expect(screen).toContainText(
      'calls a minute in test mode, on every plan.',
    );
  });

  test('live closed: every screen says so and offers Test', async ({
    page,
  }, testInfo) => {
    await stub(page, { overview: overview({}, false) });
    await signedIn(page, testInfo);
    for (const path of ['keys', 'webhooks', 'log', 'usage']) {
      await page.goto(`/dashboard/developers/${path}`);
      await useMode(page, 'Live');
      await expect(
        page.getByText('The live API isn’t open yet.'),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Switch to Test' }).click();
    await expect(
      page.getByText('Test mode: nothing here touches real money.'),
    ).toBeVisible();
  });

  test('phone: no sideways scroll on any screen @mobile', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stub(page, {
      keys: [key(1), key(2, { kind: 'publishable' })],
      endpoints: [endpoint(1)],
      on: {
        'GET /requests': (route) =>
          ok(route, { requests: [row(1), row(2, 500)], nextCursor: null }),
        'GET /requests/summary': (route) =>
          ok(route, { calls: 2, refused: 0, errors: 1 }),
      },
    });
    await signedIn(page, testInfo);
    for (const path of [
      '',
      '/keys',
      '/webhooks',
      `/webhooks?id=${ID('we', 1)}`,
      '/log',
      '/usage',
    ]) {
      await page.goto(`/dashboard/developers${path}`);
      await expect(page.locator('.dpd h1').first()).toBeVisible();
      const wide = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(wide, `sideways scroll on ${path || '/'}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('developer dashboard, real API', () => {
  test('a test key made through the dashboard', async ({
    context,
    page,
  }, testInfo) => {
    await posterOn(context);
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('developer_test_mode', true, 'staff', now(), 'e2e: developer dashboard')
       ON CONFLICT (key) DO UPDATE SET enabled = true`,
    );
    await signedIn(page, testInfo);
    // The switch is read fresh by the API; a reload covers any moment before it answers.
    await expect(async () => {
      await page.goto('/dashboard/developers/keys');
      await expect(
        page.getByRole('button', { name: 'Make a key' }).first(),
      ).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByLabel('Name').fill('e2e server');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      /^tm_test_sk_\w{4,}$/,
    );
    const shown = (await sheet.getByTestId('dpd-revealed').textContent())!;
    await sheet.getByRole('button', { name: 'I’ve saved it' }).click();
    await expect(page.getByTestId('developers-keys')).toContainText(
      `tm_test_sk_••••${shown.slice(-4)}`,
    );
  });
});
