import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// The redesigned My QR behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures.

// jsQR is another package's dependency (resolved from there); sharp comes from the API's.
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

/** What a phone reads from a picture, its size, and its corner's colour. */
async function look(png: Buffer) {
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    size: [info.width, info.height],
    corner: [...data.subarray(0, 3)],
    reads: jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
  };
}

async function person(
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
  await redesignOn(page);
  return { handle, id: row.id };
}

const theCard = (page: Page) =>
  page.getByRole('region', { name: 'Your code', exact: true });

async function savePicture(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save picture' }).click(),
  ]);
  return {
    name: file.suggestedFilename(),
    ...(await look(await readFile(await file.path()))),
  };
}

test('the code opens the page; a campaign’s opens its own link; both save as one square picture @mobile', async ({
  page,
}, testInfo) => {
  const { handle, id } = await person(page, testInfo);
  await sql(
    `INSERT INTO campaigns (id, profile_id, name, slug) VALUES ($1, $2, 'Salon mirror', 'mirror')`,
    [randomUUID(), id],
  );
  await page.goto('/dashboard/qr');
  await expect(page.locator('main.dr')).toBeVisible();
  const code = theCard(page).getByRole('img', { name: /^QR code for/ });
  await expect(code).toBeVisible();
  await expect
    .poll(async () => (await look(await code.screenshot())).reads)
    .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
  expect(await savePicture(page)).toEqual({
    name: `tipme-${handle}-qr.png`,
    size: [1600, 1600],
    corner: [255, 255, 255],
    reads: `${WEB_ORIGIN}/@${handle}?src=qr`,
  });
  await expect(page.getByText('Picture saved')).toBeVisible();

  // From Campaigns, its QR opens here on that campaign.
  await page.goto('/dashboard/campaigns');
  await page.getByRole('link', { name: 'QR code for Salon mirror' }).click();
  await expect(page.getByLabel('Which link?')).toHaveValue('mirror');
  await expect(theCard(page)).toContainText(`/@${handle}/mirror`);
  const picture = await savePicture(page);
  expect(picture.name).toBe(`tipme-${handle}-mirror-qr.png`);
  expect(picture.reads).toBe(`${WEB_ORIGIN}/@${handle}/mirror?src=qr`);
  await expect(
    theCard(page).getByRole('link', { name: 'Print' }),
  ).toHaveAttribute('href', '/dashboard/qr/print?c=mirror');

  const open = page.getByRole('button', { name: 'Show full screen' });
  await open.click();
  const full = page.getByRole('dialog', { name: 'Your QR code, full screen' });
  await expect(full.getByRole('button', { name: 'Close' })).toBeFocused();
  await expect(full).toContainText(`@${handle}`);
  await full.getByRole('button', { name: 'Close' }).click();
  await expect(full).toBeHidden();
  await expect(open).toBeFocused();
});

