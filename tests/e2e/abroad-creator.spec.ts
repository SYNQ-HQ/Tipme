import { expect, test, type Page } from '@playwright/test';
import {
  expectAccessible,
  fitsViewport,
  signUpRecipient,
  tipAsVisitor,
} from './helpers';
import { redesignOn } from './redesign-preview';

// What a creator sees of tips from abroad (board batch 19, approved 28 Dec 2026): one filter on Tips,
// and where a tip came from. Always naira. The tips are real; that one came from abroad is added to
// the API's answers here.

test.describe.configure({ timeout: 120_000 });

// The dashboard asks again by itself, so an answer can still be on its way when a test ends.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** Marks Ngozi's tip as from abroad in every answer about it, and answers the filter with it. */
async function fromAbroad(page: Page) {
  const asked: string[] = [];
  await page.route(/\/v1\/me\/(tips|tip-totals)/, async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.fallback();
    const only = url.searchParams.get('from') === 'abroad';
    if (only) {
      asked.push(url.search);
      url.searchParams.delete('from');
    }
    const response = await route.fetch({ url: url.toString() });
    if (!response.ok()) return route.fulfill({ response });
    const { data } = (await response.json()) as {
      data: Record<string, unknown> & {
        items?: { supporterLabel: string | null }[];
      };
    };
    const mark = <T extends object>(tip: T) =>
      'supporterLabel' in tip && tip.supporterLabel === 'Ngozi'
        ? { ...tip, fromAbroad: true }
        : tip;
    const answer = url.pathname.endsWith('/tip-totals')
      ? { ...data, abroadCount: 1, hasAbroad: true }
      : data.items
        ? {
            ...data,
            items: data.items
              .map(mark)
              .filter((tip) => !only || 'fromAbroad' in tip),
          }
        : mark(data);
    return route.fulfill({ response, json: { data: answer } });
  });
  return asked;
}

test('Tips has one filter for them, and One tip says where it came from, in naira @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ngozi' });
  await tipAsVisitor(browser, handle, {});
  await redesignOn(page);

  // Nobody else hears of it.
  await page.goto('/dashboard/tips');
  await expect(page.locator('.dr-row')).toHaveCount(2);
  await expect(page.locator('main.dr')).not.toContainText(/abroad/i);

  const asked = await fromAbroad(page);
  await page.reload();
  const filters = page.getByRole('group', { name: 'Show' });
  await expect(filters.getByRole('button')).toHaveText([
    'All 2',
    'Anonymous 1',
    'From abroad 1',
  ]);
  await expect(page.locator('main.dr')).not.toContainText('$');
  await filters.getByRole('button', { name: 'From abroad 1' }).click();
  await expect(page.locator('.dr-row')).toHaveCount(1);
  expect(asked.at(-1)).toContain('status=all&from=abroad');
  await expect(
    filters.getByRole('button', { name: 'From abroad 1' }),
  ).toHaveAttribute('aria-pressed', 'true');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await fitsViewport(page), `${width}`).toBe(true);
  }
  await expectAccessible(page);

  await page.locator('.dr-row').click();
  const sheet = page.getByRole('dialog', { name: /^Ngozi tipped you ₦/ });
  await expect(sheet).toContainText('Your page, abroad');
  await expect(sheet).not.toContainText('$');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Close' }).click();

  // Home and Earnings say nothing of it.
  for (const path of ['/dashboard', '/dashboard/earnings']) {
    await page.goto(path);
    await expect(page.locator('main.dr h1').first()).toBeVisible();
    await expect(page.locator('main.dr')).not.toContainText(/abroad|\$/i);
  }
});

test('hidden amounts stay hidden on a tip from abroad', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ngozi' });
  await redesignOn(page);
  await fromAbroad(page);
  await page.goto('/dashboard/tips');
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await page.locator('.dr-row').click();
  const sheet = page.getByTestId('tip-sheet');
  await expect(sheet).toContainText('Your page, abroad');
  await expect(page.locator('main.dr')).not.toContainText(/[₦$]\s?\d/);
  await expect(sheet).not.toContainText(/[₦$]\s?\d/);
});
