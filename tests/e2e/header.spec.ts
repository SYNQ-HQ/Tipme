import { expect, test } from '@playwright/test';

// The marketing header is sticky, and its "Claim your username" button is shown on every page that
// has the shared header. The home page has its own nav and hides the shared header (the landing
// rebuild, 11 Dec 2026), so it no longer gates the button. On phones the button lives in the open
// menu only. Business sign-up is on in the e2e stack, so the button reads "Get tipped".

const claim = (page: import('@playwright/test').Page) =>
  page.locator('.site-header .nav-claim');

test('on Home the shared header is hidden, the landing nav is shown, and nothing gates the button', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(
    page.getByRole('navigation', { name: 'Main', exact: true }),
  ).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute(
    'data-hero-claim',
    /.*/,
  );
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the header button is shown', async ({ page }) => {
    await page.goto('/for-creators');
    await expect(claim(page)).toBeVisible();
  });
});

for (const path of ['/pro', '/for-creators']) {
  test(`the header stays at the top of the screen after scrolling ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    await page.evaluate(() =>
      window.scrollTo({ top: 900, behavior: 'instant' }),
    );
    const header = page.locator('.site-header');
    await expect(header).toBeInViewport();
    expect((await header.boundingBox())?.y).toBe(0);
    const covers = await page.evaluate(() => {
      const box = document
        .querySelector('.site-header')!
        .getBoundingClientRect();
      const hit = document.elementFromPoint(40, box.bottom - 4);
      return Boolean(hit?.closest('.site-header'));
    });
    expect(covers).toBe(true);
  });
}

test('on another page the header button is shown at load', async ({ page }) => {
  await page.goto('/for-creators');
  await expect(claim(page)).toBeVisible();
});

test.describe('with motion allowed', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('the button is shown and fully opaque after load', async ({ page }) => {
    await page.goto('/for-creators');
    await expect(claim(page)).toBeVisible();
    await expect
      .poll(() => claim(page).evaluate((n) => getComputedStyle(n).opacity))
      .toBe('1');
  });
});

test('with reduced motion the button has no transition', async ({ page }) => {
  await page.goto('/for-creators');
  // None: the global reduced-motion rule sets every transition to 0s.
  const seconds = await claim(page).evaluate((n) =>
    Number.parseFloat(getComputedStyle(n).transitionDuration),
  );
  expect(seconds).toBeLessThan(0.001);
});

test('the Who it’s for popover opens over the page while the header is stuck', async ({
  page,
}) => {
  await page.goto('/pro');
  await page.evaluate(() =>
    window.scrollTo({ top: 1400, behavior: 'instant' }),
  );
  await page.getByRole('button', { name: /Who it.s for/ }).click();
  const menu = page.locator('.who__menu');
  await expect(menu).toBeVisible();
  const onTop = await menu.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    return Boolean(hit && node.contains(hit));
  });
  expect(onTop).toBe(true);
});

test('the header is sticky on the marketing pages only', async ({ page }) => {
  const position = () =>
    page.locator('.site-header').evaluate((n) => getComputedStyle(n).position);
  for (const path of [
    '/pro',
    '/for-creators',
    '/for-businesses',
    '/legal/terms',
    '/legal/privacy',
  ]) {
    await page.goto(path);
    expect(await position(), path).toBe('sticky');
  }
  for (const path of ['/@ada', '/sign-in', '/sign-up', '/recover']) {
    await page.goto(path);
    expect(await position(), path).not.toBe('sticky');
  }
});

test('the public tip page header is not sticky at a phone width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/@ada');
  expect(
    await page
      .locator('.site-header')
      .evaluate((n) => getComputedStyle(n).position),
  ).not.toBe('sticky');
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
  expect(
    (await page.locator('.site-header').boundingBox())?.y ?? 0,
  ).toBeLessThan(0);
});

test('@mobile on a phone the closed header has no claim button; the open menu has it', async ({
  page,
}) => {
  await page.goto('/for-creators');
  const header = page.locator('.site-header');
  await expect(header.getByRole('link', { name: 'Get tipped' })).toBeHidden();
  await page.evaluate(() =>
    window.scrollTo({ top: 1400, behavior: 'instant' }),
  );
  await expect(header.getByRole('link', { name: 'Get tipped' })).toBeHidden();
  expect((await header.boundingBox())?.y).toBe(0);
  await page.getByRole('button', { name: 'Open menu' }).click();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Get tipped' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Get tipped' })).toHaveAttribute(
    'href',
    '/sign-up',
  );
});
