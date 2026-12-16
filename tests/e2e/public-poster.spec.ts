import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { UI_CHECKS, violationLines, withAxe } from './helpers';
import { setPosterSwitch } from './poster-switch';
import { WEB_ORIGIN } from './stack';

// TipMe's own public pages in the poster look (the public pages board, approved 16 Dec 2026): P1
// /pro, E1 not found and "page not available", E2 the error screens, U1 email unsubscribed. Each
// takes the poster only while the dashboard_poster switch is on; with it off every page is today's.
// The price, plan, purchase and unsubscribe answers are given here (every request and word is
// today's: the hooks both views share). How it looks is checked by eye on the PR's photos
// (PUBLIC_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes these pages for every visitor on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const poster = (page: Page) => page.locator('main.pbx');
const title = (page: Page) => poster(page).getByRole('heading', { level: 1 });

/** No sideways scroll. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

async function accessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, axe
 * (UI checks only), and a photo when PUBLIC_POSTER_SCREENS names a folder. Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.PUBLIC_POSTER_SCREENS;
  const themes = dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      await accessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        style: '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: viewport === DESKTOP,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(PHONE);
}

const cors = {
  'access-control-allow-origin': WEB_ORIGIN,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
};
type Answer = { status?: number; data?: unknown; error?: string };
async function answer(route: Route, reply: Answer) {
  const status = reply.status ?? 200;
  await route.fulfill({
    status,
    headers: cors,
    contentType: 'application/json',
    body: JSON.stringify(
      status < 300
        ? { data: reply.data ?? {} }
        : { error: { code: reply.error ?? 'INTERNAL_ERROR' } },
    ),
  });
}

/** Answers one API path with the replies given, in order (the last repeats); counts POSTs. */
async function api(
  page: Page,
  path: string,
  ...replies: Array<Answer | Promise<Answer>>
) {
  const posts: unknown[] = [];
  let at = 0;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors });
      if (route.request().method() === 'POST')
        posts.push(route.request().postData());
      const reply = replies[Math.min(at, replies.length - 1)]!;
      at += 1;
      await answer(route, await reply);
    },
  );
  return posts;
}

/** A reply the test lets go of when it is ready. */
function held(reply: Answer) {
  let release = () => {};
  const promise = new Promise<Answer>((resolve) => {
    release = () => resolve(reply);
  });
  return { promise, release };
}

const PRICE = {
  amountMinor: '300000',
  currency: 'NGN',
  interval: 'month',
  billingOn: true,
};
const FREE = {
  plan: 'free',
  source: null,
  current: null,
  next: null,
  billingOn: true,
  openPurchase: null,
  autoRenew: null,
};
const ON_PRO = {
  ...FREE,
  plan: 'pro',
  source: 'paid',
  current: {
    startsAt: '2026-12-15T00:00:00.000Z',
    endsAt: '2027-01-15T00:00:00.000Z',
  },
};

/** Waits until /pro shows the poster (or today's): the web keeps the switch 15 seconds. */
async function posterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto('/pro');
        return poster(page).count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
  // The error screens ask the web's own route, which keeps the switch apart (15 seconds too).
  await expect
    .poll(
      async () =>
        (
          (await (await page.request.get('/api/poster-switch')).json()) as {
            on: boolean;
          }
        ).on,
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on);
}

