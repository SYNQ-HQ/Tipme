import { createServer, type Server } from 'node:http';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { enrolOwner, sql } from './ops-helpers';
import { posterOn } from './poster-preview';
import { API_ORIGIN, E2E_SITEVERIFY_PORT, WEB_ORIGIN } from './stack';

// The bot check on sign-in codes (Cloudflare Turnstile; owner, 22 Dec 2026). The switch is global, so
// these run @alone, in order. Cloudflare is pretend at both ends: its script and frame are answered by
// page.route (the browser still applies the page's policy first), and siteverify by a small server.

const CLOUDFLARE = 'https://challenges.cloudflare.com';

async function switchTo(on: boolean) {
  await sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('sign_in_bot_check', $1, 'staff', now(), 'e2e: the bot check')
     ON CONFLICT (key) DO UPDATE SET enabled = $1`,
    [on],
  );
  // The API keeps a switch for 15 seconds, and the web keeps the API's answer for 15 more: once for
  // the page policy and once for the page itself, so either can change first. Wait for both.
  await expect
    .poll(
      async () => {
        const response = await fetch(`${WEB_ORIGIN}/sign-in`);
        return {
          policy: (
            response.headers.get('content-security-policy') ?? ''
          ).includes(CLOUDFLARE),
          page: (await response.text()).includes('data-signin-check'),
        };
      },
      { timeout: 60_000, intervals: [1000] },
    )
    .toEqual({ policy: on, page: on });
}

const policy = async (path: string) =>
  (await fetch(`${WEB_ORIGIN}${path}`)).headers.get(
    'content-security-policy',
  ) ?? '';

/** A pretend siteverify: our secret only (a bad one is a 400, as the real one answers), any token once. */
function startSiteverify(): Promise<Server> {
  const used = new Set<string>();
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { response: token, secret } = JSON.parse(body) as {
        response: string;
        secret: string;
      };
      if (secret !== 'e2e-secret-key') {
        response.writeHead(400, { 'content-type': 'application/json' });
        return response.end(
          JSON.stringify({
            success: false,
            'error-codes': ['invalid-input-secret'],
          }),
        );
      }
      const good = token.startsWith('e2e-token-') && !used.has(token);
      used.add(token);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify(
          good
            ? {
                success: true,
                hostname: '127.0.0.1',
                action: 'sign-in-code',
                'error-codes': [],
              }
            : { success: false, 'error-codes': ['invalid-input-response'] },
        ),
      );
    });
  });
  return new Promise((resolve) =>
    server.listen(E2E_SITEVERIFY_PORT, '127.0.0.1', () => resolve(server)),
  );
}

/**
 * Cloudflare's script, pretend: passes unseen (after `window.e2eCheckMs`, when a test sets it), fails
 * with a code (`error`), or shows a frame whose button passes (`step`). `scriptMs`: a slow network.
 */
async function pretendCloudflare(
  page: Page,
  { step = false, error = '', scriptMs = 0 } = {},
) {
  await page.route(`${CLOUDFLARE}/**`, async (route) => {
    if (route.request().url().includes('/api.js') && scriptMs)
      await new Promise((resolve) => setTimeout(resolve, scriptMs));
    if (route.request().url().includes('/api.js'))
      return route.fulfill({
        contentType: 'text/javascript',
        body: `window.turnstile = {
          render(host, o) {
            const token = () => 'e2e-token-' + crypto.randomUUID();
            if ('${error}') { setTimeout(() => o['error-callback']('${error}'), 10); return 'w'; }
            if (!${step}) { setTimeout(() => o.callback(token()), window.e2eCheckMs ?? 10); return 'w'; }
            const frame = document.createElement('iframe');
            frame.src = '${CLOUDFLARE}/step';
            frame.title = 'Widget containing a Cloudflare security challenge';
            frame.width = 300; frame.height = 65;
            host.append(frame);
            addEventListener('message', (event) => {
              if (event.origin === '${CLOUDFLARE}' && event.data === 'ticked') o.callback(token());
            }, { once: true });
            o['before-interactive-callback']();
            return 'w';
          },
          remove() { document.querySelector('iframe[src^="${CLOUDFLARE}"]')?.remove(); },
        };`,
      });
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><title>Check</title><body>
        <label><input type="checkbox" onchange="parent.postMessage('ticked', '*')"> Verify you are human</label>`,
    });
  });
}

/** Records what the page asks Cloudflare for, and each code request's body. */
function listen(page: Page) {
  const cloudflare: string[] = [];
  const codes: { email: string; checkToken?: string }[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(CLOUDFLARE)) cloudflare.push(request.url());
    if (
      request.url() === `${API_ORIGIN}/v1/auth/code` &&
      request.method() === 'POST'
    )
      codes.push(request.postDataJSON());
  });
  return { cloudflare, codes };
}

