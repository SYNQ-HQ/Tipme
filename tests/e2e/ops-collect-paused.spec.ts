import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { enrolOwner } from './ops-helpers';
import { posterOn } from './poster-preview';

// While You collect sign-ups are paused (an open `collect_invariant_broken` issue), every admin page
// says so, in today's admin and the poster frame alike. The reserve route's answer is held with
// page.route: a real open issue would pause sign-ups for every spec on the lane. The API's side
// (signupsPaused, and the issue closing itself) is covered by the integration suite.

const ISSUE = randomUUID();
const TITLE = 'You collect sign-ups are paused';

/** The reserve route, answering paused (with the issue) or not. */
async function reserveSays(page: Page, paused: boolean) {
  await page.unroute('**/v1/ops/collect/reserve');
  await page.route('**/v1/ops/collect/reserve', (route) =>
    route.fulfill({
      json: {
        data: {
          currencies: [],
          autoPayouts: [],
          issues: [],
          signupsPaused: paused ? { issueId: ISSUE } : null,
        },
      },
    }),
  );
}

/** Screenshots for the PR body, only when asked (PR_SHOTS=<dir>). */
async function shot(page: Page, name: string) {
  const dir = process.env['PR_SHOTS'];
  if (!dir) return;
  for (const [label, width] of [
    ['phone', 390],
    ['desktop', 1440],
  ] as const) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.waitForTimeout(150);
    await page.addStyleTag({
      content: '.skip-link { visibility: hidden !important; }',
    });
    await page.screenshot({ path: `${dir}/${name}-${label}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

async function expectBanner(page: Page) {
  const banner = page.getByTestId('collect-signups-paused');
  await expect(banner).toContainText(TITLE);
  await expect(banner).toContainText(
    'TipMe’s balance is below what it holds for recipients, so new sign-ups go to account collects until it’s resolved.',
  );
  await expect(
    banner.getByRole('link', { name: 'Open the issue' }),
  ).toHaveAttribute('href', `/ops/issues/${ISSUE}`);
}

test('today’s admin shows the paused banner on every page while sign-ups are paused, and none once resumed', async ({
  page,
}, testInfo) => {
  await reserveSays(page, true);
  await enrolOwner(page, testInfo);
  await page.goto('/ops');
  await expectBanner(page);
  await expectAccessible(page);
  await shot(page, 'collect-paused-ops');
  await page.goto('/ops/issues');
  await expectBanner(page);

  await reserveSays(page, false);
  const read = page.waitForResponse('**/v1/ops/collect/reserve');
  await page.goto('/ops');
  await read;
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByTestId('collect-signups-paused')).toHaveCount(0);
});

test('the poster admin shows the same banner, and none once resumed', async ({
  page,
  context,
}, testInfo) => {
  await posterOn(context);
  await reserveSays(page, true);
  await enrolOwner(page, testInfo);
  await page.goto('/ops');
  await expect(page.locator('main.dps.ops-dps')).toBeVisible();
  await expectBanner(page);
  await expectAccessible(page);
  await shot(page, 'collect-paused-poster');
  await page.goto('/ops/issues');
  await expectBanner(page);

  await reserveSays(page, false);
  const read = page.waitForResponse('**/v1/ops/collect/reserve');
  await page.goto('/ops/issues');
  await read;
  await expect(page.locator('main.dps.ops-dps')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByTestId('collect-signups-paused')).toHaveCount(0);
});
