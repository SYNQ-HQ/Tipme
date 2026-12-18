import { expect, test, type Page } from '@playwright/test';
import { posterOn } from './poster-preview';

// "Send code" can't be pressed before the page has hydrated. A press that early submitted the form
// natively (GET /sign-in?), which dropped `next` (CI on #531: the admin sign-in at
// /sign-in?next=/ops landed on /sign-up instead of /ops). Real people on a slow phone could tap that
// early too and lose where they were going. Before hydration means the server's HTML alone: here,
// the page with scripts off.

const sendCode = (page: Page) =>
  page.getByRole('button', { name: 'Send code' });

for (const look of ['today', 'poster'] as const) {
  test.describe(`${look}'s sign-in`, () => {
    test.beforeEach(async ({ page }) => {
      if (look === 'poster') await posterOn(page);
    });

    test('before hydration, Send code is disabled, so the form can’t submit without `next`', async ({
      browser,
      page,
    }, testInfo) => {
      // The same browser setup (the poster cookie included), with scripts off: only the server's HTML.
      const cookies = await page.context().cookies();
      const noScript = await browser.newContext({
        baseURL: testInfo.project.use.baseURL,
        javaScriptEnabled: false,
      });
      await noScript.addCookies(cookies);
      const early = await noScript.newPage();
      await early.goto('/sign-in?next=/ops');
      await expect(early.getByLabel('Email address')).toBeVisible();
      await expect(sendCode(early)).toBeDisabled();
      // Enter in the field submits nothing while the only submit button is disabled.
      await early.getByLabel('Email address').fill('ada@example.com');
      await early.getByLabel('Email address').press('Enter');
      await expect(early).toHaveURL(/\/sign-in\?next=\/ops$/);
      await noScript.close();
    });

    test('once hydrated, Send code can be pressed', async ({ page }) => {
      await page.goto('/sign-in?next=/ops');
      await expect(sendCode(page)).toBeEnabled();
    });
  });
}
