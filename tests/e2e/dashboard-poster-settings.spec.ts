import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Settings behind the dashboard_poster switch (SCREENS.md §8): /dashboard/settings picks
// it on the server while the switch is on, and today's Settings otherwise. Behaviour only: how it
// looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's settings specs expect today's Settings). The file runs in order in one
// worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

/** A balance read as the dashboard summary answers it, with `availableMinor` in the balance. */
const summary = (availableMinor: string) => ({
  data: {
    currency: 'NGN',
    availableMinor,
    confirmingMinor: '0',
    keptMinor: '0',
    onItsWayMinor: '0',
    refundHeldMinor: '0',
    today: '0',
    yesterday: '0',
    thisWeek: '0',
    lastWeek: '0',
    last7Days: [],
    withdrawalsAvailable: true,
    tipFeeWaiver: null,
  },
});

/** Signs up (live events answered empty first, as the poster specs do) and opens the poster. */
async function openPoster(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  path = '/dashboard/settings',
) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  const who = await signUpRecipient(page, testInfo);
  await page.goto(path);
  await expect(page.locator('.dpst')).toBeVisible();
  return who;
}

test("@alone with the switch off, Settings is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  // Live events answered empty before sign-up, as on every poster spec (common rule 7).
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Settings' }),
  ).toBeVisible();
  await expect(page.locator('.dpst')).toHaveCount(0);
  await expect(page.locator('.settings-nav')).toBeVisible();
  // Today's page shows every section at once, with the delete form inline.
  await expect(page.getByLabel('Type DELETE to confirm')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Settings again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the base scene, the headline and My page first', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo);
    const main = page.locator('main.dps');
    await expect(main).not.toHaveAttribute('data-scene');
    // The frame's own cream, not Home's purple on the page root, and dark words on it.
    await expect(page.locator('.dpst')).toHaveCSS(
      'background-color',
      'rgb(244, 242, 238)',
    );
    const heading = page.getByRole('heading', { level: 1, name: 'Settings' });
    await expect(heading).toBeVisible();
    expect(await heading.evaluate((el) => getComputedStyle(el).color)).toBe(
      'rgb(11, 11, 11)',
    );
    const sections = page.getByRole('navigation', {
      name: 'Settings sections',
    });
    await expect(sections.getByRole('link')).toHaveText([
      'My page',
      'Make it yours',
      'Getting paid',
      'Notifications',
      // A new account has no recovery email yet: the section carries the attention dot's words.
      /^Sign-in and security/,
      'Plan',
      'Your data and page',
    ]);
    await expect(
      sections
        .getByRole('link', { name: /^Sign-in and security/ })
        .locator('.dpst-dot'),
    ).toHaveCount(1);
    await expect(
      sections.getByRole('link', { name: 'My page' }),
    ).toHaveAttribute('aria-current', 'location');
    // Each part is a card on the cream: white, its own words dark.
    const photo = page.locator('.dpst #photo');
    await expect(photo).toBeVisible();
    await expect(photo).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(photo).toHaveCSS('border-top-left-radius', '32px');
    // One section at a time: Plan's card is not drawn.
    await expect(page.locator('.dpst #pro')).toHaveCount(0);
    await expect(
      page
        .getByRole('navigation', { name: 'Dashboard' })
        .getByRole('link', { name: /^Settings/ }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('@alone nav: a section link swaps the cards, and an old part link opens its section', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo);
    const sections = page.getByRole('navigation', {
      name: 'Settings sections',
    });
    await sections.getByRole('link', { name: 'Plan' }).click();
    await expect(page).toHaveURL(/#plan$/);
    await expect(page.locator('.dpst #pro')).toBeVisible();
    await expect(page.locator('.dpst #photo')).toHaveCount(0);
    await expect(sections.getByRole('link', { name: 'Plan' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    // Back returns to the section before.
    await page.goBack();
    await expect(page.locator('.dpst #photo')).toBeVisible();
    // Today's links to one part (#recovery) land in the section that holds it.
    await page.goto('/dashboard/settings#recovery');
    await expect(page.locator('.dpst #recovery')).toBeVisible();
    await expect(
      sections.getByRole('link', { name: /^Sign-in and security/ }),
    ).toHaveAttribute('aria-current', 'location');
  });

  test('@alone states: saving shows the toast; a Free username is Pro-locked and links to Plan', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo);
    await page.getByLabel('What you do').fill('Barber');
    const about = page.locator('.dpst .settings-section', {
      has: page.getByRole('heading', { name: 'About you' }),
    });
    await about.getByRole('button', { name: 'Save changes' }).click();
    const toast = about.locator('.settings-saved');
    await expect(toast).toHaveText('Saved');
    await expect(toast).toHaveCSS('position', 'fixed');
    // It leaves by itself.
    await expect(toast).toBeHidden({ timeout: 6000 });

    const handle = page.locator('.dpst #handle');
    await expect(
      handle.getByText('Username changes are part of TipMe Pro.'),
    ).toBeVisible();
    await handle.getByRole('link', { name: 'See Pro' }).click();
    await expect(page.locator('.dpst #pro')).toBeVisible();
    // Plan opens on the Free and Pro tiles: a new page is on Free, and with no old price stored nothing is struck through.
    const tiles = page.locator('.dpst .dpst-planx');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.first()).toHaveClass(/is-current/);
    await expect(tiles.first().getByText('Current plan')).toBeVisible();
    await expect(page.locator('.dpst .dpst-plans2 del')).toHaveCount(0);
    // What each plan includes, as the reference's bullets (owner, 13 Dec).
    await expect(tiles.first().locator('li')).toHaveText([
      'Your own username, link and QR code',
      /^Tips from ₦[\d,]+$/,
      'Withdraw to your bank',
    ]);
    await expect(tiles.nth(1).locator('li')).toHaveText([
      'Set your own minimum tip',
      'Make your page yours',
      'Lots of QR code styles',
      'More charts and insights',
    ]);
    // The old Pro card is gone: no second plan card, no long list.
    await expect(
      page.locator('.dpst').getByRole('heading', { name: 'TipMe Pro' }),
    ).toHaveCount(0);
    await expect(page.locator('.dpst .settings-plan')).toHaveCount(0);
  });

  test('@alone plan: Go Pro and every notice live on the tiles (mocked plan)', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const plan = {
      plan: 'free',
      source: null,
      current: null,
      next: null,
      openPurchase: null,
      price: { amountMinor: '300000', currency: 'NGN', interval: 'month' },
      methods: ['card'],
      billingOn: true,
      autoRenew: { available: true, on: false },
    };
    await page.route('**/v1/me/pro', (route) =>
      route.fulfill({ json: { data: plan } }),
    );
    await openPoster(page, testInfo, '/dashboard/settings#plan');
    const pro = page.locator('.dpst #pro');
    await expect(pro.locator('.dpst-planx-pr')).toHaveText('₦3,000');
    // Go Pro opens today's confirm step on the tile; nothing is paid from here.
    await pro.getByRole('button', { name: 'Go Pro' }).click();
    await expect(
      pro.getByText(/for one month of Pro, from today/),
    ).toBeVisible();
    await expect(
      pro.getByRole('checkbox', { name: 'Renew automatically on this card' }),
    ).toBeVisible();
    await expect(
      pro.getByRole('button', { name: 'Continue to payment' }),
    ).toBeVisible();
    await pro.getByRole('button', { name: 'Not now' }).click();
    await expect(pro.getByRole('button', { name: 'Go Pro' })).toBeVisible();

    // A payment started and not finished: a banner offers to continue it, and the tile offers no
    // second purchase.
    await page.unroute('**/v1/me/pro');
    await page.route('**/v1/me/pro', (route) =>
      route.fulfill({
        json: {
          data: {
            ...plan,
            openPurchase: {
              purchaseId: 'p1',
              status: 'PENDING',
              amountMinor: '300000',
              currency: 'NGN',
              checkoutUrl: 'https://checkout.invalid/p1',
              expiresAt: null,
              paidAt: null,
            },
          },
        },
      }),
    );
    await page.reload();
    const banner = page.locator('.dpst .dpst-plan-notices .dp-banner');
    await expect(banner).toContainText('You started a payment');
    await expect(
      banner.getByRole('link', { name: 'Continue to payment' }),
    ).toHaveAttribute('href', 'https://checkout.invalid/p1');
    await expect(
      page.locator('.dpst #pro').getByRole('button', { name: 'Go Pro' }),
    ).toHaveCount(0);
  });

  test('@alone plan: a stored old price is struck on the Pro tile with Price drop; an old price that is not higher shows nothing', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let oldAmountMinor: string | undefined = '500000';
    await page.route('**/v1/me/pro', (route) =>
      route.fulfill({
        json: {
          data: {
            plan: 'free',
            source: null,
            current: null,
            next: null,
            openPurchase: null,
            price: {
              amountMinor: '300000',
              currency: 'NGN',
              interval: 'month',
              ...(oldAmountMinor ? { oldAmountMinor } : {}),
            },
            methods: ['card'],
            billingOn: true,
            autoRenew: { available: true, on: false },
          },
        },
      }),
    );
    await openPoster(page, testInfo, '/dashboard/settings#plan');
    const pro = page.locator('.dpst #pro');
    await expect(pro.locator('.dpst-planx-pr')).toContainText('₦3,000');
    await expect(pro.locator('.dpst-planx-pr del')).toHaveText('₦5,000');
    await expect(pro.getByText('Price drop')).toBeVisible();
    // Free has neither.
    const free = page.locator('.dpst .dpst-planx').first();
    await expect(free.locator('del')).toHaveCount(0);
    await expect(free.getByText('Price drop')).toHaveCount(0);

    // An old price that is not higher than the live one: no struck price, no tag.
    oldAmountMinor = '300000';
    await page.reload();
    await expect(page.locator('.dpst #pro .dpst-planx-pr')).toContainText(
      '₦3,000',
    );
    await expect(page.locator('.dpst .dpst-plans2 del')).toHaveCount(0);
    await expect(page.getByText('Price drop')).toHaveCount(0);
  });

  test('@alone plan: on a paid Pro month the tile has the date, auto-renew and the next month', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const ends = new Date(Date.now() + 20 * 86_400_000).toISOString();
    const grace = new Date(Date.now() + 23 * 86_400_000).toISOString();
    await page.route('**/v1/me/pro', (route) =>
      route.fulfill({
        json: {
          data: {
            plan: 'pro',
            source: 'paid',
            current: {
              startsAt: new Date().toISOString(),
              endsAt: ends,
              graceEndsAt: grace,
              paidBy: 'card',
            },
            next: null,
            openPurchase: null,
            price: {
              amountMinor: '300000',
              currency: 'NGN',
              interval: 'month',
            },
            methods: ['card'],
            billingOn: true,
            autoRenew: { available: true, on: true },
          },
        },
      }),
    );
    await page.route('**/v1/me/pro/auto-renew/off', (route) =>
      route.fulfill({ json: { data: { on: false } } }),
    );
    await openPoster(page, testInfo, '/dashboard/settings#plan');
    const pro = page.locator('.dpst #pro');
    await expect(pro).toHaveClass(/is-current/);
    await expect(pro.getByText(/^Current plan · until /)).toBeVisible();
    await expect(
      pro.getByRole('button', { name: 'Pay for next month' }),
    ).toBeVisible();
    await pro.getByRole('button', { name: 'Turn off auto-renew' }).click();
    await expect(
      page.locator('.dpst .dpst-plan-notices .dp-banner'),
    ).toContainText('Auto-renew is off');
    // No sideways scroll on a phone.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('@alone close: with money in the balance the sheet says withdraw it first', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#data');
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ json: summary('19980000') }),
    );
    const open = page.getByRole('button', { name: 'Close my account' });
    // A destructive pill: red-tinted, not purple.
    expect(await open.evaluate((el) => getComputedStyle(el).color)).toBe(
      'rgb(192, 38, 45)',
    );
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Close your account?' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Withdraw ₦199,800 first')).toBeVisible();
    await expect(sheet.getByLabel('Type DELETE to confirm')).toHaveCount(0);
    await expect(
      sheet.getByRole('link', { name: 'Go to Withdraw' }),
    ).toHaveAttribute('href', '/dashboard/withdraw');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('@alone close: an unreadable balance shows no delete form, only a way to try again', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#data');
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ status: 500, json: { error: { code: 'INTERNAL' } } }),
    );
    await page.getByRole('button', { name: 'Close my account' }).click();
    const sheet = page.getByRole('dialog', { name: 'Close your account?' });
    await expect(
      sheet.getByText('We couldn’t check your balance. Please try again.'),
    ).toBeVisible();
    await expect(sheet.getByLabel('Type DELETE to confirm')).toHaveCount(0);
    await expect(
      sheet.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
  });

  test('@alone close: with nothing held the sheet is today’s delete form, and a wrong word is refused', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#data');
    await page.getByRole('button', { name: 'Close my account' }).click();
    const sheet = page.getByRole('dialog', { name: 'Close your account?' });
    const field = sheet.getByLabel('Type DELETE to confirm');
    await expect(field).toBeVisible();
    await field.fill('delete');
    await sheet
      .getByRole('button', { name: 'Delete my page and account' })
      .click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(sheet.getByText('Type DELETE to confirm.')).toBeVisible();
    // Nothing was deleted: the page is still here.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/dashboard\/settings/);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('@alone phone: the sections are a scrolling pill row and nothing scrolls sideways', async ({
      page,
    }, testInfo) => {
      await openPoster(page, testInfo);
      const sections = page.getByRole('navigation', {
        name: 'Settings sections',
      });
      await expect(sections).toHaveCSS('flex-direction', 'row');
      const current = sections.getByRole('link', { name: 'My page' });
      // The current pill is black with light words.
      await expect(current).toHaveCSS('background-color', 'rgb(11, 11, 11)');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      const box = await current.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    });
  });

  test.describe('in the dark theme', () => {
    test.use({ colorScheme: 'dark' });

    test('@alone dark: the frame and its cards turn dark', async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openPoster(page, testInfo);
      await expect(page.locator('main.dps')).toHaveAttribute(
        'data-theme',
        'dark',
      );
      await expect(page.locator('.dpst')).toHaveCSS(
        'background-color',
        'rgb(11, 11, 11)',
      );
      const photo = page.locator('.dpst #photo');
      await expect(photo).toHaveCSS('background-color', 'rgb(23, 23, 23)');
      expect(await photo.evaluate((el) => getComputedStyle(el).color)).toBe(
        'rgb(255, 255, 255)',
      );
    });
  });
});
