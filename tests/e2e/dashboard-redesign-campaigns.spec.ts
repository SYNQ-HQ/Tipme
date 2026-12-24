import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Campaigns behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures.

async function person(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  plan: 'free' | 'pro' = 'free',
) {
  const { handle } = await signUpRecipient(page, testInfo);
  const [row] = await sql<{ id: string }>(
    `UPDATE profiles SET plan = $2 WHERE handle_lower = $1 RETURNING id`,
    [handle, plan],
  );
  if (!row) throw new Error('no profile for the handle');
  await redesignOn(page);
  return { handle, id: row.id };
}

const place = (page: Page, name: string | RegExp) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name }) });

test('a new campaign: named, refused in words, made, listed and copied @mobile', async ({
  page,
  context,
}, testInfo) => {
  const { handle } = await person(page, testInfo);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/dashboard/campaigns');
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(page.getByText('0 of 1 place used')).toBeVisible();
  await expect(page.getByText('No campaigns yet')).toBeVisible();

  const open = page.getByRole('button', { name: 'New campaign' });
  await open.click();
  await expect(page).toHaveURL(/\/campaigns\/new$/);
  const sheet = page.getByRole('dialog', { name: 'New campaign' });
  const name = sheet.getByLabel('Name it after the place');
  const link = sheet.getByLabel('Link', { exact: true });
  await expect(name).toBeFocused();
  await sheet.getByRole('button', { name: 'Create campaign' }).click();
  await expect(sheet.getByRole('alert')).toHaveText(
    'Give the campaign a name.',
  );
  await name.fill('Salon mirror');
  await expect(link).toHaveValue('salon-mirror');
  await link.fill('-no');
  await sheet.getByRole('button', { name: 'Create campaign' }).click();
  await expect(sheet.getByRole('alert')).toContainText('Use lower-case');
  await expect(link).toBeFocused();
  await link.fill('mirror');
  await sheet.getByRole('button', { name: 'Create campaign' }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/campaigns$/);
  await expect(page.getByText('Campaign created')).toBeVisible();
  await expect(open).toBeFocused();

  const row = place(page, /Salon mirror/);
  await expect(row).toContainText('/mirror');
  await row
    .getByRole('button', { name: 'Copy the link for Salon mirror' })
    .click();
  await expect(page.getByText('Link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    new RegExp(`/@${handle}/mirror$`),
  );

  // Free holds one: the page says so, and so does the sheet.
  await expect(page.getByText('Free pages have 1 campaign')).toBeVisible();
  await open.click();
  const full = page.getByRole('dialog', { name: 'Free pages have 1 campaign' });
  await expect(full.getByRole('link', { name: 'See Pro' })).toHaveAttribute(
    'href',
    '/dashboard/settings#plan',
  );
  await page.keyboard.press('Escape');
  await expect(full).toBeHidden();
  await expect(page).toHaveURL(/\/campaigns$/);

  await row.getByRole('link', { name: 'Salon mirror', exact: true }).click();
  await expect(page).toHaveURL(/\/campaigns\/[0-9a-f-]{36}$/);
});

test('a small place never tells its count; stopped ones wait behind a button; hidden amounts stay hidden', async ({
  page,
}, testInfo) => {
  const { id } = await person(page, testInfo, 'pro');
  for (const [name, slug, stopped] of [
    ['Flyer', 'flyer', false],
    ['Pop-up', 'pop-up', true],
  ] as const)
    await sql(
      `INSERT INTO campaigns (id, profile_id, name, slug, stopped_at) VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), id, name, slug, stopped ? new Date().toISOString() : null],
    );
  // Only the numbers are made up here, in the shape the API sends for each case.
  await page.route('**/v1/me/campaigns', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const c of body.data.campaigns)
      Object.assign(c, { visits: null, tips: null, receivedNetMinor: null });
    Object.assign(body.data.pageLink, {
      visits: 1200,
      tips: 9,
      receivedNetMinor: '380000',
    });
    await route.fulfill({ response, json: body });
  });
  await page.goto('/dashboard/campaigns');
  const flyer = place(page, /Flyer/);
  await expect(flyer).toContainText('Not counted yet');
  await expect(flyer).toContainText('Fewer than 3');
  await expect(flyer).toContainText('Not shown');
  await expect(place(page, /Your page link/)).toContainText('₦3,800');

  await expect(place(page, /Pop-up/)).toHaveCount(0);
  const stops = page.getByRole('button', { name: /1 stopped campaign/ });
  await stops.click();
  await expect(stops).toHaveAttribute('aria-expanded', 'true');
  await expect(place(page, /Pop-up/)).toContainText('Stopped');

  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await expect(place(page, /Your page link/)).toContainText('Amount hidden');
  await expect(page.locator('main.dr')).not.toContainText(/₦\s?\d/);
});

test('a failed read says so and can be tried again; the new-campaign link opens over the list', async ({
  page,
}, testInfo) => {
  await person(page, testInfo);
  let fail = true;
  await page.route('**/v1/me/campaigns', (route) =>
    fail ? route.abort() : route.continue(),
  );
  await page.goto('/dashboard/campaigns/new');
  await expect(page.getByText('That didn’t load.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  const sheet = page.getByRole('dialog', { name: 'New campaign' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
  await expect(page.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
});
