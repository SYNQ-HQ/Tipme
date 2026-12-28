import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import {
  expectAccessible,
  fitsViewport,
  identity,
  signUpRecipient,
  tipAsVisitor,
} from './helpers';
import { sql } from './ops-helpers';
import { posterOn } from './poster-preview';
import { askForCode, joinWithEmail, newestCode } from './redesign-join';
import { redesignOn } from './redesign-preview';

// What the testing of 28 Dec 2026 found, each as the person met it.

test.slow();

const main = (page: Page) => page.locator('main.dr');
const pick = (page: Page) =>
  page.getByRole('radiogroup', { name: 'What brings you to TipMe?' });

/** To the email step of "Get tipped". */
async function getTipped(page: Page) {
  await page.goto('/sign-up');
  await pick(page)
    .getByRole('radio', { name: /Get tipped/ })
    .check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page.getByRole('heading', { name: 'Start with your email' }),
  ).toBeVisible();
}

test('sign up goes on from the same step after a reload, with the same code @mobile', async ({
  page,
}, testInfo) => {
  await redesignOn(page);
  const who = identity(testInfo);
  await getTipped(page);
  await askForCode(page, who.email);
  await page.reload();
  const code = page.getByLabel('6-digit code');
  await expect(code).toBeVisible();
  await code.fill(await newestCode(page, who.email));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await page.reload();
  await page.getByLabel('Username').fill(who.handle);
  await page.getByRole('button', { name: `Claim @${who.handle}` }).click();
  await page.waitForURL(/\/dashboard\/welcome$/);
});

test('Back from the email step returns to the choice, and a business reload stays a business', async ({
  page,
}, testInfo) => {
  await redesignOn(page);
  await getTipped(page);
  await page.goBack();
  await expect(pick(page)).toBeVisible();
  await pick(page)
    .getByRole('radio', { name: /business/i })
    .check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await joinWithEmail(page, identity(testInfo).email);
  await expect(page.getByLabel('Business name')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Business name')).toBeVisible();
});

/** A move of this account that waits out its 24 hours. */
async function beingMoved(email: string) {
  const { userId } = await accountOf(email);
  await sql(
    `INSERT INTO email_recoveries
       (id, user_id, new_email, started_by, confirmed_at, effective_at, created_at)
     VALUES (gen_random_uuid(), $1, $2, 'self', now(), now() + interval '20 hours', now())`,
    [userId, `n@${randomUUID().slice(0, 8)}x.example`],
  );
}

for (const [look, stop] of [
  ['redesign', 'Stop it'],
  ['poster', 'Cancel the move'],
  ['first', 'Cancel the move'],
] as const)
  test(`the ${look} dashboard says an account is being moved on Home and in the bell, and stops it @mobile`, async ({
    context,
    page,
  }, testInfo) => {
    if (look === 'poster') await posterOn(context);
    const { email } = await signUpRecipient(page, testInfo);
    if (look === 'redesign') await redesignOn(page);
    await beingMoved(email);
    await page.goto('/dashboard');
    const words = page.getByText('Your account is being moved', {
      exact: true,
    });
    await expect(words).toHaveCount(1);
    await expect(words).toBeVisible();
    const bell = page.getByRole('button', {
      name: /^Notifications.*your account is being moved/,
    });
    await bell.click();
    await expect(words).toHaveCount(2);
    await page.keyboard.press('Escape');
    // The big outlined "tipme" under the poster's footer is decoration, hidden from screen readers.
    await expectAccessible(page, look === 'poster' ? '.dps-foot .mega' : '');
    expect(await fitsViewport(page)).toBe(true);
    await page.getByRole('button', { name: stop }).first().click();
    await expect(words).toHaveCount(0);
    await expect(bell).toHaveCount(0);
  });

test('a server that never answers is said after a while, with a way to try again', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const tips = '**/v1/me/tips?**';
  await page.route(tips, () => new Promise<void>(() => {}));
  await page.goto('/dashboard/tips');
  const again = main(page).getByRole('button', { name: 'Try again' }).first();
  await expect(again).toBeVisible({ timeout: 40_000 });
  await page.unroute(tips);
  await again.click();
  await expect(again).toHaveCount(0);
});

