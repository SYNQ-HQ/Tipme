import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// The public Pro page, built to the ProPage board (the sample from the PagePro board it replaces
// is gone). Its states are covered in tests/e2e/pro-buy.spec.ts.

// The owner's rates, 18 Nov 2026: Pro keeps 3% of each tip instead of Free's 5%, read from the setting.
test('Pro keeps 3% instead of 5%, said in the offer, the Free list and the FAQ', async ({
  page,
}) => {
  await page.goto('/pro');
  await expect(
    page
      .getByRole('region', { name: 'TipMe Pro price' })
      .getByText('On Pro, TipMe keeps 3% of each tip instead of 5%.', {
        exact: false,
      }),
  ).toBeVisible();
  const main = page.getByRole('main');
  await expect(
    main.getByText(
      'Receiving tips, with no monthly fee: TipMe keeps 5% of each tip, payment processing included',
    ),
  ).toBeVisible();
  await expect(
    main.getByText(
      'On Pro, TipMe keeps 3% of each tip instead of 5%, with payment processing included.',
      {
        exact: false,
      },
    ),
  ).toBeAttached();
  await expect(main).not.toContainText('of each tip on both plans');
});

test('the price is never in the page’s code: it comes from the server', async () => {
  const chunks = path.join(process.cwd(), 'apps/web/.next/static/chunks');
  const files = (function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(path.join(dir, entry.name))
        : entry.name.endsWith('.js')
          ? [path.join(dir, entry.name)]
          : [],
    );
  })(chunks);
  expect(files.length).toBeGreaterThan(0);
  const offer = files.filter((file) =>
    readFileSync(file, 'utf8').includes('Pro is coming soon to buy.'),
  );
  expect(offer.length).toBeGreaterThan(0);
  // The price is ₦5,000 a month (12 Nov 2026, admin-settable), never typed into the page's code. Only the
  // offer's own chunks are read: elsewhere 500000 is the ₦5,000 tip preset (checked on a build: the two
  // offer chunks hold neither form of the price, so a match here is a hard-coded price). The
  // minifier writes number literals short: BigInt(500_000) ships as BigInt(5e5), and 250_000 as 25e4.
  for (const file of offer) {
    // The standard tip choices (lib/tip-amounts.ts) can be packed into the same file. They are tips, not
    // the price, so that exact list is left out; anything else still fails.
    const text = readFileSync(file, 'utf8').replaceAll(
      'presetsMinor:["200000","500000","1000000"]',
      '',
    );
    for (const price of ['5,000', '500000', '5e5', '2,500', '250000', '25e4'])
      expect(text, `${file}: ${price}`).not.toContain(price);
  }
});
