import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { redesignOn } from './redesign-preview';
import { careerRoles } from '../../apps/web/src/lib/careers/roles.ts';
import { isOpen, mailtoHref } from '../../apps/web/src/lib/careers/careers.ts';

// The website's other pages in the home page's look (owner, 27 Dec 2026), behind the public_redesign
// switch: Pro, For creators, For businesses, Careers and one role, Privacy and Terms. What Pro asks
// and starts is today's (pro-page, public-poster specs); this checks what each state shows here.

test.describe.configure({ timeout: 90_000 });

const role = careerRoles().find((one) => isOpen(one, new Date()));
const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name, exact: true });

type Answer = { status?: number; data?: unknown; error?: string };
async function api(page: Page, path: string, ...answers: Answer[]) {
  const asked: string[] = [];
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      asked.push(route.request().method());
      const answer = answers[Math.min(asked.length, answers.length) - 1]!;
      const status = answer.status ?? 200;
      await route.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': new URL(page.url()).origin,
          'access-control-allow-credentials': 'true',
        },
        body: JSON.stringify(
          status < 400
            ? { data: answer.data, requestId: 'test' }
            : {
                error: { code: answer.error, message: 'No.' },
                requestId: 'test',
              },
        ),
      });
    },
  );
  return asked;
}

/** Everything that waits to scroll into view, shown (Home's reveals), and the page back at its top. */
async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((done) => setTimeout(done, 60));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await expect(
    page.locator('.lp.st:visible :is(.rv, .rl, .rr, .rs):not(.in)'),
  ).toHaveCount(0);
  await page.waitForTimeout(process.env.GIVE_SCREENS ? 1200 : 0);
}

/** Photos for the review only when GIVE_SCREENS names a folder; never a baseline, never in CI. */
async function photo(page: Page, name: string, full = true) {
  const dir = process.env.GIVE_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    if (full) await settle(page);
    await page.waitForFunction(() =>
      [...document.images].every(
        (one) => !one.checkVisibility() || one.complete,
      ),
    );
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      fullPage: full,
      caret: 'hide',
    });
  }
}

/** The frame is Home's, nobody's partner is named, nothing scrolls sideways, targets fit a finger. */
async function sound(page: Page, name: string) {
  await expect(page.locator('.lp.st:visible')).toHaveCount(1);
  await expect(
    page.locator(':is(.site-header, .site-footer):visible'),
  ).toHaveCount(0);
  const words = (await page.locator('body').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words, name).not.toContain(partner);
  await photo(page, name);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            window.scrollTo({ left: 200, top: 0, behavior: 'instant' });
            const { scrollX } = window;
            window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
            const wide = [
              ...document.querySelectorAll(
                'main :is(h1, h2, h3, p, a, button)',
              ),
            ].filter((one) => {
              const box = one.getBoundingClientRect();
              return (
                box.width > 0 &&
                box.right > document.documentElement.clientWidth + 1 &&
                !one.closest('.st-toc') &&
                !one.closest('.rv:not(.in), .rl:not(.in), .rr:not(.in)')
              );
            });
            return [scrollX, wide.map((one) => one.textContent)];
          }),
        `${name} ${width}`,
      )
      .toEqual([0, []]);
    const small = await page
      .locator('.st :is(a.pill, button, .st-toc a, footer a, input):visible')
      .evaluateAll((all) =>
        all
          .filter((one) => one.getBoundingClientRect().height < 43.5)
          .map((one) => one.textContent || one.outerHTML),
      );
    expect(small, `${name} ${width}`).toEqual([]);
  }
  await settle(page);
  await expectAccessible(page);
}

test('the switch off: today’s pages, with the shared header', async ({
  page,
}) => {
  for (const path of [
    '/for-creators',
    '/for-businesses',
    '/careers',
    '/legal/privacy',
    '/legal/terms',
  ]) {
    await page.goto(path);
    await expect(page.locator('.site-header')).toBeVisible();
    await expect(page.locator('.lp')).toHaveCount(0);
  }
});