test('with no connection a tapped link keeps the page and says why @mobile', async ({
  context,
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/qr');
  await expect(main(page)).toBeVisible();
  const home = page.getByRole('link', { name: 'Home' }).filter({
    visible: true,
  });
  await expect(home.first()).toBeVisible();
  await context.setOffline(true);
  await home.first().click();
  await expect(page.getByText(/^You’re offline, so that page/)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/qr$/);
  await context.setOffline(false);
  await home.first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('a long balance never covers the button that hides it @mobile', async ({
  page,
  browser,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola T' });
  await redesignOn(page);
  await page.route('**/v1/me/dashboard', async (route) => {
    const response = await route.fetch();
    const { data } = (await response.json()) as { data: object };
    await route.fulfill({
      response,
      json: { data: { ...data, availableMinor: '120465365' } },
    });
  });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/dashboard');
    const amount = page.getByTestId('balance');
    await expect(amount).toContainText('₦1,204,653.65');
    await page.evaluate(() => document.fonts.ready);
    const edge = await amount.evaluate((el) => {
      const words = document.createRange();
      words.selectNodeContents(el);
      return Math.max(...[...words.getClientRects()].map((box) => box.right));
    });
    const eye = await page
      .getByRole('button', { name: 'Hide amounts' })
      .boundingBox();
    expect(edge).toBeLessThanOrEqual(eye!.x);
    expect(await fitsViewport(page)).toBe(true);
  }
});

test('“Make my page live” at the top of Settings turns the page on @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await redesignOn(page);
  await page.goto('/dashboard/settings');
  const notice = page.getByRole('region', { name: 'Needs your attention' });
  await notice.getByRole('button', { name: 'Make my page live' }).click();
  await expect(page.getByText('Your page is live').first()).toBeVisible();
  await expect(notice.getByText('Make my page live')).toHaveCount(0);
  await page.reload();
  await expect(main(page)).toBeVisible();
  await expect(notice.getByText('Make my page live')).toHaveCount(0);
});

test('a long organisation name keeps its words whole on a phone @mobile', async ({
  page,
}, testInfo) => {
  const { email } = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(email);
  const name = 'Rivers of Living Water International Assembly';
  await seedOrganisation({ owner: userId, name });
  await seedOrganisation({ owner: userId, name: 'Grace Assembly' });
  await redesignOn(page);
  await page.goto('/dashboard/giving');
  const title = main(page).getByRole('heading', { level: 1 });
  await expect(title).toBeVisible();
  // A word drawn on two lines has more than one box.
  const cut = await title.evaluate((el) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const broken: string[] = [];
    while (text.nextNode()) {
      const node = text.currentNode as Text;
      for (const word of node.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (range.getClientRects().length > 1) broken.push(word[0]);
      }
    }
    return broken;
  });
  expect(cut).toEqual([]);
  expect(await fitsViewport(page)).toBe(true);
});

test('a business’s codes, opened without a business, say which way to go', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/business/codes/print');
  await expect(page.getByText('Open your business first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('tip cards and bars are called what they read, for voice control', async ({
  context,
  page,
  browser,
}, testInfo) => {
  await posterOn(context);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Bola T', message: 'Well done' });
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await page.goto('/dashboard/tips');
  await expect(page.locator('.dpt-card.dpt-pill')).toHaveAccessibleName(
    /^₦2,000 from Ada M\. /,
  );
  await expect(page.locator('.dpt-card.dpt-note')).toHaveAccessibleName(
    /^₦2,000 .*Well done.* — Bola T · /,
  );
  await page.goto('/dashboard');
  const bars = page.locator('.dp-chart .dp-col');
  await expect(bars.first()).toBeVisible();
  for (const bar of await bars.all())
    expect(await bar.getAttribute('aria-label')).toContain(
      (await bar.innerText()).trim(),
    );
});
