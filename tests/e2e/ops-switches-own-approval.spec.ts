import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import type {
  OpsApproval,
  OpsFeatureSwitches,
} from '../../packages/contracts/src';
import { expectAccessible } from './helpers';
import { enrolOwner } from './ops-helpers';
import { posterOn } from './poster-preview';
import { WEB_ORIGIN } from './stack';

// Owner, 28 Dec 2026: on staging, the person who asked for a money switch approves it on Switches,
// without going to Approvals. This lane is not a test copy, so the API offers nothing: the test adds a
// waiting change, and the offer, to what the page reads, and answers the press. No switch really
// moves. The real thing, over HTTP: tests/integration/ops-approve-own-api.test.mjs.

const KEY = 'pro_refunds';
const NAME = 'Pro refunds';

const looks: {
  look: string;
  on: (context: BrowserContext) => Promise<void>;
}[] = [
  { look: 'today’s admin', on: async () => {} },
  { look: 'the poster admin', on: (context) => posterOn(context) },
  {
    look: 'the redesigned admin',
    on: (context) =>
      context.addCookies([
        // OPS_REDESIGN_COOKIE in apps/web/src/lib/ops-redesign.ts.
        { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
      ]),
  },
];

/** One change waiting on the switch, and whether the reader may approve it. */
async function waiting(page: Page, offered: boolean, refuse = false) {
  const id = randomUUID();
  const seen = { id, pressed: [] as string[], on: false };
  await page.route('**/v1/ops/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.route(/\/v1\/ops\/switches$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: OpsFeatureSwitches };
    const item = body.data.switches.find((one) => one.key === KEY)!;
    item.on = seen.on;
    item.waitingRequestId = seen.on ? null : id;
    await route.fulfill({ response, json: body });
  });
  await page.route(/\/v1\/ops\/approvals(\?.*)?$/, (route) => {
    const row: Partial<OpsApproval> = {
      id,
      status: 'pending',
      mine: true,
      canDecide: false,
      ...(offered ? { canApproveOwn: true as const } : {}),
    };
    return route.fulfill({ json: { data: seen.on ? [] : [row] } });
  });
  await page.route('**/v1/ops/approvals/*/approve-own', (route) => {
    seen.pressed.push(new URL(route.request().url()).pathname);
    if (refuse)
      return route.fulfill({
        status: 409,
        json: { error: { code: 'APPROVAL_EXPIRED', message: 'expired' } },
      });
    seen.on = true;
    return route.fulfill({ json: { data: { status: 'approved' } } });
  });
  return seen;
}

/** The switch's row, and what sits under it in the poster looks. */
const own = (page: Page) => page.getByTestId(`own-approval-${KEY}`);

/** Photos for the review only when OWN_APPROVAL_SCREENS names a folder. */
async function photo(page: Page, name: string) {
  const dir = process.env.OWN_APPROVAL_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await own(page).evaluate((node) =>
      node.scrollIntoView({ block: 'center' }),
    );
    await page.screenshot({ path: `${dir}/${name}-${width}.png` });
  }
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

for (const { look, on } of looks) {
  test(`${look}: your own waiting switch is approved here where the server offers it`, async ({
    page,
    context,
  }, testInfo) => {
    await on(context);
    await enrolOwner(page, testInfo);
    const seen = await waiting(page, true);
    await page.goto('/ops/switches');
    await expect(own(page)).toContainText(
      'This is staging, so you can approve it yourself. The live site won’t let you.',
    );
    const button = own(page).getByRole('button', {
      name: /approve it myself/i,
    });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const box = (await button.boundingBox())!;
      expect(box.height, `${width} wide`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width, `${width} wide`).toBeLessThanOrEqual(width);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
        `${width} wide`,
      ).toBe(true);
    }
    // The poster's own tags (.ops-tag) were a little pale before this, on every page of it.
    await expectAccessible(page, look === 'the poster admin' ? '.ops-tag' : '');
    await photo(page, `${look.replaceAll(/[^a-z]+/g, '-')}`);
    await button.focus();
    await page.keyboard.press('Enter');
    if (look === 'the redesigned admin') {
      // Nothing serious happens on one press there.
      const sure = page.getByRole('dialog');
      await expect(sure).toContainText(`turn ${NAME} on, for everyone.`);
      expect(seen.pressed).toEqual([]);
      // Yes ignores its first 0.4 seconds, so a double press never answers it.
      await page.waitForTimeout(450);
      await sure.getByRole('button', { name: 'Yes', exact: true }).click();
    }
    const outcome = page.getByTestId('action-outcome');
    await expect(outcome).toContainText('Approved and done');
    await expect(outcome).toContainText(`${NAME} is now on.`);
    await expect(outcome).toBeFocused();
    await expect(own(page)).toHaveCount(0);
    expect(seen.pressed).toEqual([`/v1/ops/approvals/${seen.id}/approve-own`]);
  });

  test(`${look}: nothing is offered anywhere else`, async ({
    page,
    context,
  }, testInfo) => {
    await on(context);
    await enrolOwner(page, testInfo);
    await waiting(page, false);
    const read = page.waitForResponse(/\/v1\/ops\/approvals\?status=pending$/);
    await page.goto('/ops/switches');
    await expect(
      page.getByText(`${NAME} hasn’t changed yet.`, { exact: false }),
    ).toBeVisible();
    await read;
    await expect(
      page.getByRole('button', { name: /approve it myself/i }),
    ).toHaveCount(0);
  });
}

test('a request that has closed says so, and the switch stays as it was', async ({
  page,
}, testInfo) => {
  await enrolOwner(page, testInfo);
  await waiting(page, true, true);
  await page.goto('/ops/switches');
  await own(page).getByRole('button', { name: 'Approve it myself' }).click();
  await expect(own(page)).toContainText('This request has closed');
  await expect(page.getByTestId('action-outcome')).toHaveCount(0);
});
