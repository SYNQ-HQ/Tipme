import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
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

/** A real paste into one box: a paste event carrying the text, as the browser sends it. */
async function pasteInto(box: Locator, text: string) {
  await box.evaluate((el, value) => {
    const data = new DataTransfer();
    data.setData('text/plain', value);
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

/** The six boxes of the open code sheet, in order. */
const digitBoxes = (sheet: Locator) =>
  Array.from({ length: 6 }, (_, i) => sheet.getByLabel(`Digit ${i + 1} of 6`));

/** Answers the new-email code request, and the confirm: refused once, then accepted. */
async function mockEmailChange(page: Page) {
  const sent: string[] = [];
  await page.route('**/v1/me/email/code', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ json: { data: {} } })
      : route.continue(),
  );
  await page.route('**/v1/me/email/confirm', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON() as { code: string };
    sent.push(body.code);
    return sent.length === 1
      ? route.fulfill({
          status: 400,
          json: { error: { code: 'CODE_INVALID', message: 'x' } },
        })
      : route.fulfill({ json: { data: { email: 'new@code-sheet.example' } } });
  });
  return sent;
}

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
    // One section shown at a time: My page is kept (for its drafts) but hidden.
    await expect(page.locator('.dpst #photo')).toBeHidden();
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

  test('@alone drafts: typed, unsaved text survives a section switch until Settings is left', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#yours');
    const sections = page.getByRole('navigation', {
      name: 'Settings sections',
    });
    const thanks = page.getByLabel('Your thank-you line');
    await thanks.fill('A draft thank-you, not saved');
    // To My page and a second draft there, then back: both are as typed (owner, 13 Dec).
    await sections.getByRole('link', { name: 'My page' }).click();
    await expect(page).toHaveURL(/#page$/);
    await expect(thanks).toBeHidden();
    const craft = page.getByLabel('What you do');
    await craft.fill('Draft barber');
    await sections.getByRole('link', { name: 'Make it yours' }).click();
    await expect(thanks).toBeVisible();
    await expect(thanks).toHaveValue('A draft thank-you, not saved');
    await sections.getByRole('link', { name: 'My page' }).click();
    await expect(craft).toHaveValue('Draft barber');
    // Only the shown section is in the page's reading order: the kept one is hidden.
    await expect(
      page.getByRole('textbox', { name: 'Your thank-you line' }),
    ).toHaveCount(0);
    // Leaving Settings lets the drafts go (nothing was stored).
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: 'Home' })
      .click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: /^Settings/ })
      .click();
    await expect(page.getByLabel('What you do')).not.toHaveValue(
      'Draft barber',
    );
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
    // What each plan includes, as the reference's bullets (owner, 13 Dec): Free's true on both
    // routes, Pro's in /pro's own feature names and order.
    await expect(tiles.first().locator('li')).toHaveText([
      'Your own username, link and QR code',
      /^Tips from ₦[\d,]+$/,
      'Tips reach your bank',
    ]);
    await expect(tiles.nth(1).locator('li')).toHaveText([
      'Every animated cover, in any colour',
      'QR studio',
      'Your own tip amounts',
      'Earnings analytics',
    ]);
    // No Pro badge anywhere in Plan (owner, 13 Dec).
    await expect(page.locator('.dpst .tm-pro-badge')).toHaveCount(0);
    // The old Pro card is gone: no second plan card, no long list.
    await expect(
      page.locator('.dpst').getByRole('heading', { name: 'TipMe Pro' }),
    ).toHaveCount(0);
    await expect(page.locator('.dpst .settings-plan')).toHaveCount(0);
  });

  /** The owner's bank as GET /v1/me/payout-destination answers it, with or without a name. */
  async function bankSays(page: Page, accountName?: string) {
    await page.route('**/v1/me/payout-destination', (route) =>
      route.request().method() !== 'GET'
        ? route.continue()
        : route.fulfill({
            json: {
              data: {
                destination: {
                  status: 'usable',
                  bankName: 'GTBank',
                  last4: '4821',
                  ...(accountName ? { accountName } : {}),
                },
                bankChangesFrom: null,
              },
            },
          }),
    );
  }

  test('@alone getting paid: the bank row shows the account holder with its state', async ({
    page,
  }, testInfo) => {
    await bankSays(page, 'Chidi Okeke');
    await openPoster(page, testInfo, '/dashboard/settings#paid');
    const card = page.locator('.dpst .dpst-bankcard');
    await expect(card.locator('b')).toHaveText('GTBank ••4821');
    await expect(card.locator('small')).toHaveText(/^Chidi Okeke · \S/);
  });

  test('@alone getting paid: with no name stored the bank row is as it was', async ({
    page,
  }, testInfo) => {
    await bankSays(page);
    await openPoster(page, testInfo, '/dashboard/settings#paid');
    const card = page.locator('.dpst .dpst-bankcard');
    await expect(card.locator('b')).toHaveText('GTBank ••4821');
    await expect(card.locator('small')).toHaveText(/^[^·]+$/);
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

  test('@alone plan: the Business card strikes the stored old Business price, only above the live one, with no tag', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let old: string | undefined = '1000000';
    await page.route('**/v1/pro/business-price', (route) =>
      route.fulfill({
        json: {
          data: {
            amountMinor: '500000',
            currency: 'NGN',
            interval: 'month',
            ...(old ? { oldAmountMinor: old } : {}),
          },
        },
      }),
    );
    await openPoster(page, testInfo, '/dashboard/settings#plan');
    const price = page.locator('.dpst .dpst-bizprice');
    await expect(price.locator('b')).toHaveText('₦5,000');
    await expect(price.locator('del')).toHaveText('₦10,000');
    await expect(price.getByText('a month')).toBeVisible();
    await expect(page.getByText('Price drop')).toHaveCount(0);
    old = '500000';
    await page.reload();
    await expect(page.locator('.dpst .dpst-bizprice b')).toHaveText('₦5,000');
    await expect(page.locator('.dpst .dpst-bizprice del')).toHaveCount(0);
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
    // With auto-renew off, the tile says when the page moves to Free, dated as the page dates
    // things; there is no "Switch to Free" (owner, 13 Dec).
    const day = new Date(ends).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Africa/Lagos',
    });
    await expect(pro.locator('.dpst-planx-tofree')).toHaveText(
      `You’ll move to Free on ${day}.`,
    );
    await expect(pro.getByText(/Switch to Free/)).toHaveCount(0);
    // No sideways scroll on a phone.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('@alone paid: a You collect bank says Verified only once the bank-name check has passed', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let nameCheckPassed = false;
    await page.route('**/v1/me/collect', (route) =>
      route.fulfill({
        json: {
          data: {
            mode: 'collect',
            verified: true,
            heldMinor: '0',
            keptMinor: '0',
            onItsWayMinor: '0',
            refundHeldMinor: '0',
            firstWaitingAt: null,
            paused: false,
            pausedReason: null,
            pauseOn: null,
            firstWithdrawalCapMinor: null,
            dailyLimitMinor: null,
            newAccountDelay: null,
            allowanceMinor: '0',
            allowanceLeftMinor: '0',
            bank: {
              state: 'verified',
              bankName: 'Opay',
              last4: '5629',
              nameCheckPassed,
            },
            readdBank: false,
            disputeHeldMinor: '0',
          },
        },
      }),
    );
    await openPoster(page, testInfo, '/dashboard/settings#paid');
    const row = page.locator('.dpst .dpst-bankcard');
    await expect(row).toContainText('Opay ••5629');
    // TipMe's own bank-name check hasn't passed (not run yet): no "Verified" (owner, 13 Dec).
    await expect(row).not.toContainText('Verified');
    nameCheckPassed = true;
    await page.reload();
    await expect(row.getByText('Verified', { exact: true })).toBeVisible();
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
    await expect(sheet.getByLabel('Type CLOSE to confirm')).toHaveCount(0);
    await expect(
      sheet.getByRole('link', { name: 'Go to Withdraw' }),
    ).toHaveAttribute('href', '/dashboard/withdraw');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('@alone close: a sheet left open when its section is hidden closes, and the page stays usable', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#page');
    const sections = page.getByRole('navigation', {
      name: 'Settings sections',
    });
    await sections.getByRole('link', { name: 'Your data and page' }).click();
    await expect(page).toHaveURL(/#data$/);
    const open = page.getByRole('button', { name: 'Close my account' });
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Close your account?' });
    await expect(sheet.getByLabel('Type CLOSE to confirm')).toBeVisible();
    // Back to My page with the sheet still open: its section is kept but hidden, so the sheet
    // must close with it, or the whole page would stay behind a modal.
    await page.goBack();
    await expect(page).toHaveURL(/#page$/);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await sections.getByRole('link', { name: 'Plan' }).click();
    await expect(page.locator('.dpst #pro')).toBeVisible();
    // Back in the section, the sheet opens again from the start.
    await sections.getByRole('link', { name: 'Your data and page' }).click();
    await open.click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel('Type CLOSE to confirm')).toBeVisible();
    await expect(sheet.getByLabel('Type CLOSE to confirm')).toHaveValue('');
  });

  test('@alone close: an unreadable balance shows no close form, only a way to try again', async ({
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
    await expect(sheet.getByLabel('Type CLOSE to confirm')).toHaveCount(0);
    await expect(
      sheet.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
  });

  test('@alone close: with nothing held the sheet is the close form, one word throughout, and a wrong word is refused', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#data');
    await page.getByRole('button', { name: 'Close my account' }).click();
    const sheet = page.getByRole('dialog', { name: 'Close your account?' });
    // Closing keeps tip records and erases the person's details: "close" throughout (owner, 13 Dec).
    // The sheet's own heading ("Close your account?") is the form's; the card's h3 stays hidden.
    const field = sheet.getByLabel('Type CLOSE to confirm');
    await expect(field).toBeVisible();
    await expect(sheet).not.toContainText(/delet/i);
    let sent = 0;
    await page.route('**/v1/me/account', (route) => {
      sent += 1;
      return route.continue();
    });
    await field.fill('close');
    await sheet.getByRole('button', { name: 'Close my account' }).click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(sheet.getByText('Type CLOSE to confirm.')).toBeVisible();
    expect(sent).toBe(0);
    // The server's refusal, in the same word.
    await page.unroute('**/v1/me/account');
    let body: unknown = null;
    await page.route('**/v1/me/account', (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({
        status: 409,
        json: { error: { code: 'HAS_BALANCE', message: 'x' } },
      });
    });
    await field.fill('CLOSE');
    await sheet.getByRole('button', { name: 'Close my account' }).click();
    await expect(
      sheet.getByText(
        'You can’t close your account while money is still confirming or in your balance.',
      ),
    ).toBeVisible();
    // The API's own confirm value is unchanged.
    expect(body).toEqual({ confirm: 'DELETE' });
    // Nothing was closed: the page is still here.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/dashboard\/settings/);
  });

  test('@alone codes: the new-email code is six boxes in a sheet, with keys, paste, a refusal and a success', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#security');
    const sent = await mockEmailChange(page);
    await page.getByLabel('New email address').fill('new@code-sheet.example');
    const send = page.getByRole('button', { name: 'Send code to new address' });
    await send.click();
    const sheet = page.getByRole('dialog', { name: 'Enter your code' });
    await expect(sheet).toBeVisible();
    // Today's plain code field is not drawn in the card any more.
    await expect(
      page.getByRole('textbox', { name: 'Code sent to the new address' }),
    ).toHaveCount(0);
    const boxes = digitBoxes(sheet);
    for (const box of boxes) {
      await expect(box).toHaveAttribute('inputmode', 'numeric');
      await expect(box).toHaveAttribute('autocomplete', 'one-time-code');
    }
    // Focus moved in, to the first box.
    await expect(boxes[0]!).toBeFocused();
    // Auto-advance: a digit fills its box and the next one has the focus.
    await page.keyboard.type('12');
    await expect(boxes[0]!).toHaveValue('1');
    await expect(boxes[1]!).toHaveValue('2');
    await expect(boxes[2]!).toBeFocused();
    // Backspace in an empty box goes back and clears the one before.
    await page.keyboard.press('Backspace');
    await expect(boxes[1]!).toHaveValue('');
    await expect(boxes[1]!).toBeFocused();
    // A paste of six digits fills them all.
    await pasteInto(boxes[3]!, '123 456');
    for (const [i, box] of boxes.entries())
      await expect(box).toHaveValue(String(i + 1));
    // A refused code is announced in the sheet, which stays open.
    await sheet.getByRole('button', { name: 'Change email' }).click();
    await expect(sheet.getByRole('alert')).toHaveText(
      'That code isn’t right or has expired.',
    );
    await expect(sheet).toBeVisible();
    await expect(boxes[0]!).toHaveAttribute('aria-invalid', 'true');
    // Fixing it: the same sheet, a new code, accepted.
    await pasteInto(boxes[0]!, '654321');
    await sheet.getByRole('button', { name: 'Change email' }).click();
    await expect(sheet).toBeHidden();
    expect(sent).toEqual(['123456', '654321']);
    await expect(page.getByText(/^Your email was changed\./)).toBeVisible();
  });

  test('@alone codes: Escape closes the sheet and focus goes back; the card button opens it again', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#security');
    await mockEmailChange(page);
    await page.getByLabel('New email address').fill('new@code-sheet.example');
    const send = page.getByRole('button', { name: 'Send code to new address' });
    await send.click();
    const sheet = page.getByRole('dialog', { name: 'Enter your code' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    // Back on the button that opened it (its words are now "Change email").
    await expect(
      page.getByRole('button', { name: 'Change email' }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Change email' }).click();
    await expect(sheet).toBeVisible();
    await expect(digitBoxes(sheet)[0]!).toBeFocused();
  });

  test('@alone codes: adding a recovery email asks for its code in the sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#security');
    await page.route('**/v1/me/recovery-email/code', (route) =>
      route.fulfill({ json: { data: {} } }),
    );
    let body: unknown = null;
    await page.route('**/v1/me/recovery-email', (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      body = route.request().postDataJSON();
      return route.fulfill({ json: { data: {} } });
    });
    await page
      .getByLabel('Recovery email address')
      .fill('r@code-sheet.example');
    await page
      .getByRole('button', { name: 'Send code to recovery email' })
      .click();
    const sheet = page.getByRole('dialog', { name: 'Enter your code' });
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole('group', { name: 'Code sent to your recovery email' }),
    ).toBeVisible();
    await pasteInto(digitBoxes(sheet)[0]!, '246810');
    await sheet.getByRole('button', { name: 'Confirm recovery email' }).click();
    await expect(sheet).toBeHidden();
    expect(body).toEqual({ email: 'r@code-sheet.example', code: '246810' });
  });

  test('@alone codes: removing a confirmed recovery email asks for the sign-in code in the sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#security');
    await page.route('**/v1/me/recovery-email', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            json: {
              data: { confirmed: true, hint: 'r•••@code-sheet.example' },
            },
          })
        : route.continue(),
    );
    await page.route('**/v1/me/recovery-email/change-code', (route) =>
      route.fulfill({ json: { data: {} } }),
    );
    let body: unknown = null;
    await page.route('**/v1/me/recovery-email/remove', (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ status: 400, json: { error: { code: 'X' } } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Remove recovery email' }).click();
    const sheet = page.getByRole('dialog', { name: 'Enter your code' });
    await expect(
      sheet.getByRole('group', { name: 'Code sent to your sign-in email' }),
    ).toBeVisible();
    await pasteInto(digitBoxes(sheet)[2]!, '135790');
    await sheet.getByRole('button', { name: 'Confirm removal' }).click();
    expect(body).toEqual({ signInCode: '135790' });
    await expect(sheet.getByRole('alert')).toHaveText(
      'That code isn’t right or has expired.',
    );
  });

  test('@alone codes: after the recovery email is removed, focus lands on the line that says so', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPoster(page, testInfo, '/dashboard/settings#security');
    let removed = false;
    await page.route('**/v1/me/recovery-email', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({
            json: {
              data: removed
                ? { confirmed: false, hint: null }
                : { confirmed: true, hint: 'r•••@code-sheet.example' },
            },
          })
        : route.continue(),
    );
    await page.route('**/v1/me/recovery-email/change-code', (route) =>
      route.fulfill({ json: { data: {} } }),
    );
    await page.route('**/v1/me/recovery-email/remove', (route) => {
      removed = true;
      return route.fulfill({ json: { data: {} } });
    });
    await page.reload();
    await page.getByRole('button', { name: 'Remove recovery email' }).click();
    const sheet = page.getByRole('dialog', { name: 'Enter your code' });
    await pasteInto(digitBoxes(sheet)[0]!, '135790');
    await sheet.getByRole('button', { name: 'Confirm removal' }).click();
    await expect(sheet).toHaveCount(0);
    // The sheet unmounts with its opener gone: focus must not fall to the page body.
    await expect(page.locator(':focus')).toHaveText(
      'Your recovery email was removed.',
    );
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

    test('@alone phone: the code sheet fits 390px, with boxes big enough to tap', async ({
      page,
    }, testInfo) => {
      await openPoster(page, testInfo, '/dashboard/settings#security');
      await mockEmailChange(page);
      await page.getByLabel('New email address').fill('new@code-sheet.example');
      await page
        .getByRole('button', { name: 'Send code to new address' })
        .click();
      const sheet = page.getByRole('dialog', { name: 'Enter your code' });
      await expect(sheet).toBeVisible();
      const boxes = digitBoxes(sheet);
      for (const box of boxes) {
        const rect = await box.boundingBox();
        expect(rect?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(rect?.height ?? 0).toBeGreaterThanOrEqual(44);
        expect((rect?.x ?? 0) + (rect?.width ?? 0)).toBeLessThanOrEqual(390);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390);
      expect(
        await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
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

// Fix batch C (owner, 14 Dec 2026): the poster Settings' "On this device" choices, kept in this
// browser, in the Notifications section (#this-device opens it). Money moments can be turned off;
// the cursor is Heart or Normal; the wipe and the heart run on calm screens like Settings too. Reduced motion, lite and touch still turn the effects off.
//
// @alone: the switch changes /dashboard for every account on the lane. The automated browser is
// lite and the lane reduces motion, so the effect tests open with ?lite=0 and motion allowed. The
// @alone run has one worker, so the tests run one after another; each stands on its own.

test.describe('poster Settings, this device', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  const device = (page: Page) =>
    page.getByRole('region', { name: 'On this device' });
  const cursorOf = (page: Page) =>
    page.locator('main.dps').evaluate((el) => getComputedStyle(el).cursor);

  async function openSettings(page: Page, query = '') {
    await page.goto(`/dashboard/settings${query}#this-device`);
    await expect(device(page)).toBeVisible({ timeout: 20_000 });
  }

  test('@alone moments: turned off, a new tip plays no moment', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    await openSettings(page);
    const moments = device(page).getByRole('checkbox', {
      name: 'Money moments',
    });
    await expect(moments).toBeChecked();
    await moments.uncheck();
    await page.goto('/dashboard');
    const balance = page.locator('.dp').getByTestId('balance');
    await expect(balance).toBeVisible({ timeout: 20_000 });
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    // The live signal re-reads Home: the tip is listed, and still no moment.
    await expect(page.locator('.dp-trow')).toHaveCount(1, { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await expect(
      page.getByRole('dialog', { name: 'You got tipped.' }),
    ).toHaveCount(0);
  });

  test('@alone cursor: Normal takes the heart away at once; Heart brings it back', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signUpRecipient(page, testInfo);
    await openSettings(page, '?lite=0');
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
    const cursor = device(page).getByRole('group', { name: 'Cursor' });
    await expect(cursor.getByRole('radio', { name: 'Heart' })).toBeChecked();
    await cursor.getByRole('radio', { name: 'Normal' }).check();
    await expect.poll(() => cursorOf(page)).not.toContain('data:image');
    // Nothing in the dashboard keeps the heart: the links and buttons are the system's too.
    const link = page.locator('.dps-tabs a').first();
    expect(
      await link.evaluate((el) => getComputedStyle(el).cursor),
    ).not.toContain('data:image');
    await cursor.getByRole('radio', { name: 'Heart' }).check();
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
  });

  // PR #486 review: the switch rows' divider drew a stray short line over each radio.
  test('@alone cursor: the radios draw no divider lines', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await openSettings(page);
    const labels = device(page)
      .getByRole('group', { name: 'Cursor' })
      .locator('label');
    await expect(labels).toHaveCount(2);
    for (const label of await labels.all())
      expect(
        await label.evaluate((el) => getComputedStyle(el).borderTopWidth),
      ).toBe('0px');
  });

  test('@alone calm screens: the heart and the wipe run on Settings', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/settings?lite=0#emails');
    // Today's Settings switches (the Emails card), not only the new ones.
    const emails = page.locator('#emails');
    await expect(emails).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
    // Every switch row and switch takes the black heart, as links and buttons do; never the text
    // bar that fields get.
    const row = emails.locator('.tip-remember').first();
    expect(await row.evaluate((el) => getComputedStyle(el).cursor)).toContain(
      '0b0b0b',
    );
    const box = emails.getByRole('checkbox').first();
    expect(await box.evaluate((el) => getComputedStyle(el).cursor)).toContain(
      '0b0b0b',
    );
    await page.evaluate(() => {
      const w = window as unknown as { __wiped: boolean };
      w.__wiped = false;
      new MutationObserver(() => {
        if (document.querySelector('.dps-wipe')) w.__wiped = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/, { timeout: 15_000 });
    expect(
      await page.evaluate(
        () => (window as unknown as { __wiped: boolean }).__wiped,
      ),
    ).toBe(true);
  });

  test('@alone the choices survive a reload', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await openSettings(page);
    await device(page)
      .getByRole('checkbox', { name: 'Money moments' })
      .uncheck();
    await device(page)
      .getByRole('group', { name: 'Cursor' })
      .getByRole('radio', { name: 'Normal' })
      .check();
    await page.reload();
    await expect(device(page)).toBeVisible({ timeout: 20_000 });
    await expect(
      device(page).getByRole('checkbox', { name: 'Money moments' }),
    ).not.toBeChecked();
    await expect(
      device(page)
        .getByRole('group', { name: 'Cursor' })
        .getByRole('radio', { name: 'Normal' }),
    ).toBeChecked();
  });

  test('@alone targets: each choice is at least 44px tall', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpRecipient(page, testInfo);
    await openSettings(page);
    const rows = device(page).locator('label');
    await expect(rows).toHaveCount(3);
    for (const box of await rows.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().height),
    ))
      expect(box).toBeGreaterThanOrEqual(44);
  });
});
