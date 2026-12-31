import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { LONG_NAME } from './profile-fixtures';
import { lookIn } from './pub-looks';
import { answer, receipt, view, type View } from './receipt-fixtures';
import { redesignOn } from './redesign-preview';

// The receipt of a tip from abroad (board batch 19, approved 28 Dec 2026), with the receipt's status
// read answered here: what the card was charged, in dollars, and never the naira it is worth.

test.describe.configure({ timeout: 120_000 });

const charge = {
  currency: 'USD',
  tipMinor: '1000',
  cardFeeMinor: '116',
  totalMinor: '1116',
};
const abroad = (state: string, extra: Record<string, unknown> = {}) =>
  view(state, {
    amountMinor: '1485000',
    collectedByTipMe: true,
    charge,
    ...extra,
  });
const refunded = abroad('paid', {
  refund: { refundedMinor: '1410750' },
  charge: { ...charge, refundedMinor: '950' },
  thanks: { line: 'Thank you.', style: 'paper' },
});
const h1 = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });
const rows = (page: Page) =>
  page.locator('.pub-rows > div').evaluateAll((all) =>
    all.map((row) => {
      const [dt, dd] = [row.querySelector('dt'), row.querySelector('dd')];
      return `${dt!.innerText.replace(/\s+/g, ' ')}: ${dd!.innerText}`;
    }),
  );
const open = async (page: Page, ...answers: View[]) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, ...answers);
  await page.goto(receipt(randomUUID()));
};
async function sound(page: Page, name: string) {
  const words = await page.locator('body').innerText();
  expect(words, name).not.toMatch(/₦|naira|bank transfer|bachs/i);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => fitsViewport(page), { message: `${name} ${width}` })
      .toBe(true);
  }
  await expectAccessible(page);
}

test.beforeEach(async ({ context }) => redesignOn(context));
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('waiting, then paid: dollars, and what the bank statement will say @mobile', async ({
  page,
}) => {
  await open(page, abroad('waiting'), abroad('paid'));
  await expect(h1(page, 'Checking your payment')).toBeVisible();
  await expect(page.locator('.pub-carry')).toContainText('$10');
  expect(await rows(page)).toEqual(['Total: $11.16', 'To: Ada Okafor']);
  await expect(h1(page, 'Ada has your tip')).toBeVisible({ timeout: 20_000 });
  expect(await rows(page)).toEqual([
    'You paid: $11.16',
    'To: Ada Okafor',
    'Date: 16 Dec 2026, 14:05',
    'Reference: 7K2Q4P',
  ]);
  await expect(
    page.getByText('Your bank statement will say TipMe.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Paid to TipMe/)).toHaveCount(0);
  await sound(page, 'paid');
});

test('declined, and refunded with what is kept, in dollars @mobile', async ({
  page,
}) => {
  await open(page, abroad('declined'));
  await expect(h1(page, 'This payment didn’t go through')).toBeVisible();
  await expect(
    page.getByText('Your tip to Ada wasn’t sent. Try another card.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute(
    'href',
    '/@ada',
  );
  await sound(page, 'declined');

  await open(page, refunded);
  await expect(h1(page, 'This tip was refunded')).toBeVisible();
  expect(await rows(page)).toEqual([
    'You paid: $11.16',
    'Refunded TipMe’s fee and the card fee are kept: $9.50',
    'To: Ada Okafor',
    'Date: 16 Dec 2026, 14:05',
    'Reference: 7K2Q4P',
  ]);
  await expect(page.getByText('Thank you.')).toHaveCount(0);
  await expect(page.locator('.pub .dr-heart')).toHaveCount(0);
  await sound(page, 'refunded');
});

test('a long name and big dollars fit in the dark, in the creator’s style', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ status: 200, json: { data: lookIn('linen') } }),
  );
  await answer(
    page,
    abroad('paid', {
      recipient: { handle: 'ada', displayName: LONG_NAME },
      charge: {
        currency: 'USD',
        tipMinor: '123450',
        cardFeeMinor: '13605',
        totalMinor: '137055',
      },
    }),
  );
  await page.goto(receipt(randomUUID()));
  await expect(page.locator('[data-receipt=paid]')).toHaveAttribute(
    'data-look',
    'linen',
  );
  expect((await rows(page))[0]).toBe('You paid: $1,370.55');
  await sound(page, 'long, dark, linen');
});

test('while the redesign is off, the older receipt shows the dollars too', async ({
  page,
  context,
}) => {
  await context.clearCookies();
  await open(page, refunded);
  const region = page.getByRole('region', { name: 'Your receipt' });
  await expect(region).toContainText('You paid');
  await expect(region).toContainText('$11.16');
  await expect(page.getByTestId('receipt-refund')).toHaveText(
    'Refunded $9.50 (TipMe’s fee and the card fee are kept)',
  );
  await expect(page.locator('main')).not.toContainText('₦');
});
