import { createServer, type Server } from 'node:http';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { sql } from './ops-helpers';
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

/** A pretend siteverify: any token passes once. */
function startSiteverify(): Promise<Server> {
  const used = new Set<string>();
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const { response: token } = JSON.parse(body) as { response: string };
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

/** Cloudflare's script, pretend: passes unseen, or (`step`) shows a frame whose button passes. */
async function pretendCloudflare(page: Page, { step = false } = {}) {
  await page.route(`${CLOUDFLARE}/**`, (route) => {
    if (route.request().url().includes('/api.js'))
      return route.fulfill({
        contentType: 'text/javascript',
        body: `window.turnstile = {
          render(host, o) {
            const token = () => 'e2e-token-' + crypto.randomUUID();
            if (!${step}) { setTimeout(() => o.callback(token()), 10); return 'w'; }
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
async function pressSend(page: Page, email = newEmail()) {
  await expect(send(page)).toBeEnabled({ timeout: 15_000 });
  await page.getByLabel('Email address').fill(email);
  await send(page).click();
}

test.describe('the bot check on sign-in codes @alone', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  let siteverify: Server | null = null;
  test.afterAll(async () => {
    siteverify?.close();
    await switchTo(false);
  });

  test('off: nothing from Cloudflare loads, and a code is sent as today', async ({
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

  test('on: unseen, and each code request carries its own token', async ({
    page,
  }) => {
    siteverify = await startSiteverify();
    await switchTo(true);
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

  test('on, with a visible step: by keyboard, nothing moves, and Cancel goes back', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await pretendCloudflare(page, { step: true });
    await page.goto('/sign-in');
    await expect(send(page)).toBeEnabled({ timeout: 15_000 });
    const place = () => page.getByLabel('Email address').boundingBox();
    const before = await place();
    await pressSend(page);
    const card = page.getByRole('dialog', {
      name: 'One quick check before we send your code.',
    });
    await expect(card).toBeFocused();
    expect(await place()).toEqual(before);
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

  test('on, after a visible step: the code field gets focus even if a frame lands before it is drawn', async ({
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

  test('on, with the script blocked: no code and clear words; Cloudflare down for us too: the code goes', async ({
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
