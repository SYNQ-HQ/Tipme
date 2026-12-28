// My QR holds still while its designs arrive (owner, 28 Dec 2026): the list came in after the page and
// pushed everything under it down, so a tap could miss. All three My QR pages, by their switches.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { posterOn } from './poster-preview';
import { redesignOn } from './redesign-preview';

const LIST = '**/v1/me/qr-art';

/** Holds the list of designs back until `arrive`, which answers it (or fails it). */
async function holdDesigns(page: Page) {
  let arrive!: (ok: boolean) => void;
  const held = new Promise<boolean>((resolve) => (arrive = resolve));
  await page.route(LIST, async (route) =>
    (await held) ? route.continue() : route.fulfill({ status: 500 }),
  );
  return arrive;
}

const place = (what: Locator) =>
  what.evaluate((el) => {
    const { top, left } = el.getBoundingClientRect();
    return [Math.round(top + scrollY), Math.round(left + scrollX)];
  });

/** What is under the list stays where it is when the designs arrive, and they can be picked then. */
async function staysPut(page: Page, below: Locator, design: Locator) {
  const arrive = await holdDesigns(page);
  await page.goto('/dashboard/qr');
  await expect(below).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(design).toBeDisabled();
  const before = await place(below);
  arrive(true);
  await expect(design).toBeEnabled();
  expect(await place(below)).toEqual(before);
}

test('the redesigned My QR holds still while the designs arrive @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await staysPut(
    page,
    page.getByRole('group', { name: 'Card colour' }),
    page.getByRole('button', { name: 'Heart modules (Pro)' }),
  );
});

test('the poster My QR holds still while the designs arrive @mobile', async ({
  context,
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await posterOn(context);
  await staysPut(
    page,
    page.getByRole('link', { name: 'Tip button for your website' }),
    page.getByRole('button', { name: 'Heart modules (Pro)' }),
  );
});

test('the first My QR holds still while the designs arrive @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await staysPut(
    page,
    page.getByRole('link', { name: 'Print card' }),
    page.getByRole('radio', { name: /^Heart modules/ }),
  );
});

test('designs that can’t be loaded leave no empty places behind', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const arrive = await holdDesigns(page);
  await page.goto('/dashboard/qr');
  await expect(page.getByRole('group', { name: 'Patterns' })).toBeVisible();
  arrive(false);
  await expect(page.getByText('couldn’t be loaded')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Patterns' })).toHaveCount(0);
});