test("@alone with the switch off, every page is today's", async ({ page }) => {
  await setPosterSwitch(false);
  await posterShows(page, false);
  const css = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('style, link[rel="stylesheet"]')].some(
        (el) =>
          (el.textContent ?? '').includes('.pbx') ||
          (el instanceof HTMLLinkElement &&
            [...(el.sheet?.cssRules ?? [])].some((rule) =>
              rule.cssText.includes('.pbx'),
            )),
      ),
    );

  // P1: today's /pro.
  await expect(page.locator('main.pro-sell')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'TipMe Pro price' }),
  ).toBeVisible();
  expect(await css()).toBe(false);

  // E1: today's 404s.
  const missing = await page.goto('/no-such-page-here');
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'We can’t find that page.',
  );
  await page.goto('/@ada/no/such/page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'We can’t find @ada.',
  );
  await page.goto('/@nobody-here-e2e');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This page isn’t available right now',
  );
  await expect(poster(page)).toHaveCount(0);

  // E2: today's error screen, its reference, and still today's once the switch is asked.
  const asked = page.waitForResponse('**/api/poster-switch');
  await page.goto('/dev/crash');
  expect(await (await asked).json()).toEqual({ on: false });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'This page didn’t load.',
  );
  await expect(page.getByText(/^Reference: /)).toBeVisible();
  await expect(poster(page)).toHaveCount(0);
  expect(await css()).toBe(false);

  // U1: today's card.
  await page.goto('/email/unsubscribed?t=not-a-real-token');
  await expect(page.locator('.auth-card')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Turn off this email' }),
  ).toHaveClass(/tm-button/);
  await expect(page.locator('main.acx')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone P1 /pro: every state on the purple poster, today’s lists below', async ({
    page,
  }) => {
    await posterShows(page, true);

    // P1.1 signed out, buying on: Get Pro signs in first.
    await page.unroute('**');
    await api(page, '/v1/pro/price', { data: PRICE });
    await api(page, '/v1/me/pro', { status: 401, error: 'UNAUTHENTICATED' });
    await page.goto('/pro');
    await expect(title(page)).toHaveText('Grow your appreciation.');
    await expect(poster(page).getByTestId('pro-price')).toContainText('₦3,000');
    await expect(poster(page).locator('.pbx-say')).toHaveText(
      'On Pro, TipMe keeps 3% of each tip instead of 5%.',
    );
    await expect(
      poster(page).getByRole('link', { name: 'Get Pro' }),
    ).toHaveAttribute('href', '/sign-in?next=%2Fpro');
    await expect(poster(page).locator('.pbx-purple')).toHaveCSS(
      'background-color',
      'rgb(122, 50, 249)',
    );
    await expect(page.locator('header.site-header')).toHaveCSS(
      'background-color',
      'rgb(122, 50, 249)',
    );
    await expect(
      poster(page).getByRole('list', { name: 'What Pro unlocks' }),
    ).toContainText('Keep 97%');
    await expect(
      poster(page).locator('.pbx-faq details').first(),
    ).toHaveAttribute('open', '');
    await expect(poster(page)).toContainText(
      'Each withdrawal costs ₦50, charged by our payment partner.',
    );
    await expect(page.locator('.site-footer')).toBeVisible();
    await atBothWidths(page, 'p1-out');

    // P1.10: scrolled on a phone, the buy key waits at the foot.
    await page.setViewportSize(PHONE);
    await page.locator('#pbx-adds').scrollIntoViewIfNeeded();
    await expect(poster(page).locator('.pbx-foot')).toBeVisible();
    await expect(
      poster(page).locator('.pbx-foot').getByRole('link'),
    ).toHaveText('Get Pro · ₦3,000 a month');
    if (process.env.PUBLIC_POSTER_SCREENS)
      await page.screenshot({
        path: `${process.env.PUBLIC_POSTER_SCREENS}/p1-foot-light-390.png`,
        animations: 'disabled',
      });

    // P1.3–P1.5 signed in on Free: Get Pro starts the payment; busy; the price changed.
    await page.unroute('**');
    await api(page, '/v1/pro/price', { data: PRICE });
    await api(page, '/v1/me/pro', { data: FREE });
    const start = held({ status: 409, error: 'PRO_PRICE_CHANGED' });
    const posts = await api(page, '/v1/me/pro/purchases', start.promise);
    await page.goto('/pro');
    const getPro = poster(page)
      .locator('.pbx-hd')
      .getByRole('button', { name: 'Get Pro' });
    await expect(getPro).toBeVisible();
    await atBothWidths(page, 'p1-free');
    await getPro.click();
    await expect(getPro).toHaveAttribute('aria-busy', 'true');
    await expect(getPro).toBeDisabled();
    await atBothWidths(page, 'p1-busy');
    start.release();
    await expect(poster(page).getByRole('alert')).toHaveText(
      'The price of Pro has changed. Check the new price and try again.',
    );
    expect(posts).toHaveLength(1);
    await atBothWidths(page, 'p1-problem');

    // P1.9 already on Pro: paid until, Manage, stamps say Unlocked.
    await page.unroute('**');
    await api(page, '/v1/pro/price', { data: PRICE });
    await api(page, '/v1/me/pro', { data: ON_PRO });
    await page.goto('/pro');
    await expect(poster(page).locator('.pbx-say')).toHaveText(
      'You’re on Pro · paid until 15 Jan',
    );
    await expect(
      poster(page).getByRole('link', { name: 'Manage' }),
    ).toHaveAttribute('href', '/dashboard/settings#plan');
    await expect(poster(page).locator('.pbx-stamp').first()).toContainText(
      'Unlocked',
    );
    await atBothWidths(page, 'p1-onpro');

    // P1.6 buying off, P1.7 no price yet: Ask for Pro.
    await page.unroute('**');
    await api(page, '/v1/pro/price', {
      data: { ...PRICE, billingOn: false },
    });
    await api(page, '/v1/me/pro', { status: 401, error: 'UNAUTHENTICATED' });
    await page.goto('/pro');
    await expect(poster(page).getByRole('status')).toContainText(
      'Pro is coming soon to buy.',
    );
    await expect(
      poster(page).getByRole('link', { name: 'Ask for Pro' }),
    ).toHaveAttribute(
      'href',
      'mailto:support@usetipme.xyz?subject=TipMe%20Pro',
    );
    await atBothWidths(page, 'p1-off');
    await page.locator('#pbx-adds').scrollIntoViewIfNeeded();
    await expect(poster(page).locator('.pbx-foot')).toHaveText(
      'Coming soon to buy',
    );
    await page.unroute('**');
    await api(page, '/v1/pro/price', {
      status: 404,
      error: 'PRO_PRICE_NOT_SET',
    });
    await page.goto('/pro');
    await expect(poster(page).locator('.pbx-giant--soon')).toHaveText(
      'Price coming soon',
    );
    await expect(
      poster(page).getByRole('link', { name: 'Ask for Pro' }),
    ).toBeVisible();
    await atBothWidths(page, 'p1-none');

    // P1.2 loading, then P1.8 the price didn't load: Try again reads it again.
    await page.unroute('**');
    const slow = held({ status: 500 });
    await api(page, '/v1/pro/price', slow.promise, { data: PRICE });
    await page.goto('/pro');
    await expect(
      poster(page).getByRole('status', { name: 'Loading the price' }),
    ).toBeVisible();
    await atBothWidths(page, 'p1-loading');
    slow.release();
    await expect(poster(page).getByRole('alert')).toHaveText(
      'We couldn’t load the price.',
    );
    await atBothWidths(page, 'p1-error');
    await poster(page).getByRole('button', { name: 'Try again' }).click();
    await expect(poster(page).getByTestId('pro-price')).toContainText('₦3,000');
  });

  test('@alone E1 not found: the site 404, a missing @username, and a page not available', async ({
    page,
  }) => {
    const missing = await page.goto('/no-such-page-here');
    expect(missing?.status()).toBe(404);
    await expect(poster(page)).toHaveAttribute(
      'data-public-poster',
      'not-found',
    );
    await expect(title(page)).toHaveText('We can’t find that page.');
    await expect(poster(page).locator('.pbx-word')).toHaveText('Lost.');
    await expect(
      poster(page).getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await expect(page.locator('header.site-header')).toBeVisible();
    await expect(page.locator('.site-footer')).toBeHidden();
    await atBothWidths(page, 'e1-page');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(poster(page)).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(poster(page)).toHaveCSS(
      'background-color',
      'rgb(244, 242, 238)',
    );

    await page.goto('/@ada/no/such/page');
    await expect(title(page)).toHaveText('We can’t find @ada.');
    await atBothWidths(page, 'e1-handle');

    await page.goto('/@nobody-here-e2e');
    await expect(poster(page)).toHaveAttribute(
      'data-public-poster',
      'unavailable',
    );
    await expect(title(page)).toHaveText('This page isn’t available right now');
    await expect(poster(page)).not.toContainText('nobody-here-e2e');
    // A tip page address: the logo alone.
    await expect(page.locator('.site-nav')).toBeHidden();
    await expect(page.locator('.nav-shell > .menu-toggle')).toBeHidden();
    await expect(
      page.locator('header.site-header').getByRole('link', {
        name: 'TipMe home',
      }),
    ).toBeVisible();
    await atBothWidths(page, 'e1-unavail');
  });

  test('@alone E2 something broke: with a reference, in the browser, a person’s page, the whole frame', async ({
    page,
  }) => {
    await page.goto('/dev/crash');
    await expect(poster(page)).toHaveAttribute('data-public-poster', 'error');
    await expect(title(page)).toHaveText('This page didn’t load.');
    await expect(poster(page).locator('.pbx-ref')).toHaveText(
      /^Reference: \S+/,
    );
    await expect(poster(page)).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    await expect(page.locator('header.site-header')).toBeVisible();
    await atBothWidths(page, 'e2-ref');

    await page.goto('/dev/crash/browser');
    await expect(poster(page)).toHaveAttribute('data-public-poster', 'error');
    await expect(poster(page).locator('.pbx-ref')).toHaveCount(0);
    await expect(
      poster(page).getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await atBothWidths(page, 'e2-noref');

    await page.goto('/dev/error-screens?kind=person');
    await expect(title(page)).toHaveText('Let’s try that again');
    await expect(page.locator('.site-nav')).toBeHidden();
    await expect(
      poster(page).getByRole('link', { name: 'Back to TipMe' }),
    ).toBeVisible();
    await atBothWidths(page, 'e2-person');

    await page.goto('/dev/error-screens?kind=global');
    await expect(title(page)).toHaveText('Something went wrong on our side');
    await expect(poster(page).locator('.pbx-stk')).toHaveCount(0);
    await atBothWidths(page, 'e2-global');
  });

  test('@alone U1 email unsubscribed: asks first, busy, failed, done, and a link that doesn’t work', async ({
    page,
  }) => {
    const turn = held({ status: 500 });
    const posts = await api(page, '/v1/mail/unsubscribe', turn.promise, {
      data: { type: 'tip_received' },
    });
    await page.goto('/email/unsubscribed?t=e2e-token');
    await expect(page.locator('main.acx')).toHaveAttribute(
      'data-account-poster',
      'unsubscribe',
    );
    const poster1 = page.locator('main.acx .acx-p');
    await expect(poster1.getByRole('heading', { level: 1 })).toHaveText(
      'Turn off this email?',
    );
    // Opening the link changed nothing.
    expect(posts).toHaveLength(0);
    await atBothWidths(page, 'u1-ask');

    const key = page.locator('main.acx .acx-c button.acx-go');
    await key.click();
    await expect(key).toHaveText('Turning off…');
    await expect(key).toHaveAttribute('aria-busy', 'true');
    await atBothWidths(page, 'u1-busy');
    turn.release();
    await expect(key).toHaveText('That didn’t go through · Try again');
    await expect(page.locator('main.acx').getByRole('alert')).toHaveText(
      'Please try again.',
    );
    await atBothWidths(page, 'u1-failed');

    await key.click();
    await expect(poster1.getByRole('heading', { level: 1 })).toHaveText(
      'Done.',
    );
    await expect(page.locator('main.acx').getByRole('status')).toContainText(
      'You won’t get emails about each tip any more.',
    );
    expect(posts).toHaveLength(2);
    await atBothWidths(page, 'u1-done');

    await page.unroute('**');
    await api(page, '/v1/mail/unsubscribe', {
      data: { type: 'something_else' },
    });
    await page.goto('/email/unsubscribed?t=e2e-token');
    await page.locator('main.acx .acx-c button.acx-go').click();
    await expect(page.locator('main.acx').getByRole('status')).toContainText(
      'You won’t get guides and suggestions any more.',
    );
    await atBothWidths(page, 'u1-done2');

    await page.goto('/email/unsubscribed');
    await expect(page.locator('main.acx').getByRole('alert')).toContainText(
      'This link doesn’t work',
    );
    await atBothWidths(page, 'u1-invalid');
  });
});