const newEmail = () => `check-${crypto.randomUUID().slice(0, 8)}@example.com`;
const send = (page: Page) => page.getByRole('button', { name: 'Send code' });
const checkTakes = (page: Page, ms: number) =>
  page.evaluate((value) => Object.assign(window, { e2eCheckMs: value }), ms);
const theCard = (page: Page) =>
  page.getByRole('dialog', {
    name: 'One quick check before we send your code.',
  });
/** How far an element's middle is from the screen's, the larger of the two ways. */
async function offCentre(page: Page) {
  const box = (await theCard(page).boundingBox())!;
  const { width, height } = page.viewportSize()!;
  return Math.max(
    Math.abs(box.x + box.width / 2 - width / 2),
    Math.abs(box.y + box.height / 2 - height / 2),
  );
}
/** With SIGN_IN_CHECK_SHOTS set: the screen, for review. */
async function shoot(page: Page, name: string) {
  const shots = process.env.SIGN_IN_CHECK_SHOTS;
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}
async function pressSend(page: Page, email = newEmail()) {
  await expect(send(page)).toBeEnabled({ timeout: 15_000 });
  await page.getByLabel('Email address').fill(email);
  await send(page).click();
}

test.describe('the bot check on sign-in codes', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  test('@alone off: nothing from Cloudflare loads, and a code is sent as today', async ({
    page,
  }) => {
    await switchTo(false);
    const { cloudflare, codes } = listen(page);
    await page.goto('/sign-in');
    await pressSend(page);
    await expect(page.getByLabel('6-digit code')).toBeVisible();
    expect(cloudflare).toEqual([]);
    expect(codes.map((body) => Object.keys(body))).toEqual([['email']]);
    await expect(page.locator('[data-signin-check]')).toHaveCount(0);
  });

  test.describe('on', () => {
    let siteverify: Server | null = null;
    test.beforeAll(async () => {
      // Up first: the site key is served only once Cloudflare has answered for both keys.
      siteverify = await startSiteverify();
      await switchTo(true);
    });
    test.afterAll(async () => {
      siteverify?.close();
      await switchTo(false);
    });

    test('@alone unseen, and each code request carries its own token', async ({
      page,
    }) => {
      // Only the pages that ask for a code may reach Cloudflare.
      for (const path of ['/sign-up', '/sign-up/claim', '/account/reset'])
        expect(await policy(path), path).toContain(CLOUDFLARE);
      for (const path of ['/', '/recover', '/for-creators'])
        expect(await policy(path), path).not.toContain(CLOUDFLARE);

      await pretendCloudflare(page);
      const { cloudflare, codes } = listen(page);
      // From the home page's link: the first page's policy would block the script.
      await page.goto('/');
      expect(cloudflare).toEqual([]);
      await page.getByRole('link', { name: 'Sign in' }).first().click();
      await page.waitForURL('**/sign-in');
      await expect
        .poll(() => cloudflare.filter((url) => url.includes('/api.js')).length)
        .toBeGreaterThan(0);
      await pressSend(page);
      await expect(page.getByLabel('6-digit code')).toBeVisible();
      await page.getByRole('button', { name: 'Send a new code' }).click();
      await expect.poll(() => codes.length).toBe(2);
      expect(codes[0]?.checkToken).toMatch(/^e2e-token-/);
      expect(codes[1]?.checkToken).toMatch(/^e2e-token-/);
      expect(codes[1]?.checkToken).not.toBe(codes[0]?.checkToken);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test('@alone with a visible step: by keyboard, nothing moves, and Cancel goes back', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await pretendCloudflare(page, { step: true });
      await page.goto('/sign-in');
      await expect(send(page)).toBeEnabled({ timeout: 15_000 });
      const place = () => page.getByLabel('Email address').boundingBox();
      const before = await place();
      await pressSend(page);
      const card = theCard(page);
      await expect(card).toBeFocused();
      expect(await place()).toEqual(before);
      // A real modal: nothing behind it can be reached, by keyboard or by script.
      await expect(card).toHaveAttribute('aria-modal', 'true');
      expect(await offCentre(page)).toBeLessThanOrEqual(1);
      const outside = () =>
        page.evaluate(() => {
          const at = document.activeElement;
          return at !== document.body && !at?.closest('[data-signin-check]');
        });
      await page.getByLabel('Email address').evaluate((field) => field.focus());
      expect(await outside()).toBe(false);
      for (let press = 0; press < 8; press += 1) {
        await page.keyboard.press('Tab');
        expect(await outside(), `after Tab ${press + 1}`).toBe(false);
      }
      await card.focus();
      const box = (await card.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      const axe = await new AxeBuilder({ page })
        .include('[data-signin-check]')
        // The pretend frame's own page is not ours to check.
        .exclude('[data-signin-check] iframe')
        .analyze();
      expect(axe.violations).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(card).toHaveCount(0);
      await expect(page.getByLabel('Email address')).toBeFocused();
      await expect(page.getByLabel('6-digit code')).toHaveCount(0);

      await send(page).click();
      await expect(card).toBeFocused();
      await expect(
        page.frameLocator('[data-signin-check] iframe').getByRole('checkbox'),
      ).toBeVisible();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Space');
      await expect(page.getByLabel('6-digit code')).toBeFocused();
      await expect(card).toHaveCount(0);
    });

    test('@alone after a visible step: the code field gets focus even if a frame lands before it is drawn', async ({
      page,
    }) => {
      // The step's frame held focus and is gone, so a missed focus leaves the person on the page body.
      // It was missed now and then; every frame landing at once makes it happen each time.
      await page.addInitScript(() => {
        window.requestAnimationFrame = (callback) => {
          callback(performance.now());
          return 0;
        };
      });
      await pretendCloudflare(page, { step: true });
      await page.goto('/sign-in');
      await pressSend(page);
      await page
        .frameLocator('[data-signin-check] iframe')
        .getByRole('checkbox')
        .click();
      await expect(page.getByLabel('6-digit code')).toBeFocused();
    });

    test('@alone on the poster claim and reset pages: the card is in the middle of the screen', async ({
      page,
      context,
    }) => {
      await posterOn(context);
      await pretendCloudflare(page, { step: true });
      await page.route('**/v1/handles/claim-link/preview', (route) =>
        route.fulfill({
          headers: {
            'access-control-allow-origin': WEB_ORIGIN,
            'access-control-allow-credentials': 'true',
            'access-control-allow-headers': '*',
          },
          json: {
            data: {
              state: 'open',
              name: 'ada',
              expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            },
          },
        }),
      );
      for (const [name, path] of [
        ['claim', `/sign-up/claim#claim=${'ABCDEFGHIJKLMNOPQRSTUVWX'}`],
        ['reset', `/account/reset#r=${'e2echeck'.padEnd(43, 'A')}`],
      ] as const)
        for (const [device, width, height] of [
          ['phone', 390, 844],
          ['desktop', 1280, 900],
        ] as const) {
          await page.setViewportSize({ width, height });
          await page.goto('about:blank');
          await page.goto(path);
          await pressSend(page);
          await expect(page.locator('main.acx')).toBeVisible();
          await expect(theCard(page)).toBeFocused();
          await shoot(page, `card-${name}-${device}`);
          expect(
            await offCentre(page),
            `${name} ${device}`,
          ).toBeLessThanOrEqual(1);
        }
    });

    test('@alone the address at the press is the one used, shown and checked, whatever is typed meanwhile', async ({
      page,
    }) => {
      await pretendCloudflare(page);
      const { codes } = listen(page);
      const checked: { email: string }[] = [];
      page.on('request', (request) => {
        if (request.url().endsWith('/v1/auth/verify') && request.postData())
          checked.push(request.postDataJSON());
      });
      await page.goto('/sign-in');
      await checkTakes(page, 1500);
      const pressed = `ada-${newEmail()}`;
      await pressSend(page, pressed);
      await page.getByLabel('Email address').fill(`zoe-${newEmail()}`);
      await expect(page.getByLabel('6-digit code')).toBeVisible();
      await expect(page.locator('main')).toContainText('a•••@example.com');
      await page.getByRole('button', { name: 'Send a new code' }).click();
      await expect.poll(() => codes.length).toBe(2);
      expect(codes.map((body) => body.email)).toEqual([pressed, pressed]);
      await page.getByLabel('6-digit code').fill('000000');
      await page.keyboard.press('Enter');
      await expect
        .poll(() => checked.map((body) => body.email))
        .toEqual([pressed]);
    });

    test('@alone "Use a different email" during a new code is not undone by it', async ({
      page,
    }) => {
      await pretendCloudflare(page);
      const { codes } = listen(page);
      await page.goto('/sign-in');
      await pressSend(page);
      const code = page.getByLabel('6-digit code');
      const again = page.getByRole('button', { name: 'Send a new code' });
      const different = page.getByRole('button', {
        name: 'Use a different email',
      });
      await expect(code).toBeVisible();

      // While the check runs: no second code is even asked for.
      await checkTakes(page, 1500);
      await again.click();
      await different.click();
      await expect(send(page)).toBeEnabled();
      await page.waitForTimeout(2500);
      await expect(code).toHaveCount(0);
      expect(codes).toHaveLength(1);

      // While the request itself is out.
      await checkTakes(page, 10);
      await send(page).click();
      await expect(code).toBeVisible();
      await page.route(`${API_ORIGIN}/v1/auth/code`, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
      });
      await again.click();
      await expect.poll(() => codes.length).toBe(3);
      await different.click();
      await page.waitForTimeout(2500);
      await expect(code).toHaveCount(0);
      await expect(send(page)).toBeEnabled();
    });

    test('@alone on a slow network: it says so, downloads the script once, and the code goes', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await pretendCloudflare(page, { scriptMs: 20_000 });
      const { cloudflare, codes } = listen(page);
      await page.goto('/sign-in', { waitUntil: 'domcontentloaded' });
      await pressSend(page);
      await expect(
        page.getByText('On a slow connection it can take up to 45 seconds.'),
      ).toBeVisible({ timeout: 10_000 });
      await shoot(page, 'waiting');
      await expect(page.getByLabel('6-digit code')).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByText('Still running')).toHaveCount(0);
      expect(cloudflare.filter((url) => url.includes('/api.js'))).toHaveLength(
        1,
      );
      expect(codes).toHaveLength(1);
    });

    test('@alone Cloudflare says no: the words match the cause', async ({
      page,
    }) => {
      for (const [error, words] of [
        ['200100', 'Check that your device’s date and time are right'],
        ['600010', 'try another browser or network'],
      ]) {
        await page.unrouteAll();
        await pretendCloudflare(page, { error });
        await page.goto('/sign-in');
        await pressSend(page);
        const alert = page.locator('main').getByRole('alert');
        await expect(alert).toContainText(words!);
        await expect(alert).not.toContainText('challenges.cloudflare.com');
        await expect(page.getByLabel('Email address')).toBeFocused();
      }
    });

    test('@alone the switch in Ops says whether it protects anything', async ({
      page,
      context,
    }, testInfo) => {
      await pretendCloudflare(page);
      await enrolOwner(page, testInfo);
      let state = '';
      await page.route('**/v1/ops/switches', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        if (state) body.data.signInCheck.state = state;
        await route.fulfill({ response, json: body });
      });
      for (const design of ['today', 'poster']) {
        if (design === 'poster') await posterOn(context);
        state = '';
        await page.goto('/ops/switches');
        const row = page.getByTestId('switch-sign_in_bot_check');
        const said = row.getByTestId('bot-check-state');
        await expect(said).toContainText('Cloudflare accepts our secret key.');
        for (const [next, words] of [
          ['not_set_up', 'a key is missing on the API'],
          ['keys_refused', 'Cloudflare refuses our keys'],
          ['unreachable', 'Cloudflare can’t be reached'],
        ] as const) {
          state = next;
          await page.reload();
          await expect(said).toContainText(
            `On, but protecting nothing: ${words}`,
          );
        }
        await row.scrollIntoViewIfNeeded();
        await shoot(page, `ops-${design}`);
      }
      await page
        .getByTestId('switch-sign_in_bot_check')
        .getByRole('button')
        .click();
      await expect(
        page.getByTestId('switch-sheet').getByTestId('bot-check-state'),
      ).toBeVisible();
    });

    test('@alone with the script blocked: no code and clear words; Cloudflare down for us too: the code goes', async ({
      page,
    }) => {
      await page.route(`${CLOUDFLARE}/**`, (route) => route.abort());
      await page.goto('/sign-in');
      await pressSend(page);
      await expect(page.locator('main').getByRole('alert')).toContainText(
        'We couldn’t run a quick security check, so we didn’t send a code.',
      );
      await expect(page.getByLabel('Email address')).toBeFocused();
      siteverify?.closeAllConnections();
      await new Promise((resolve) => siteverify?.close(resolve));
      siteverify = null;
      await send(page).click();
      await expect(page.getByLabel('6-digit code')).toBeVisible();
    });
  });
});
