import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// One campaign, redesigned, behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures.

async function campaign(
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
  const id = randomUUID();
  await sql(
    `INSERT INTO campaigns (id, profile_id, name, slug) VALUES ($1, $2, 'Salon mirror', 'mirror')`,
    [id, row.id],
  );
  await redesignOn(page);
  return { handle, id, path: `/dashboard/campaigns/${id}` };
}

const tab = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Show' }).getByRole('button', { name });

test('its code holds its own link; renamed; stopping asks first and says what stays @mobile', async ({
  page,
  context,
}, testInfo) => {
  const { handle, id, path } = await campaign(page, testInfo);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(path);
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Salon mirror' }),
  ).toBeVisible();
  await expect(page.getByText('No tips from this link yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    new RegExp(`/@${handle}/mirror$`),
  );

  await tab(page, 'QR code').click();
  await expect(
    page.getByRole('img', { name: new RegExp(`/@${handle}/mirror`) }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Print' })).toHaveAttribute(
    'href',
    '/dashboard/qr/print?c=mirror',
  );
  await expect(
    page.getByRole('link', { name: /Change its look/ }),
  ).toHaveAttribute('href', '/dashboard/qr?c=mirror');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save picture' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(`tipme-${handle}-mirror-qr.png`);

  await tab(page, 'Results').click();
  const rename = page.getByRole('button', { name: /^Rename/ });
  await rename.click();
  const sheet = page.getByRole('dialog', { name: 'Rename' });
  const name = sheet.getByLabel('New name');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('Salon mirror');
  await name.fill('  ');
  await sheet.getByRole('button', { name: 'Save name' }).click();
  await expect(sheet.getByRole('alert')).toHaveText(
    'Give the campaign a name.',
  );
  await name.fill('Front desk');
  await sheet.getByRole('button', { name: 'Save name' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Front desk' })).toBeVisible();
  await expect(rename).toBeFocused();

  const stop = page.getByRole('button', { name: /^Stop this campaign/ });
  const ask = page.getByRole('dialog', { name: 'Stop this campaign?' });
  await stop.click();
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(ask).toBeHidden();
  const stopped = async () =>
    (
      await sql<{ stopped_at: string | null }>(
        `SELECT stopped_at FROM campaigns WHERE id = $1`,
        [id],
      )
    )[0]?.stopped_at;
  expect(await stopped()).toBeNull();
  // A refusal is said in the sheet, and it can be tried again.
  await page.route('**/stop', (route) => route.abort(), { times: 1 });
  await stop.click();
  await ask.getByRole('button', { name: 'Stop it' }).click();
  await expect(ask.getByRole('alert')).toContainText('We couldn’t stop it');
  await ask.getByRole('button', { name: 'Stop it' }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByText('Its link still opens your page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Manage' })).toBeFocused();
  await expect(rename).toHaveCount(0);
  await expect(stop).toHaveCount(0);
  expect(await stopped()).not.toBeNull();
});

test('its own page: words are checked, kept between tabs, saved, and shown to supporters', async ({
  page,
}, testInfo) => {
  const { handle, path } = await campaign(page, testInfo, 'pro');
  await page.goto(path);
  await tab(page, 'Its page').click();
  const form = page.getByRole('form', { name: 'Its page' });
  const on = form.getByRole('switch', { name: /Its own page/ });
  if ((await on.getAttribute('aria-checked')) === 'false') await on.click();
  const headline = form.getByLabel('Headline');
  await headline.fill('');
  await form.getByRole('button', { name: 'Save page' }).click();
  await expect(form.getByRole('alert')).toHaveText(
    'Add a headline to give it its own page.',
  );
  await expect(headline).toBeFocused();
  await headline.fill('A big day');
  await expect(form.getByText('9 of 60')).toBeVisible();
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText('A big day');

  // Another part and back: what was typed is still here.
  await tab(page, 'Results').click();
  await tab(page, 'Its page').click();
  await expect(headline).toHaveValue('A big day');

  await form.getByRole('button', { name: 'Change the cover' }).click();
  await form.getByRole('radio', { name: 'Scattered hearts' }).check();
  await expect(preview.locator('.profile-cover')).toBeVisible();
  await form.getByRole('button', { name: 'Save page' }).click();
  await expect(form.getByRole('button', { name: 'Saved' })).toBeVisible();
  await headline.fill('A bigger day');
  await expect(form.getByRole('button', { name: 'Save page' })).toBeVisible();

  await page.goto(`/@${handle}/mirror`);
  await expect(page.getByRole('heading', { name: 'A big day' })).toBeVisible();
});

test('on Free its page is Pro’s, at the server’s price', async ({
  page,
}, testInfo) => {
  const { path } = await campaign(page, testInfo);
  await page.goto(path);
  await tab(page, 'Its page').click();
  await expect(
    page.getByText(/Comes with Pro, ₦[\d,]+ a month\./),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'See Pro' })).toHaveAttribute(
    'href',
    '/dashboard/settings#plan',
  );
  await expect(page.getByRole('form', { name: 'Its page' })).toHaveCount(0);
});

test('a small count is never told; hidden amounts stay hidden; one that isn’t there, and a failed read', async ({
  page,
}, testInfo) => {
  const { path } = await campaign(page, testInfo, 'pro');
  let numbers: object = { visits: null, tips: null, receivedNetMinor: null };
  let fail = false;
  await page.route(/\/v1\/me\/campaigns\/[0-9a-f-]{36}$/, async (route) => {
    if (fail) return route.abort();
    const response = await route.fetch();
    const body = await response.json();
    if (body.data) Object.assign(body.data, numbers);
    await route.fulfill({ response, json: body });
  });
  await page.goto(path);
  const main = page.locator('main.dr');
  await expect(main).toContainText('Fewer than 3');
  await expect(main).toContainText('Not shown');
  await expect(main).toContainText('Not counted yet');
  await expect(page.getByRole('img', { name: /^Tips each week/ })).toHaveCount(
    0,
  );

  numbers = {
    visits: 214,
    tips: 14,
    receivedNetMinor: '2660000',
    weeks: [
      { from: '2026-12-07', tips: 12 },
      { from: '2026-12-14', tips: null },
    ],
  };
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await expect(main).toContainText('Amount hidden');
  await expect(main).not.toContainText(/₦\s?\d/);
  await expect(
    page.getByRole('img', { name: /week of 14 Dec fewer than 3/ }),
  ).toBeVisible();
  await expect(main).toContainText('A week with 1 or 2 tips is left flat');

  fail = true;
  await page.reload();
  await expect(page.getByText('That didn’t load.')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(
    page.getByRole('heading', { name: 'Salon mirror' }),
  ).toBeVisible();

  await page.goto(`/dashboard/campaigns/${randomUUID()}`);
  await expect(page.getByText('We couldn’t find that campaign')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'See your campaigns' }),
  ).toHaveAttribute('href', '/dashboard/campaigns');
});