test('a look saves as it is tapped; the card is black in the dark look until a colour is picked', async ({
  page,
}, testInfo) => {
  const { handle } = await person(page, testInfo);
  await page.goto('/dashboard/help');
  await page.evaluate(() => localStorage.setItem('tm-dash-look', 'dark'));
  await page.goto('/dashboard/qr');
  const cards = page.getByRole('group', { name: 'Card colour' });
  await expect(cards.getByRole('button', { name: 'Black' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Only the card is black: the code is still dark on white, and still reads.
  const black = await savePicture(page);
  expect(black.corner).toEqual([11, 11, 11]);
  expect(black.reads).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);

  await page.getByRole('button', { name: 'Night', exact: true }).click();
  await expect(page.getByText('Style saved')).toBeVisible();
  await cards.getByRole('button', { name: 'White' }).click();
  await expect(page.getByText('Card colour saved')).toBeVisible();
  const words = page.getByRole('switch', { name: /my username/ });
  await words.click();
  await expect(page.getByText('Username hidden on the card')).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Night', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(words).toHaveAttribute('aria-checked', 'false');
  await expect(theCard(page).getByText('Scan to tip')).toBeHidden();
  expect((await savePicture(page)).corner).toEqual([255, 255, 255]);
});

test('on Free a Pro design is a preview that can’t be saved, and the way back keeps focus', async ({
  page,
}, testInfo) => {
  await person(page, testInfo);
  await page.goto('/dashboard/qr');
  await page
    .getByRole('group', { name: 'Patterns' })
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByText('It doesn’t open your page')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Upgrade to use it' }),
  ).toHaveAttribute('href', '/dashboard/pro');
  await expect(page.getByRole('button', { name: 'Save picture' })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Use a free style' }).click();
  await expect(
    page.getByRole('button', { name: 'Purple', exact: true }).first(),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Save picture' }),
  ).toBeEnabled();
});

// Owner, 27 Dec 2026: the styles scrolled the code away, so nobody could see what they picked.
test('on a computer the code stays in view while the styles scroll', async ({
  page,
}, testInfo) => {
  await person(page, testInfo);
  await page.goto('/dashboard/qr');
  const card = theCard(page);
  await expect(card.getByRole('img', { name: /^QR code for/ })).toBeVisible();
  for (const height of [900, 640]) {
    await page.setViewportSize({ width: 1280, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page
      .getByRole('group', { name: 'Cards' })
      .getByRole('button')
      .last()
      .scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    await expect(card).toBeInViewport({ ratio: 1 });
  }
});

test('on a phone a small code stays at the top while the styles scroll, and a tap goes back up', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await person(page, testInfo);
  await page.goto('/dashboard/qr');
  const card = theCard(page);
  await expect(card.getByRole('img', { name: /^QR code for/ })).toBeVisible();
  const pin = page.locator('.dr-qrpin');
  await expect(pin).toHaveCount(0);
  const night = page.getByRole('button', { name: 'Night', exact: true });
  const colours = page.getByRole('group', { name: 'Card colour' });
  await colours.getByRole('button').last().scrollIntoViewIfNeeded();
  await expect(card.locator('.dr-square')).not.toBeInViewport();
  await expect(pin).toBeInViewport({ ratio: 1 });
  // It shows each style as it is picked, and what is being picked is never under it.
  await night.click();
  await expect(pin).toContainText('Night');
  await expect(pin.locator('svg')).toBeVisible();
  await night.focus();
  const [under, over] = [await pin.boundingBox(), await night.boundingBox()];
  expect(over!.y).toBeGreaterThanOrEqual(under!.y + under!.height);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0);
  await expectAccessible(page);
  await pin.click();
  await expect(card.locator('.dr-square')).toBeInViewport({ ratio: 1 });
  await expect(pin).toHaveCount(0);
  await expect(card).toBeFocused();
});

test('a design that won’t draw says sorry and draws when asked again; the mosaic asks for a photo', async ({
  page,
}, testInfo) => {
  const { handle } = await person(page, testInfo, 'pro');
  let fail = true;
  await page.route(/\/v1\/me\/qr-art\/[a-z]+\.png\?size=1024/, (route) =>
    fail ? route.abort() : route.continue(),
  );
  await page.goto('/dashboard/qr');
  await page
    .getByRole('group', { name: 'Patterns' })
    .getByRole('button')
    .first()
    .click();
  const card = theCard(page);
  await expect(card.getByRole('alert')).toContainText('That didn’t draw');
  // On a small phone too, the way out is wholly inside the card.
  await page.setViewportSize({ width: 320, height: 640 });
  const clipped = await card
    .locator('.dr-square')
    .evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  expect(clipped).toBe(false);
  await page.setViewportSize({ width: 1280, height: 860 });
  await expect(
    page.getByRole('button', { name: 'Save picture' }),
  ).toBeDisabled();
  fail = false;
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect(card.getByRole('img', { name: /design$/ })).toBeVisible();
  const picture = await savePicture(page);
  expect(picture.size).toEqual([1600, 1600]);
  expect(picture.reads).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);

  await page
    .getByRole('group', { name: 'Photo' })
    .getByRole('button')
    .first()
    .click();
  await expect(card.getByRole('alert')).toContainText('Which photo?');
  await expect(
    card.getByRole('link', { name: 'Add a page photo' }),
  ).toHaveAttribute('href', '/dashboard/settings#photo');
});

test('a campaign’s code never shows the page’s while it is being found, and says so if it can’t be', async ({
  page,
}, testInfo) => {
  const { id } = await person(page, testInfo);
  await sql(
    `INSERT INTO campaigns (id, profile_id, name, slug) VALUES ($1, $2, 'Salon mirror', 'mirror')`,
    [randomUUID(), id],
  );
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/v1\/me\/campaigns$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/dashboard/qr?c=mirror');
  const card = theCard(page);
  await expect(card.getByText('Finding that campaign')).toBeVisible();
  await expect(card.getByRole('img', { name: /^QR code for/ })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Save picture' }),
  ).toBeDisabled();
  answer();
  await expect(card.getByRole('img', { name: /mirror/ })).toBeVisible();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto('/dashboard/qr?c=long-gone');
  await expect(
    page.getByText(
      'We couldn’t find that campaign, so this code opens your page.',
    ),
  ).toBeVisible();
  await expect(card.getByRole('img', { name: /^QR code for/ })).toBeVisible();
});
