import { expect, test, type Page, type Route } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Campaigns behind the dashboard_poster switch: /dashboard/campaigns and
// /dashboard/campaigns/new pick it on the server while the switch is on, and today's pages
// otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's campaigns specs expect today's pages). The file runs in order in one worker:
// the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

/** The stream answers 204, so no request is held open for the page's whole life. */
async function quietStream(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/** Opens the New campaign sheet from the list and makes one campaign called `name`. */
async function makeCampaign(page: Page, name: string) {
  await page.getByRole('button', { name: 'New campaign' }).click();
  const sheet = page.getByRole('dialog', { name: 'New campaign' });
  await sheet.getByLabel('Name it after the place').fill(name);
  await sheet.getByRole('button', { name: 'Create campaign' }).click();
}

test("@alone with the switch off, Campaigns and New campaign are today's pages", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await quietStream(page);
  await page.goto('/dashboard/campaigns');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Campaigns' }),
  ).toBeVisible();
  await expect(page.locator('.dpc')).toHaveCount(0);
  await expect(page.locator('table.campaigns-table')).toBeVisible();
  await page.goto('/dashboard/campaigns/new');
  await expect(page.getByRole('form', { name: 'New campaign' })).toBeVisible();
  await expect(page.locator('.dpc')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's pages again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the ink Campaigns, current in the nav', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    await expect(page.locator('.dpc')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Campaigns' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(
      page.locator('.dpc').getByRole('heading', {
        level: 1,
        name: 'Put it where people are.',
      }),
    ).toBeVisible();
  });

  test('@alone frame: loading shows the frame, never a skeleton or a made-up number', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/campaigns', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/campaigns');
    await expect(page.locator('.dpc')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your campaigns')).toHaveCount(0);
    await expect(page.getByTestId('campaigns-loading')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    // The number's room is kept, but nothing is drawn in it.
    await expect(
      page.getByTestId('campaigns-visits').locator('span').first(),
    ).toBeHidden();
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(page.getByTestId('campaigns-loading')).toHaveCount(0);
    await expect(page.getByTestId('campaign-row')).toHaveCount(1);
  });

  test('@alone head and table: a new account has the page link row and the places chip', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    const poster = page.locator('.dpc');
    await expect(poster.locator('.dp-chip')).toContainText(
      /^Last 30 days · 0 of 1 places used$/,
    );
    await expect(poster.getByTestId('campaigns-visits')).toContainText(
      'visits',
    );
    const row = poster.getByTestId('campaign-row');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Your page link');
    await expect(row).toContainText('Not from a campaign');
    await expect(row).toContainText(`/@${handle}`);
    await expect(
      poster.getByRole('button', { name: 'Copy link for your page' }),
    ).toBeVisible();
    await expect(
      poster.getByText('Under 3 tips shows “Fewer than 3”', { exact: false }),
    ).toBeVisible();
  });

  test('@alone a failed read says so, with Try again', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    let fail = true;
    await page.route('**/v1/me/campaigns', (route) =>
      fail ? route.abort() : route.continue(),
    );
    await page.goto('/dashboard/campaigns');
    await expect(
      page.getByRole('heading', { name: 'That didn’t load.' }),
    ).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('campaign-row')).toHaveCount(1);
  });

  test('@alone New campaign: the sheet opens on /new, creates, closes and lists it', async ({
    page,
    context,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    await page.getByRole('button', { name: 'New campaign' }).click();
    await expect(page).toHaveURL(/\/dashboard\/campaigns\/new$/);
    const sheet = page.getByRole('dialog', { name: 'New campaign' });
    await expect(sheet).toBeVisible();
    // The create button waits for a name; the link follows the name.
    const create = sheet.getByRole('button', { name: 'Create campaign' });
    await expect(create).toBeDisabled();
    await expect(sheet.getByLabel('Name it after the place')).toBeFocused();
    await sheet.getByLabel('Name it after the place').fill('Office desk');
    await expect(sheet.getByLabel('Link', { exact: true })).toHaveValue(
      'office-desk',
    );
    await create.click();
    await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
    await expect(sheet).toBeHidden();
    await expect(
      page.getByRole('status').filter({ hasText: 'Campaign created' }),
    ).toBeVisible();
    const rows = page.getByTestId('campaign-row');
    await expect(rows).toHaveCount(2);
    const made = rows.filter({ hasText: 'Office desk' });
    await expect(made).toContainText(`/@${handle}/office-desk`);
    // The chip counts it, and a Free page (1 campaign) can make no more: the pill says why.
    await expect(page.locator('.dpc .dp-chip')).toContainText(
      'Last 30 days · 1 of 1 places used',
    );
    await expect(
      page.getByRole('button', { name: /New campaign/ }),
    ).toBeDisabled();
    await expect(page.getByTestId('campaigns-full')).toContainText(
      'Free pages have 1 campaign.',
    );
    // Copy puts the campaign's link on the clipboard.
    await made
      .getByRole('button', { name: 'Copy link for Office desk' })
      .click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Link copied' }),
    ).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      `/@${handle}/office-desk`,
    );
    // Its QR is on its own page, as today.
    await made.getByRole('link', { name: 'QR code for Office desk' }).click();
    await expect(page).toHaveURL(/\/dashboard\/campaigns\/[^/]+$/);
  });

  test('@alone New campaign: today’s checks and errors show in the sheet', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    await page.getByRole('button', { name: 'New campaign' }).click();
    const sheet = page.getByRole('dialog', { name: 'New campaign' });
    await sheet.getByLabel('Name it after the place').fill('Friday gig');
    await sheet.getByLabel('Link', { exact: true }).fill('-bad');
    await sheet.getByRole('button', { name: 'Create campaign' }).click();
    await expect(sheet.getByRole('alert')).toContainText(
      'Use lower-case letters, numbers and dashes',
    );
    await expect(sheet).toBeVisible();
    // A request that fails says so and keeps what was typed.
    await page.route('**/v1/me/campaigns', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: { code: 'INTERNAL' } }),
          })
        : route.continue(),
    );
    await sheet.getByLabel('Link', { exact: true }).fill('friday-gig');
    await sheet.getByRole('button', { name: 'Create campaign' }).click();
    await expect(sheet.getByRole('alert')).toContainText(
      'We couldn’t make the campaign. Please try again.',
    );
    await expect(sheet.getByLabel('Name it after the place')).toHaveValue(
      'Friday gig',
    );
  });

  test('@alone New campaign: /new opens the sheet; Escape and Back close it', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns/new');
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    const sheet = page.getByRole('dialog', { name: 'New campaign' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
    // From the list: the pill opens it, Back closes it and the list stays.
    await page.getByRole('button', { name: 'New campaign' }).click();
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
    await expect(page.getByTestId('campaign-row')).toHaveCount(1);
  });

  test('@alone keyboard: the pill opens the sheet and focus returns to it; targets are 44px', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    const pill = page.getByRole('button', { name: 'New campaign' });
    await pill.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'New campaign' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(pill).toBeFocused();
    for (const button of await page.locator('.dpc .dpc-iconbtn').all()) {
      const box = await button.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('@alone reduced motion: nothing slides in', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dashboard/campaigns');
    await expect(page.locator('.dpc .dpc-hd')).toBeVisible();
    const animation = await page
      .locator('.dpc .dp-rl')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(animation).toBe('none');
  });

  test('@alone offline: the list stays and a new read that fails says so', async ({
    page,
    context,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    await expect(page.getByTestId('campaign-row')).toHaveCount(1);
    await context.setOffline(true);
    await page.getByRole('button', { name: 'New campaign' }).click();
    const sheet = page.getByRole('dialog', { name: 'New campaign' });
    await sheet.getByLabel('Name it after the place').fill('Offline gig');
    await sheet.getByRole('button', { name: 'Create campaign' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByTestId('campaign-row')).toHaveCount(1);
  });

  test("@alone a campaign's own page is today's page", async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await quietStream(page);
    await page.goto('/dashboard/campaigns');
    await makeCampaign(page, 'Bio link');
    await page.getByRole('link', { name: 'QR code for Bio link' }).click();
    await expect(page).toHaveURL(/\/dashboard\/campaigns\/[^/]+$/);
    await expect(page.locator('.dpc')).toHaveCount(0);
    await expect(page.locator('main.dps:not([data-scene])')).toBeVisible();
  });
});
