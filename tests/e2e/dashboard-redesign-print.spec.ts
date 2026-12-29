import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { PAPER, expectPrinted } from './printed-pages';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// The redesigned Print behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour and paper only: how it looks is checked by eye on the pull request's pictures.

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;
type Raw = { data: Buffer; info: { width: number; height: number } };
type Sharp = {
  ensureAlpha(): {
    raw(): { toBuffer(o: { resolveWithObject: true }): Promise<Raw> };
  };
};
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => Sharp;

async function person(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  style: 'purple' | 'heart' = 'purple',
) {
  const { handle } = await signUpRecipient(page, testInfo);
  const [row] = await sql<{ id: string }>(
    `UPDATE profiles SET plan = $2, qr_style = $3 WHERE handle_lower = $1 RETURNING id`,
    [handle, style === 'purple' ? 'free' : 'pro', style],
  );
  if (!row) throw new Error('no profile for the handle');
  await redesignOn(page);
  return { handle, id: row.id };
}

const paper = (page: Page) => page.locator('.dr-paper');

/** What a phone reads from the sheet as it goes to paper. */
async function readOnPaper(page: Page) {
  await page.emulateMedia({ media: 'print' });
  const shot = await paper(page).screenshot();
  await page.emulateMedia({ media: null });
  const { data, info } = await sharp(shot)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

const shape = (page: Page, name: string) =>
  page
    .getByRole('group', { name: 'Shape' })
    .getByRole('button', { name, exact: true });

test('a free style prints in three shapes, each alone on one page of its size', async ({
  page,
}, testInfo) => {
  const { handle } = await person(page, testInfo);
  await page.goto('/dashboard/qr/print');
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Shape' }).getByRole('button'),
  ).toHaveText(['Card', 'Table tent', 'Sticker']);
  await expect(paper(page)).toBeVisible();
  for (const [name, size, words] of [
    ['Card', PAPER.A6, 'A6, postcard size'],
    ['Table tent', PAPER.A6, 'A6, postcard size'],
    ['Sticker', PAPER.sticker, '80 mm across'],
  ] as const) {
    await shape(page, name).click();
    await expect(page.getByText(words)).toBeVisible();
    await expectPrinted(page, [size], name);
    expect(await readOnPaper(page), name).toBe(
      `${WEB_ORIGIN}/@${handle}?src=qr`,
    );
  }
  // Print asks the browser once; nothing but the sheet is on the paper.
  await page.evaluate(() => {
    const w = window as unknown as { printed: number };
    w.printed = 0;
    window.print = () => void (w.printed += 1);
  });
  await page.getByRole('button', { name: 'Print' }).click();
  expect(
    await page.evaluate(
      () => (window as unknown as { printed: number }).printed,
    ),
  ).toBe(1);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('a Pro design prints in nine shapes, each one page that still reads', async ({
  page,
}, testInfo) => {
  test.slow();
  const { handle } = await person(page, testInfo, 'heart');
  await page.goto('/dashboard/qr/print');
  await expect(paper(page)).toBeVisible();
  const names = [
    'Counter card',
    'Poster',
    'Round sticker',
    'Ticket',
    'Receipt slip',
    'Phone lock screen',
    'Business card',
    'Hang tag',
    'Table tent',
  ];
  await expect(
    page.getByRole('group', { name: 'Shape' }).getByRole('button'),
  ).toHaveText(names);
  for (const name of names) {
    await shape(page, name).click();
    await expectPrinted(
      page,
      [
        name === 'Round sticker'
          ? PAPER.sticker
          : name === 'Business card'
            ? PAPER.card
            : PAPER.A6,
      ],
      name,
    );
    expect(await readOnPaper(page), name).toBe(
      `${WEB_ORIGIN}/@${handle}?src=qr`,
    );
  }
});

test('the link’s size and campaign are used; one that isn’t there says so; the way back keeps it @mobile', async ({
  page,
}, testInfo) => {
  const { handle, id } = await person(page, testInfo);
  await sql(
    `INSERT INTO campaigns (id, profile_id, name, slug) VALUES ($1, $2, 'Salon mirror', 'mirror')`,
    [randomUUID(), id],
  );
  await page.goto('/dashboard/qr/print?size=tent&c=mirror');
  await expect(shape(page, 'Table tent')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(paper(page)).toContainText(`/@${handle}/mirror`);
  expect(await readOnPaper(page)).toBe(
    `${WEB_ORIGIN}/@${handle}/mirror?src=qr`,
  );
  await expect(
    page.getByRole('link', { name: 'Change the style' }),
  ).toHaveAttribute('href', '/dashboard/qr?c=mirror');

  await page.goto('/dashboard/qr/print?c=long-gone');
  await expect(
    page.getByText(
      'We couldn’t find that campaign, so this code opens your page.',
    ),
  ).toBeVisible();
  expect(await readOnPaper(page)).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
});

test('a design that won’t draw can’t be printed until it does; one that lost Pro never can', async ({
  page,
}, testInfo) => {
  await person(page, testInfo, 'heart');
  let fail = true;
  await page.route(/\/v1\/me\/qr-art\/[a-z]+\.png/, (route) =>
    fail ? route.abort() : route.continue(),
  );
  await page.goto('/dashboard/qr/print');
  await expect(page.locator('main.dr').getByRole('alert')).toContainText(
    'That didn’t draw',
  );
  const print = page.getByRole('button', { name: 'Print' });
  await expect(print).toBeDisabled();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(paper(page)).toBeVisible();
  await expect(print).toBeEnabled();

  // The page moved to Free after this screen loaded: the API draws a marked preview and says so.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(/\/v1\/me\/qr-art\/[a-z]+\.png/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'x-qr-preview': '1' },
    });
  });
  await page.reload();
  await expect(page.getByText('This design needs Pro')).toBeVisible();
  await expect(print).toHaveCount(0);
  await expect(paper(page)).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Pick a free style' }),
  ).toHaveAttribute('href', '/dashboard/qr');
});