test.describe('the switch on', () => {
  test.beforeEach(({ context }) => redesignOn(context));

  test('For creators: the example takes a tip at each place, and says it is one', async ({
    page,
  }) => {
    await page.goto('/for-creators');
    await expect(h1(page, 'People already want to tip you.')).toBeVisible();
    const tray = page.getByTestId('example-tray');
    await expect(tray).toContainText('Example');
    await page.getByRole('button', { name: /^Tip ₦/ }).click();
    await expect(page.getByTestId('example-slip')).toContainText('from Tolu');
    for (const [place, scene] of [
      ['On stream', 'scene-stream'],
      ['In a post', 'scene-post'],
    ] as const) {
      await page.getByRole('button', { name: place }).click();
      await expect(page.getByTestId(scene)).toBeVisible();
      await expect(page.getByTestId('example-slip')).toHaveCount(0);
      if (process.env.GIVE_SCREENS)
        await photo(page, `creators-${scene}`, false);
    }
    await page.getByRole('button', { name: 'On a counter' }).click();
    await page.getByRole('button', { name: /^Tip ₦/ }).click();
    await expect(
      page.getByText(
        /TipMe keeps \d+(\.\d+)?% of each tip, payment processing/,
      ),
    ).toBeAttached();
    await sound(page, 'creators');
    await page
      .getByRole('link', { name: 'Claim your username' })
      .first()
      .click();
    await expect(page).toHaveURL(/\/sign-up$/);
  });

  test('For businesses: one way in, and what happens before codes go live', async ({
    page,
  }) => {
    await page.goto('/for-businesses');
    await expect(h1(page, 'Let your customers tip your team.')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Create your business' }),
    ).toHaveAttribute(
      'href',
      /^\/(sign-up\?for=business|dashboard\/business\/apply)$/,
    );
    await expect(
      page.getByText(/TipMe staff check your business/),
    ).toBeVisible();
    await sound(page, 'businesses');
  });

  test('Careers: a row opens the role, and Apply opens an email', async ({
    page,
  }) => {
    await page.goto('/careers');
    await expect(h1(page, 'Work with us at TipMe')).toBeVisible();
    await sound(page, 'careers');
    test.skip(!role, 'No role is open today.');
    await page.getByRole('link', { name: role!.title }).click();
    await expect(page).toHaveURL(new RegExp(`/careers/${role!.slug}$`));
    await expect(h1(page, role!.title)).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Apply by email' }).first(),
    ).toHaveAttribute('href', mailtoHref(role!));
    await expect(
      page.locator('script[type="application/ld+json"]'),
    ).toHaveCount(1);
    await sound(page, 'role');
    // Back: the list is drawn again, not left waiting to scroll into view.
    await page.goBack();
    await expect(h1(page, 'Work with us at TipMe')).toBeVisible();
    await expect(
      page.getByRole('listitem').filter({ hasText: role!.title }),
    ).toHaveClass(/\bin\b/);
  });

  for (const [path, title] of [
    ['/legal/privacy', 'Privacy notice'],
    ['/legal/terms', 'Terms of use'],
  ] as const)
    test(`${title}: every part is listed and reached, at a readable width`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(h1(page, title)).toBeVisible();
      const parts = await page
        .locator('.st-prose h2')
        .evaluateAll((all) => all.map((one) => one.textContent!.trim()));
      expect(parts.length).toBeGreaterThan(3);
      const list = page.getByRole('navigation', { name: 'On this page' });
      await expect(list.getByRole('link')).toHaveText(parts);
      await sound(page, path.split('/').pop()!);
      expect(
        (await page.locator('.st-prose').boundingBox())!.width,
      ).toBeLessThanOrEqual(48 * 16);
      await list.getByRole('link').last().click();
      await expect(
        page.getByRole('heading', { level: 2, name: parts.at(-1)! }),
      ).toBeInViewport();
    });

  const PRICE = { amountMinor: '300000', currency: 'NGN', billingOn: true };

  test('Pro: the live price and rates, and Get Pro asks a visitor to sign in', async ({
    page,
  }) => {
    await page.goto('/careers');
    await api(page, '/v1/pro/price', { data: PRICE });
    await api(page, '/v1/me/pro', { status: 401, error: 'UNAUTHENTICATED' });
    await page.goto('/pro');
    await expect(h1(page, 'Grow your appreciation.')).toBeVisible();
    const offer = page.getByRole('region', { name: 'TipMe Pro price' });
    await expect(offer).toContainText('₦3,000');
    await expect(offer.getByRole('link', { name: 'Get Pro' })).toHaveAttribute(
      'href',
      '/sign-in?next=%2Fpro',
    );
    // The two rates are said once, in the big line.
    await expect(page.locator('.st-say')).toContainText(
      /TipMe keeps \d+(\.\d+)?% of each tip instead of \d+(\.\d+)?%\./,
    );
    await sound(page, 'pro');
    // On a phone the buy key waits at the foot once the price has gone.
    await page.setViewportSize({ width: 390, height: 844 });
    const foot = page.locator('.st-foot');
    await expect(foot).toBeHidden();
    await page
      .getByRole('heading', { name: 'What Pro adds' })
      .scrollIntoViewIfNeeded();
    await expect(foot.getByRole('link')).toHaveText('Get Pro · ₦3,000 a month');
    await photo(page, 'pro-foot', false);
  });

  test('Pro: on Pro, not on sale yet, no price, and a price that won’t load', async ({
    page,
  }) => {
    await page.goto('/careers');
    const offer = page.getByRole('region', { name: 'TipMe Pro price' });
    await api(page, '/v1/me/pro', { status: 401, error: 'UNAUTHENTICATED' });
    await api(
      page,
      '/v1/pro/price',
      { data: { ...PRICE, billingOn: false } },
      { status: 503, error: 'SERVICE_UNAVAILABLE' },
      { data: PRICE },
    );
    await page.goto('/pro');
    await expect(offer).toContainText('Pro is coming soon to buy.');
    await expect(
      offer.getByRole('link', { name: 'Ask for Pro' }),
    ).toBeVisible();
    await photo(page, 'pro-soon', false);

    await page.reload();
    await expect(offer.getByRole('alert')).toContainText(
      'We couldn’t load the price',
    );
    await photo(page, 'pro-error', false);
    await offer.getByRole('button', { name: 'Try again' }).click();
    await expect(offer).toContainText('₦3,000');
  });

  test('dark: every page reads as well', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const path of [
      '/pro',
      '/for-creators',
      '/for-businesses',
      '/careers',
      ...(role ? [`/careers/${role.slug}`] : []),
      '/legal/terms',
    ]) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await photo(page, `dark-${path.split('/').pop()}`);
      await settle(page);
      await expectAccessible(page);
    }
  });

  test('the pages lead to each other, and what waits for the server is seen', async ({
    page,
  }) => {
    await page.goto('/legal/terms');
    const more = page.getByRole('navigation', { name: 'More about TipMe' });
    await more.getByRole('link', { name: 'For businesses' }).click();
    await expect(page).toHaveURL(/\/for-businesses$/);
    // Its card arrives after the page's own moments have started.
    const card = page.locator('.lp.st:visible .st-card').first();
    await expect(card).toBeVisible();
    await expect(card).toHaveCSS('opacity', '1');
    await page
      .locator('.lp.st:visible')
      .getByRole('link', { name: 'For creators', exact: true })
      .click();
    await expect(page).toHaveURL(/\/for-creators$/);
  });

  test('the phone menu leads back to the home page’s parts', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/legal/terms');
    await page.getByRole('button', { name: 'Menu' }).click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await photo(page, 'menu', false);
    await page.setViewportSize({ width: 390, height: 844 });
    if (await menu.isHidden())
      await page.getByRole('button', { name: 'Menu' }).click();
    await menu.getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL(/\/#pricing$/);
    await expect(page.locator('#pricing')).toBeVisible();
    // Home itself, not this frame.
    await expect(page.locator('.lp.st:visible')).toHaveCount(0);
  });
});
