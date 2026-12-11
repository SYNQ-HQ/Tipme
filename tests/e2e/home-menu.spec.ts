import { expect, test, type Page } from '@playwright/test';

const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox();
  return b && [b.x, b.y, b.width, b.height].map(Math.round);
};

test.describe('home phone menu', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('opens from the button, keeps Tab inside, and Escape hands focus back', async ({
    page,
  }) => {
    await page.goto('/');
    const button = page.locator(
      '.lp .nav button.menub[aria-controls="lp-menu"]',
    );
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeHidden();
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(menu).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Close menu' }),
    ).toBeFocused();
    for (const name of [
      'How it works',
      'Pricing',
      'FAQ',
      'Business',
      'Sign in',
      'Claim your handle →',
    ])
      await expect(menu.getByRole('link', { name })).toBeVisible();
    await expect(menu.locator('button.theme')).toBeVisible();
    // The page behind does not scroll while it is open.
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).overflowY,
      ),
    ).toBe('hidden');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab');
      expect(
        await page.evaluate(
          () => !!document.activeElement?.closest('#lp-menu'),
        ),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
  });

  test('a section link closes the menu and lands at that section, with no sideways scroll', async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .locator('.lp .nav button.menub[aria-controls="lp-menu"]')
      .click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await menu.getByRole('link', { name: 'Pricing' }).click();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/#pricing$/);
    await expect
      .poll(async () =>
        page.evaluate(() =>
          Math.round(
            document.getElementById('pricing')!.getBoundingClientRect().top,
          ),
        ),
      )
      .toBeLessThan(200);
    await expect(page.locator('#pricing h2').first()).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('the phone nav is one row from the first paint: same layout without JavaScript', async ({
    browser,
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.locator('.lp .nav button.menub[aria-controls="lp-menu"]'),
    ).toBeVisible();
    const hydrated = {
      nav: await box(page, '.lp .nav'),
      logo: await box(page, '.lp .nav .logo'),
      menu: await box(page, '.lp .nav button.menub[aria-controls="lp-menu"]'),
    };
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      javaScriptEnabled: false,
    });
    const still = await ctx.newPage();
    await still.goto('/');
    expect({
      nav: await box(still, '.lp .nav'),
      logo: await box(still, '.lp .nav .logo'),
      menu: await box(still, '.lp .nav button.menub[aria-controls="lp-menu"]'),
    }).toEqual(hydrated);
    await ctx.close();
    expect(hydrated.nav![3]).toBeLessThan(100);
    // The logo's masks are in the stylesheet, so they cannot arrive after first paint.
    expect(
      await page.evaluate(
        () =>
          getComputedStyle(
            document.querySelector('.lp .nav .logo .wordmark')!,
            '::before',
          ).maskImage,
      ),
    ).toMatch(/^url\("data:image\/png;base64,/);
  });
});

test('desktop keeps the full nav and no menu button', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(
    page.locator('.lp .nav button.menub[aria-controls="lp-menu"]'),
  ).toBeHidden();
  for (const name of ['How it works', 'Pricing', 'FAQ', 'Business', 'Sign in'])
    await expect(
      page.locator('.lp .nav .links').getByRole('link', { name, exact: true }),
    ).toBeVisible();
  await expect(page.locator('.lp .nav .links > .theme')).toBeVisible();
});
