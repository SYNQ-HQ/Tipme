import { expect, test } from '@playwright/test';
import { allowClipboard, readClipboard } from './helpers';
import {
  copyThenSave,
  endpoint,
  expectDevelopersAccessible,
  expectHeldOpen,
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
    await expectDevelopersAccessible(page);
  });

  test('the old dashboard never asks about Developers', async ({
    browser,
  }, testInfo) => {
    // A browser without the poster: the old dashboard has no Developers link (fix round 1, M1).
    const context = await browser.newContext();
    const page = await context.newPage();
    const asked: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/v1/me/developer/')) asked.push(r.url());
    });
    await signedIn(page, testInfo);
    await page.goto('/dashboard');
    await expect(page.locator('main.dps')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    await context.close();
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
    await expectDevelopersAccessible(page);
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
    // The new step takes focus: Copy (fix round 1, I2).
    await expect(sheet.getByRole('button', { name: 'Copy' })).toBeFocused();
    await expectDevelopersAccessible(page);
    await expectHeldOpen(page, sheet, 'tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx9Q');
    await copyThenSave(page, sheet);
    await expect(sheet).toBeHidden();
    // Back to the button that opened it.
    await expect(
      page.getByRole('button', { name: 'Make a key' }).first(),
    ).toBeFocused();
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
    await expect(sheet.getByLabel('Code', { exact: true })).toBeFocused();
    await sheet.getByLabel('Code', { exact: true }).fill('111111');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    await expect(sheet).toContainText(
      'That code isn’t right. Check it, or send a new code.',
    );
    await expect(sheet.getByLabel('Code', { exact: true })).toBeVisible();
    await expectDevelopersAccessible(page);
    await sheet.getByLabel('Code', { exact: true }).fill('123456');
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
          refuse(route, 409, {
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
    await expect(
      sheet.getByLabel('Keep it working for 24 hours'),
    ).toBeFocused();
    await sheet.getByRole('button', { name: 'Roll key' }).click();
    await expect(sheet).toContainText(
      'A roll is already running for this key type. It ends',
    );
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(
      screen.getByRole('button', { name: 'Roll' }).first(),
    ).toBeFocused();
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
    // Wait for the code step: until it shows, the make form is still there.
    await expect(
      sheet.getByRole('heading', { name: 'Check it’s you' }),
    ).toBeVisible();
    await sheet.getByLabel('Code', { exact: true }).fill('123456');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    await expect(sheet).toContainText(
      /Live keys and webhooks can be set up from .+, 72 hours after your email changed\./,
    );
    // Back on the form, the refusal takes focus rather than leaving it on the page (re-review N2).
    await expect(
      sheet
        .getByRole('alert')
        .filter({ hasText: 'Live keys and webhooks can be set up' }),
    ).toBeFocused();
  });

  test('D2: the limit slip takes focus when it replaces a refusal after the list reloads', async ({
    page,
  }, testInfo) => {
    // One live secret key of Free's two; another tab makes the second while this sheet is open.
    const api: Api = {
      keys: [key(1, { mode: 'live' })],
      usage: usage({ liveSecretKeys: 1 }),
    };
    api.on = {
      'POST /keys': (route) => {
        api.keys = [...api.keys!, key(2, { mode: 'live' })];
        return refuse(route, 409, {
          code: 'API_KEY_LIMIT',
          message: 'Limit.',
        });
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await useMode(page, 'Live');
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByLabel('Name').fill('Second server');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await sheet.getByLabel('Code', { exact: true }).fill('123456');
    await sheet.getByRole('button', { name: 'Make live key' }).click();
    // The lists are read again and the limit slip replaces the API's words: focus moves to it
    // (tabIndex -1, an alert), not lost to the page (review of #545).
    const slip = sheet
      .getByRole('alert')
      .filter({ hasText: 'You have 2 live secret keys, the most on Free.' });
    await expect(slip).toBeVisible();
    await expect(slip).toBeFocused();
    await expect(slip).toHaveAttribute('tabindex', '-1');
    await expectDevelopersAccessible(page);
  });

  test('D2: Close anyway closes before a copy; once copied, Escape and the backdrop close it', async ({
    page,
  }, testInfo) => {
    await allowClipboard(page);
    let n = 10;
    const api: Api = { keys: [] };
    api.on = {
      'POST /keys': (route) => {
        n += 1;
        const made = key(n, { last4: `Zx${n}` });
        api.keys = [...api.keys!, made];
        return ok(
          route,
          { ...made, key: `tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx${n}` },
          201,
        );
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    const sheet = keySheet(page);
    const make = async () => {
      await page.getByRole('button', { name: 'Make a key' }).first().click();
      await sheet.getByLabel('Name').fill('Shop server');
      await sheet.getByRole('button', { name: 'Make key' }).click();
      await expect(sheet.getByTestId('dpd-revealed')).toBeVisible();
    };
    // The phone's pull-down on a held sheet asks too, and leaves it open (review of #554, M3).
    await make();
    const top = sheet.locator('.dps-sheet__top');
    const pull = { pointerType: 'touch', pointerId: 7, isPrimary: true };
    await top.dispatchEvent('pointerdown', { ...pull, clientY: 100 });
    await top.dispatchEvent('pointermove', { ...pull, clientY: 300 });
    await top.dispatchEvent('pointerup', { ...pull, clientY: 300 });
    await expect(
      sheet.getByRole('button', { name: 'Keep it open' }),
    ).toBeFocused();
    await expect(sheet).toBeVisible();
    // Close anyway, after asking.
    await page.keyboard.press('Escape');
    await sheet.getByRole('button', { name: 'Close anyway' }).click();
    await expect(sheet).toBeHidden();
    // Copied: Escape closes it as any sheet, with no question.
    await make();
    await sheet.getByRole('button', { name: 'Copy' }).click();
    await expect(sheet.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await readClipboard(page)).toBe(
      'tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx12',
    );
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    // Copied, then the backdrop.
    await make();
    await sheet.getByRole('button', { name: 'Copy' }).click();
    await expect(sheet.getByRole('button', { name: 'Copied' })).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(sheet).toBeHidden();
    // Copied by hand (select it, then the keyboard): counted as copied too (review of #554, M4).
    await make();
    await sheet.getByTestId('dpd-revealed').selectText();
    await page.keyboard.press('ControlOrMeta+c');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    // A new key asks again: copying one key doesn't free the next.
    await make();
    await page.keyboard.press('Escape');
    await expect(
      sheet.getByRole('button', { name: 'Keep it open' }),
    ).toBeFocused();
  });

  test('D2: Back from a held reveal leaves no sheet over the page', async ({
    page,
  }, testInfo) => {
    const api: Api = { keys: [] };
    api.on = {
      'POST /keys': (route) =>
        ok(
          route,
          {
            ...key(7, { name: 'Shop server', last4: 'Zx9Q' }),
            key: 'tm_test_sk_aaaaaaaaaaaaaaaaaaaaZx9Q',
          },
          201,
        ),
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers');
    await page.getByRole('link', { name: 'API keys' }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/developers\/keys$/);
    await page.getByRole('button', { name: 'Make a key' }).first().click();
    const sheet = keySheet(page);
    await sheet.getByLabel('Name').fill('Shop server');
    await sheet.getByRole('button', { name: 'Make key' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toBeVisible();
    // Leaving the page is not closing the sheet: the held sheet mustn't open again behind the
    // next page (re-review of M6).
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard\/developers$/);
    await page.waitForTimeout(300);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page
      .getByRole('link', { name: 'API keys' })
      .first()
      .click({ timeout: 5000 });
    await expect(page).toHaveURL(/\/dashboard\/developers\/keys$/);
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
      [`POST /webhook-endpoints/${ID('we', 1)}/roll-secret`]: (route) =>
        ok(route, {
          ...endpoint(1, { previousSecretUntil: NOW, secretLast4: 'eeee' }),
          secret: 'tm_whsec_eeeeeeeeeeeeeeeeeeee',
        }),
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
    await expect(sheet.getByRole('button', { name: 'Copy' })).toBeFocused();
    await expectHeldOpen(
      page,
      sheet,
      'tm_whsec_cccccccccccccccccccc',
      'secret',
    );
    await copyThenSave(page, sheet);
    await expect(
      page.getByRole('button', { name: 'Add an endpoint' }).first(),
    ).toBeFocused();
    // A test endpoint: the test event is offered and sent.
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 1)}`);
    // The signing secret's last 4 (review of #545); on, so no "Turned off".
    const card = page.getByRole('region', { name: 'Endpoint' });
    await expect(card).toContainText('tm_whsec_••••s001');
    await expect(card.getByText('Turned off', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Send a test event' }).click();
    await expect(
      page.getByText('Test event sent. It shows in the deliveries below.'),
    ).toBeVisible();
    await expectDevelopersAccessible(page);
    // Roll secret asks first; focus goes to Yes, and back on Cancel (fix round 1, M11).
    await page.getByRole('button', { name: 'Roll secret' }).click();
    await expect(
      page.getByRole('button', { name: 'Yes, roll it' }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(
      page.getByRole('button', { name: 'Roll secret' }),
    ).toBeFocused();
    // Rolled: the new secret is held open until Done, then focus is back on Roll secret.
    await page.getByRole('button', { name: 'Roll secret' }).click();
    await page.getByRole('button', { name: 'Yes, roll it' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      'tm_whsec_eeeeeeeeeeeeeeeeeeee',
    );
    await expectHeldOpen(
      page,
      sheet,
      'tm_whsec_eeeeeeeeeeeeeeeeeeee',
      'secret',
    );
    await copyThenSave(page, sheet);
    await expect(sheet).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Roll secret' }),
    ).toBeFocused();
    await expect(card).toContainText('tm_whsec_••••eeee');
    // A live endpoint: no test event.
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 2)}`);
    await expect(
      page.getByRole('switch', { name: 'Endpoint on' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Send a test event' }),
    ).toHaveCount(0);
    // Its new secret takes the emailed code first.
    await page.getByRole('button', { name: 'Roll secret' }).click();
    await page.getByRole('button', { name: 'Yes, roll it' }).click();
    await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
    expect(api.seen).toContain('POST /keys/code');
  });

  test('D2: a live roll asks for the emailed code first', async ({
    page,
  }, testInfo) => {
    const liveKey = key(5, { mode: 'live', name: 'Live server' });
    const rolls: unknown[] = [];
    const api: Api = { keys: [liveKey], usage: usage({ liveSecretKeys: 1 }) };
    api.on = {
      [`POST /keys/${ID('key', 5)}/roll`]: (route, body) => {
        rolls.push(body);
        if ((body as { emailCode?: string }).emailCode !== '123456')
          return refuse(route, 400, {
            code: 'CODE_INVALID',
            message: 'Wrong code.',
          });
        const made = key(6, {
          mode: 'live',
          name: 'Live server',
          last4: 'Rl06',
        });
        const previous = key(5, {
          mode: 'live',
          name: 'Live server',
          status: 'expiring',
          expiresAt: '2026-12-19T12:00:00.000Z',
        });
        api.keys = [made, previous];
        return ok(
          route,
          { ...made, key: 'tm_live_sk_ddddddddddddddddddddRl06', previous },
          201,
        );
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await useMode(page, 'Live');
    await page.getByRole('button', { name: 'Roll' }).click();
    const sheet = keySheet(page);
    await expect(
      sheet.getByRole('heading', { name: 'Check it’s you' }),
    ).toBeVisible();
    expect(api.seen).toContain('POST /keys/code');
    await expect(sheet.getByLabel('Code', { exact: true })).toBeFocused();
    // A wrong code comes back to the code step with the refusal.
    await sheet.getByLabel('Code', { exact: true }).fill('111111');
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await expect(
      sheet.getByLabel('Keep it working for 24 hours'),
    ).toBeFocused();
    await sheet.getByRole('button', { name: 'Roll key' }).click();
    await expect(sheet).toContainText(
      'That code isn’t right. Check it, or send a new code.',
    );
    await expect(sheet.getByLabel('Code', { exact: true })).toBeVisible();
    // The right code rolls, and the new key is shown once.
    await sheet.getByLabel('Code', { exact: true }).fill('123456');
    await sheet.getByRole('button', { name: 'Continue' }).click();
    await sheet.getByRole('button', { name: 'Roll key' }).click();
    await expect(sheet.getByTestId('dpd-revealed')).toHaveText(
      'tm_live_sk_ddddddddddddddddddddRl06',
    );
    await expect(sheet).toContainText('Your old key keeps working until');
    await expectHeldOpen(page, sheet, 'tm_live_sk_ddddddddddddddddddddRl06');
    await copyThenSave(page, sheet);
    await expect(sheet).toBeHidden();
    // The Roll that opened it went with the old key's row: focus lands on the page heading.
    await expect(page.locator('#dpd-hi')).toBeFocused();
    expect(rolls).toEqual([
      { old: 'keep_24h', emailCode: '111111' },
      { old: 'keep_24h', emailCode: '123456' },
    ]);
  });

  test('D2: a pause holds every live key and is said once', async ({
    page,
  }, testInfo) => {
    const until = '2026-12-19T15:00:00.000Z';
    const api: Api = {
      keys: [
        key(1, { mode: 'live', pausedUntil: until }),
        key(2, { mode: 'live', kind: 'publishable', pausedUntil: until }),
      ],
      usage: usage({ liveSecretKeys: 1, livePublishableKeys: 1 }),
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto('/dashboard/developers/keys');
    await useMode(page, 'Live');
    const screen = page.getByTestId('developers-keys');
    await expect(
      screen.getByText(/^Your live keys are paused until /),
    ).toHaveCount(1);
    await expect(screen).toContainText('A key made now starts paused too.');
    await expect(screen.getByText('Paused', { exact: true })).toHaveCount(2);
    await expect(screen).not.toContainText('this key’s checkouts');
    await expectDevelopersAccessible(page);
    // Switching modes doesn't read the plan's live numbers again (re-review N3).
    await useMode(page, 'Test');
    await expect(screen.getByText(/^Your live keys are paused/)).toHaveCount(0);
    await useMode(page, 'Live');
    await expect(screen.getByText(/^Your live keys are paused/)).toHaveCount(1);
    expect(
      api.seen!.filter((r) => r.startsWith('GET /usage') && r.includes('live')),
    ).toHaveLength(1);
  });

  test('D3: a turned-off endpoint says when it went off (review of #545)', async ({
    page,
  }, testInfo) => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString();
    const api: Api = {
      endpoints: [
        endpoint(1, {
          enabled: false,
          disabledReason: 'failing',
          disabledAt: at,
        }),
        endpoint(2, { enabled: false, disabledAt: null }),
      ],
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 1)}`);
    const card = page.getByRole('region', { name: 'Endpoint' });
    await expect(card.getByText('Turned off', { exact: true })).toBeVisible();
    // Lagos time, as every developer screen says it.
    const time = new Date(at).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Lagos',
    });
    await expect(card).toContainText(time);
    await expectDevelopersAccessible(page);
    // Turned off before the moment was recorded: nothing is said.
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 2)}`);
    await expect(card).toContainText('tm_whsec_••••s002');
    await expect(card.getByText('Turned off', { exact: true })).toHaveCount(0);
  });

  test('D3: a webhook switched off by a recovery says so', async ({
    page,
  }, testInfo) => {
    const api: Api = {
      endpoints: [
        endpoint(1, {
          enabled: false,
          disabledReason: 'recovered',
          disabledAt: new Date().toISOString(),
        }),
      ],
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 1)}`);
    await expect(
      page.getByText('TipMe turned this off when your account was recovered.'),
    ).toBeVisible();
    await expect(
      page.getByText('Check the address is yours before you turn it on again.'),
    ).toBeVisible();
    await expect(page.getByText('Turned off by you')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Turn it back on' }),
    ).toBeVisible();
    await expectDevelopersAccessible(page);
  });

  test('D3: an edit can clear the description', async ({ page }, testInfo) => {
    const patches: unknown[] = [];
    const api: Api = {
      keys: [key(1)],
      endpoints: [endpoint(1, { description: 'Shop server' })],
    };
    api.on = {
      [`PATCH /webhook-endpoints/${ID('we', 1)}`]: (route, body) => {
        patches.push(body);
        const next = endpoint(1, { description: null });
        api.endpoints = [next];
        return ok(route, next);
      },
    };
    await stub(page, api);
    await signedIn(page, testInfo);
    await page.goto(`/dashboard/developers/webhooks?id=${ID('we', 1)}`);
    await page.getByRole('button', { name: 'Edit' }).click();
    const sheet = page.getByTestId('dpd-ep-sheet');
    await sheet.getByLabel('Description (optional)').fill('');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    expect(patches).toEqual([
      {
        url: 'https://shop.example.com/hooks/1',
        events: ['checkout.paid'],
        description: '',
      },
    ]);
    await expect(page.getByRole('button', { name: 'Edit' })).toBeFocused();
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
    await expectDevelopersAccessible(page);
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
    await expectDevelopersAccessible(page);
    await useMode(page, 'Test');
    await expect(screen).toContainText(
      'calls a minute in test mode, on every plan.',
    );
  });

  test('the Test mode pill reads 4.5:1 on every scene, light and dark (review of #554, I2)', async ({
    context,
    page,
  }, testInfo) => {
    await stub(page, {});
    await signedIn(page, testInfo);
    // Base (Developers), purple (Home), lilac (Tips), ink (Earnings).
    const pages = {
      base: '/dashboard/developers',
      purple: '/dashboard',
      lilac: '/dashboard/tips',
      ink: '/dashboard/earnings',
    };
    const seen: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      await context.addInitScript(
        (t) => localStorage.setItem('tm-theme', t),
        theme,
      );
      for (const [scene, path] of Object.entries(pages)) {
        await page.goto(path);
        const pill = page.locator('.dps .test-pill summary').first();
        await expect(pill).toBeVisible();
        // A page not yet ready for dark keeps light (themeFor): the label says what was shown.
        const shown = await page.locator('.dps').getAttribute('data-theme');
        // The words against what is behind them: the pill's tint laid over the first painted
        // ground under it, as the eye sees it.
        const ratio = await pill.evaluate((el) => {
          type Rgba = { r: number; g: number; b: number; a: number };
          const parse = (c: string): Rgba => {
            const [r = 0, g = 0, b = 0, a = 1] = (c.match(/[\d.]+/g) ?? []).map(
              Number,
            );
            return { r, g, b, a };
          };
          const over = (top: Rgba, under: Rgba): Rgba => ({
            r: top.r * top.a + under.r * (1 - top.a),
            g: top.g * top.a + under.g * (1 - top.a),
            b: top.b * top.a + under.b * (1 - top.a),
            a: 1,
          });
          const layers: Rgba[] = [];
          for (let n: Element | null = el; n; n = n.parentElement) {
            const bg = parse(getComputedStyle(n).backgroundColor);
            if (bg.a > 0) layers.push(bg);
            if (bg.a === 1) break;
          }
          let ground: Rgba = { r: 255, g: 255, b: 255, a: 1 };
          for (const layer of layers.reverse()) ground = over(layer, ground);
          const ink = over(parse(getComputedStyle(el).color), ground);
          const weights = [0.2126, 0.7152, 0.0722];
          const lum = (c: Rgba) =>
            [c.r, c.g, c.b]
              .map((v) => v / 255)
              .map((v) =>
                v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
              )
              .reduce((sum, v, i) => sum + v * (weights[i] ?? 0), 0);
          const a = lum(ink);
          const b = lum(ground);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        seen.push(`${scene} ${theme} (shown ${shown}): ${ratio.toFixed(2)}`);
        expect(ratio, `${scene} ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    testInfo.annotations.push({ type: 'ratios', description: seen.join('; ') });
    console.log(`Test mode pill: ${seen.join('; ')}`);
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
      keys: [
        key(1, {
          allowedOrigins: ['https://shop.example-store.com'],
          returnUrls: ['https://shop.example-store.com/thanks/after-tipping'],
        }),
        key(2, { kind: 'publishable' }),
      ],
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
    // A key's Details: long websites and return URLs stay inside their rows (re-review N1).
    await page.goto('/dashboard/developers/keys');
    await page.getByRole('button', { name: 'Details' }).first().click();
    const rows = page.locator('.dpd-kv > div');
    await expect(rows.first()).toBeVisible();
    await expect(page.locator('.dpd-kv')).toContainText(
      '/thanks/after-tipping',
    );
    // Every value sits inside its row and clear of its label (an end-aligned overflow runs left,
    // where scrollWidth can't see it).
    const over = await rows.evaluateAll((els) =>
      els
        .filter((row) => {
          const box = row.getBoundingClientRect();
          const label = row.querySelector('dt')?.getBoundingClientRect();
          return [...row.querySelectorAll('dd, dd *')].some((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.left < box.left - 0.5 ||
              r.right > box.right + 0.5 ||
              (label !== undefined &&
                r.top < label.bottom &&
                r.bottom > label.top &&
                r.left < label.right - 0.5)
            );
          });
        })
        .map((row) => row.textContent),
    );
    expect(over, 'Details rows wider than the card').toEqual([]);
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
    await copyThenSave(page, sheet);
    await expect(page.getByTestId('developers-keys')).toContainText(
      `tm_test_sk_••••${shown.slice(-4)}`,
    );
  });
});
