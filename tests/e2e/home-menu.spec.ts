import { expect, test, type Page } from '@playwright/test';

const BUTTON = '.lp .nav button.menub[aria-controls="lp-menu"]';
// The menu control in either form: a link to the panel before (or without) the script, a button after.
const MENU_CONTROL = '.lp .nav .menub:not(.menux)';

async function openMenu(page: Page) {
  await page.locator(BUTTON).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  return menu;
}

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
    const before = await page.evaluate(() => history.length);
    await page
      .locator('.lp .nav button.menub[aria-controls="lp-menu"]')
      .click();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await menu.getByRole('link', { name: 'Pricing' }).click();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/#pricing$/);
    // One entry, as a plain section link adds: the menu's own became the section's.
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    expect(await page.evaluate(() => !!history.state?.lpMenu)).toBe(false);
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

  test('a click on the panel itself does not let Tab or Escape leak out, and the page behind is inert', async ({
    page,
  }) => {
    await page.goto('/');
    const menu = await openMenu(page);
    expect(
      await page.evaluate(
        () => !!document.querySelector('main')?.closest('[inert]'),
      ),
    ).toBe(true);
    // An empty spot on the panel takes focus off its buttons and links.
    await menu.click({ position: { x: 200, y: 700 } });
    for (const key of ['Tab', 'Shift+Tab', 'Tab']) {
      await page.keyboard.press(key);
      expect(
        await page.evaluate(
          () => !!document.activeElement?.closest('#lp-menu'),
        ),
      ).toBe(true);
    }
    await menu.click({ position: { x: 200, y: 700 } });
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator(BUTTON)).toBeFocused();
    expect(
      await page.evaluate(
        () => !!document.querySelector('main')?.closest('[inert]'),
      ),
    ).toBe(false);
  });

  test('the nav stays raised until the menu has slid out', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const menu = await openMenu(page);
    // Note each change of the page's menu classes, with the nav's stacking at that moment.
    await page.evaluate(() => {
      const root = document.documentElement;
      const nav = document.querySelector('.lp .nav')!;
      const log: { t: number; open: boolean; closing: boolean; z: string }[] =
        [];
      (window as unknown as { menuLog: typeof log }).menuLog = log;
      new MutationObserver(() =>
        log.push({
          t: performance.now(),
          open: root.classList.contains('menu-open'),
          closing: root.classList.contains('menu-closing'),
          z: getComputedStyle(nav).zIndex,
        }),
      ).observe(root, { attributes: true, attributeFilter: ['class'] });
    });
    await page.getByRole('button', { name: 'Close menu' }).click();
    await expect(menu).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.classList.contains('menu-closing'),
        ),
      )
      .toBe(false);
    const log = await page.evaluate(
      () =>
        (
          window as unknown as {
            menuLog: {
              t: number;
              open: boolean;
              closing: boolean;
              z: string;
            }[];
          }
        ).menuLog,
    );
    const start = log.find((e) => !e.open && e.closing);
    const end = log.find((e) => !e.open && !e.closing);
    expect(start?.z).toBe('60');
    expect(end?.z).toBe('5');
    // The panel slides out over half a second; the nav drops only after that.
    expect(end!.t - start!.t).toBeGreaterThanOrEqual(450);
  });

  test('growing past the phone layout closes the menu and focuses the logo', async ({
    page,
  }) => {
    await page.goto('/');
    await openMenu(page);
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
    await expect(page.locator('.lp .nav .logo')).toBeFocused();
    expect(
      await page.evaluate(() =>
        document.documentElement.classList.contains('menu-open'),
      ),
    ).toBe(false);
  });

  test('a link opened in a new tab leaves the menu open', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    const menu = await openMenu(page);
    const opened = context.waitForEvent('page').catch(() => null);
    await menu
      .getByRole('link', { name: 'Pricing' })
      .click({ modifiers: ['ControlOrMeta'] });
    await expect(menu).toBeVisible();
    await expect(page.locator(BUTTON)).toHaveAttribute('aria-expanded', 'true');
    expect(new URL(page.url()).hash).toBe('');
    await (await opened)?.close();
  });

  test('the phone’s Back closes the menu, and a closed menu leaves no history behind', async ({
    page,
  }) => {
    await page.goto('/pro');
    await page.goto('/');
    await openMenu(page);
    await page.evaluate(() => history.back());
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
    await expect(page.locator(BUTTON)).toBeFocused();
    expect(new URL(page.url()).pathname).toBe('/');
    // Opened and closed with Escape: the next Back leaves the page as it would have anyway.
    await openMenu(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => !!history.state?.lpMenu))
      .toBe(false);
    await page.goBack();
    await expect(page).toHaveURL(/\/pro$/);
  });

  test('Sign in from the menu goes there, and Back returns to the page with the menu shut', async ({
    page,
  }) => {
    await page.goto('/');
    const menu = await openMenu(page);
    await menu.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator(BUTTON)).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeHidden();
  });

  test('a tap on the menu before the script arrives opens it once the script does, with no extra Back', async ({
    page,
  }) => {
    await page.goto('/pro');
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const before = await page.evaluate(() => history.length);
    await page.locator(MENU_CONTROL).click();
    await expect(page).toHaveURL(/#lp-menu$/);
    release();
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(BUTTON)).toHaveAttribute('aria-expanded', 'true');
    // The tap's entry is the menu's: no second one, and the address loses #lp-menu.
    expect(await page.evaluate(() => history.length)).toBe(before + 1);
    expect(new URL(page.url()).hash).toBe('');
    await page.evaluate(() => history.back());
    await expect(menu).toBeHidden();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(new URL(page.url()).hash).toBe('');
    await page.goBack();
    await expect(page).toHaveURL(/\/pro$/);
  });

  test('without JavaScript the menu link opens the menu and its links work', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      javaScriptEnabled: false,
    });
    const page = await ctx.newPage();
    await page.goto('/');
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeHidden();
    await page.locator(MENU_CONTROL).click();
    await expect(page).toHaveURL(/#lp-menu$/);
    await expect(menu).toBeVisible();
    await menu.getByRole('link', { name: 'Pricing' }).click();
    await expect(page).toHaveURL(/#pricing$/);
    await expect(menu).toBeHidden();
    await expect(page.locator('#pricing')).toBeInViewport();
    await ctx.close();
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
      menu: await box(page, MENU_CONTROL),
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
      menu: await box(still, MENU_CONTROL),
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
