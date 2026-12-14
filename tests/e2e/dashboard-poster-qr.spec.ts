import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The poster My QR behind the dashboard_poster switch (plan 2026-12-13-dashboard-qr-fidelity):
// /dashboard/qr picks it on the server while the switch is on, and today's page otherwise.
// Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's QR specs expect today's page). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

const WEB_HOST = new URL(WEB_ORIGIN).host;

// jsQR is another package's dependency (resolved from there); sharp comes from the API's.
type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;
type Sharp = {
  resize(w: number, h: number): Sharp;
  flatten(o: { background: string }): Sharp;
  extend(o: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    background: string;
  }): Sharp;
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
  options?: { density: number },
) => Sharp;

/** What a phone would read from a screenshot of this element. */
async function scan(element: Locator): Promise<string | undefined> {
  const shot = await element.screenshot().catch(() => null);
  if (!shot) return undefined;
  const { data, info } = await sharp(shot)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

/** What a phone would read from the canvas's own pixels: not tilted, no grain over it. */
async function scanCanvas(canvas: Locator): Promise<string | undefined> {
  const url = await canvas
    .evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/png'))
    .catch(() => null);
  if (!url) return undefined;
  const { data, info } = await sharp(
    Buffer.from(url.split(',')[1] ?? '', 'base64'),
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

/** What a phone would read from the paper card's code: its own vector, flat, on its white box. */
async function scanCard(page: Page): Promise<string | undefined> {
  const svg = await page
    .locator('.dpq .dpq-card .dpq-qrbox svg')
    .evaluate((el) => el.outerHTML)
    .catch(() => null);
  if (!svg) return undefined;
  const { data, info } = await sharp(Buffer.from(svg), { density: 300 })
    .resize(400, 400)
    .extend({ top: 16, bottom: 16, left: 16, right: 16, background: '#fff' })
    .flatten({ background: '#fff' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

/** The colour of one pixel of a canvas, as "r,g,b". */
const pixelOf = (canvas: Locator, x: number, y: number) =>
  canvas.evaluate(
    (c, [px, py]) => {
      const d = (c as HTMLCanvasElement)
        .getContext('2d')
        ?.getImageData(px as number, py as number, 1, 1).data;
      return d ? `${d[0]},${d[1]},${d[2]}` : '';
    },
    [x, y],
  );

/** Makes a campaign through Campaign Studio (Free pages may have one running). */
async function newCampaign(page: Page, name: string, ending: string) {
  await page.goto('/dashboard/campaigns/new');
  const main = page.getByRole('main');
  await main.getByLabel('Name').fill(name);
  // Exact: the poster Campaigns page (#460) also has a "Copy link for your page" button.
  await main.getByLabel('Link', { exact: true }).fill(ending);
  await main.getByRole('button', { name: 'Create campaign' }).click();
  // Today's Campaign Studio opens the new campaign's page; the poster New campaign sheet (#460)
  // closes back to the list, whose row links to that page.
  await page.waitForURL(/\/dashboard\/campaigns(\/[0-9a-f-]{36})?$/);
  if (page.url().endsWith('/dashboard/campaigns')) {
    await page
      .getByTestId('campaign-row')
      .filter({ hasText: name })
      .getByRole('link', { name: `QR code for ${name}` })
      .click();
    await page.waitForURL(/\/dashboard\/campaigns\/[0-9a-f-]{36}$/);
  }
}

/** The events stream is answered with 204, so no request is held open on the lane. */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

// Set up before any page opens, so a stream opened right after sign-up is answered too.
test.beforeEach(async ({ page }) => {
  await quietEvents(page);
});

test("@alone with the switch off, My QR is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/qr');
  await expect(
    page.getByRole('heading', { level: 1, name: 'My QR code' }),
  ).toBeVisible();
  await expect(page.locator('.dpq')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Purple/ })).toBeChecked();
  await expect(
    page.getByRole('button', { name: 'Show full screen' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Print card' })).toBeVisible();
});

test("@alone with the switch off, a look saved from the poster does not change today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await sql(
    `UPDATE profiles SET qr_code_colour = 'purple', qr_card_colour = 'black', qr_show_handle = false
      WHERE handle_lower = $1`,
    [handle],
  );
  await page.goto('/dashboard/qr');
  await expect(page.locator('.dpq')).toHaveCount(0);
  const canvas = page.locator('canvas.qr-preview');
  await expect.poll(() => pixelOf(canvas, 4, 4)).toBe('122,50,249');
  await expect(page.getByLabel('Which link?')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'SVG for print' })).toHaveCount(
    0,
  );
  await page.goto('/dashboard/qr/print?size=tent');
  await expect(page.locator('.print-size')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's page again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the lilac My QR', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await expect(page.locator('main.dps[data-scene="lilac"]')).toBeVisible();
    await expect(page.locator('.dpq')).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'My QR' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  // PR #486 review (14 Dec 2026): My QR showed no "+ Sticker". The closed full-screen view is a
  // hidden role="dialog" aria-modal element, and it counted as an open dialog.
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ])
    test(`@alone stickers: + Sticker shows on My QR at ${size.width}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(size);
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard/qr');
      await expect(page.locator('.dpq')).toBeVisible();
      await expect(
        page.getByRole('button', { name: '+ Sticker' }),
      ).toBeVisible();
    });

  test('@alone head: heading, sentence and tape name the handle', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    const poster = page.locator('.dpq');
    await expect(
      poster.getByRole('heading', { level: 1, name: 'Your QR code.' }),
    ).toBeVisible();
    await expect(poster.getByTestId('qr-sentence')).toHaveText(
      `Anyone who scans it lands on @${handle}, with no app.`,
    );
    await expect(poster.locator('.dp-tape').first()).toContainText(
      'Scan to tip',
    );
    await expect(poster.locator('.dp-tape').first()).toContainText(
      `@${handle}`,
    );
  });

  test('@alone the code leads to the same address as today’s page', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await expect(page.locator('.dpq-link')).toHaveText(
      `${WEB_HOST}/@${handle}`,
    );
    // The exact address, read from the card's own vector (the card on the page is tilted, with grain).
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    await expect(page.locator('.dpq .dpq-card .dpq-qrbox')).toBeVisible();
  });

  test('@alone the card is the reference’s paper card: white, lettered, the code in its white box', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    const card = page.getByTestId('qr-card');
    // White paper with the clip (.dp-paper), never the Purple style's purple frame.
    await expect(card).toHaveClass(/dp-paper/);
    await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(card.locator('.dpq-scan')).toHaveText('Scan to tip');
    await expect(card.locator('.dpq-scan')).toHaveCSS(
      'text-transform',
      'uppercase',
    );
    await expect(card.locator('.dpq-h')).toHaveText(`@${handle}`);
    await expect(card.locator('.dpq-u')).toHaveText(`${WEB_HOST}/@${handle}`);
    // The default Purple style is the reference Rounded: purple rounded corners and the heart mark.
    const svg = card.locator('.dpq-qrbox svg');
    await expect(svg.locator('rect[rx="2"][stroke="#7a32f9"]')).toHaveCount(3);
    await expect(svg.locator('rect[rx="1.8"][fill="#7a32f9"]')).toHaveCount(1);
    await expect(
      page
        .getByRole('group', { name: 'Code colours' })
        .getByRole('button', { name: 'Black with purple corners' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('button', { name: 'White card' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // The heart sticker overlaps the card's top-right corner.
    const sticker = await page
      .locator('.dpq-stage .dp-stk')
      .first()
      .boundingBox();
    const box = await card.boundingBox();
    expect(sticker && box).toBeTruthy();
    if (sticker && box) {
      expect(sticker.x + sticker.width).toBeGreaterThan(box.x + box.width - 10);
      expect(sticker.y).toBeLessThan(box.y + 20);
    }
  });

  test('@alone styles: a free style saves and is still chosen after a reload', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    const styles = page.getByRole('group', { name: 'QR style' });
    await expect(
      styles.getByRole('button', { name: 'Purple' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await styles.getByRole('button', { name: 'Night' }).click();
    await expect(page.getByTestId('qr-status')).toHaveText('Style saved');
    await expect(styles.getByRole('button', { name: 'Night' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.reload();
    await expect(
      page.getByRole('group', { name: 'QR style' }).getByRole('button', {
        name: 'Night',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('@alone styles: a Pro design is a preview on a Free page, and a free style brings focus back', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    const styles = page.getByRole('group', { name: 'QR style' });
    await expect(page.locator('.dpq-lock')).toContainText('More styles on Pro');
    await styles.getByRole('button', { name: 'Heart modules (Pro)' }).click();
    await expect(page.getByTestId('qr-status')).toContainText(
      'is a Pro design',
    );
    await expect(
      page.getByRole('link', { name: 'Upgrade to use this design' }),
    ).toBeVisible();
    for (const name of ['Show full screen', 'Share image', 'Download image'])
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    await page
      .getByRole('button', { name: 'Use a free style instead' })
      .click();
    await expect(
      page.getByRole('link', { name: 'Upgrade to use this design' }),
    ).toHaveCount(0);
    await expect(styles.getByRole('button', { name: 'Purple' })).toBeFocused();
    // Nothing was saved.
    await page.reload();
    await expect(
      page
        .getByRole('group', { name: 'QR style' })
        .getByRole('button', { name: 'Purple' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  test('@alone Show full screen opens the code full screen and Close ends it', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await page.getByRole('button', { name: 'Show full screen' }).click();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.fullscreenElement?.classList.contains('dpq-full'),
        ),
      )
      .toBe(true);
    await expect(page.locator('.dpq-full small')).toHaveText(
      'Tap anywhere to close',
    );
    const dialog = page.getByRole('dialog', { name: 'Scan to tip' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.locator('.dpq-full-close').click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement === null))
      .toBe(true);
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Show full screen' }),
    ).toBeFocused();
  });

  test('@alone Print card opens the sheet with the card, and a way to the print page', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    // The card is drawn once the page's font has loaded: print a copy of the drawn card.
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    const opener = page.getByRole('button', { name: 'Print card' });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Print card' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('The dashed line is where to cut.');
    await expect
      .poll(() => scan(dialog.getByTestId('qr-tent').locator('img')))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    // Escape closes it and focus goes back to the button that opened it.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await dialog.getByRole('link', { name: 'Open the print page' }).click();
    await page.waitForURL(/\/dashboard\/qr\/print$/);
    await expect(
      page.getByRole('heading', { name: 'Print your card' }),
    ).toBeVisible();
  });

  test('@alone Copy link copies the page link and says so', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('qr-status')).toHaveText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${WEB_ORIGIN}/@${handle}`,
    );
  });

  test('@alone no payment provider is named on the screen', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await expect(page.locator('.dpq')).toBeVisible();
    const text = (await page.locator('.dpq').innerText()).toLowerCase();
    for (const name of ['paystack', 'flutterwave', 'stripe', 'monnify'])
      expect(text).not.toContain(name);
  });

  test('@alone which link: the code, the label, the copied link and the print sheet follow the pick', async ({
    page,
    context,
  }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { handle } = await signUpRecipient(page, testInfo);
    const ending = `w${testInfo.workerIndex}${Date.now().toString(36)}`;
    await newCampaign(page, 'Front window', ending);
    await page.goto('/dashboard/qr');
    const which = page.getByLabel('Which link?');
    await expect(which.locator('option')).toHaveText([
      'Your page link',
      'Front window',
    ]);
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    await which.selectOption({ label: 'Front window' });
    await expect(page.locator('.dpq-link')).toHaveText(
      `${WEB_HOST}/@${handle}/${ending}`,
    );
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}/${ending}?src=qr`);
    await page.getByRole('button', { name: 'Copy link' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `${WEB_ORIGIN}/@${handle}/${ending}`,
    );
    await page.getByRole('button', { name: 'Print card' }).click();
    const dialog = page.getByRole('dialog', { name: 'Print card' });
    await expect
      .poll(() => scan(dialog.getByTestId('qr-tent').locator('img')))
      .toBe(`${WEB_ORIGIN}/@${handle}/${ending}?src=qr`);
    await expect(
      dialog.getByRole('link', { name: 'Open the print page' }),
    ).toHaveAttribute('href', `/dashboard/qr/print?c=${ending}`);
    await dialog.getByRole('link', { name: 'Open the print page' }).click();
    await page.waitForURL(/\/dashboard\/qr\/print\?c=/);
    await expect(page.locator('canvas.print-card__canvas')).toBeVisible();
    await expect
      .poll(() => scanCanvas(page.locator('canvas.print-card__canvas')))
      .toBe(`${WEB_ORIGIN}/@${handle}/${ending}?src=qr`);
  });

  test('@alone which link: a campaign ending "page" is its own link, and a stale print link falls back to the page', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await newCampaign(page, 'The page', 'page');
    await page.goto('/dashboard/qr');
    await page.getByLabel('Which link?').selectOption({ label: 'The page' });
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}/page?src=qr`);
    await page.goto('/dashboard/qr/print?c=page');
    await expect
      .poll(() => scanCanvas(page.locator('canvas.print-card__canvas')))
      .toBe(`${WEB_ORIGIN}/@${handle}/page?src=qr`);
    // An ending that is not a running campaign prints the page's own link.
    await page.goto('/dashboard/qr/print?c=gone');
    await expect
      .poll(() => scanCanvas(page.locator('canvas.print-card__canvas')))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
  });

  test('@alone which link: a Pro design asks the server for that campaign’s code', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(`UPDATE profiles SET plan = 'pro' WHERE handle_lower = $1`, [
      handle,
    ]);
    const ending = `p${testInfo.workerIndex}${Date.now().toString(36)}`;
    await newCampaign(page, 'Pro window', ending);
    await page.goto('/dashboard/qr');
    await page
      .getByRole('group', { name: 'QR style' })
      .getByRole('button', { name: 'Heart modules' })
      .click();
    await expect(page.getByTestId('qr-status')).toHaveText('Style saved');
    const asked = page.waitForRequest(
      (r) =>
        r.url().includes('/v1/me/qr-art/heart.png') &&
        r.url().includes(`campaign=${ending}`),
    );
    await page.getByLabel('Which link?').selectOption({ label: 'Pro window' });
    await asked;
    await expect(
      page.locator('.dpq-plate img.dpq-image').last(),
    ).toHaveAttribute('alt', /QR code for .*Heart modules design/);
  });

  test('@alone which link: a stopped campaign stays, marked (stopped), and its code is still drawn', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(`UPDATE profiles SET plan = 'pro' WHERE handle_lower = $1`, [
      handle,
    ]);
    const ending = `s${testInfo.workerIndex}${Date.now().toString(36)}`;
    await newCampaign(page, 'Pop-up', ending);
    const main = page.getByRole('main');
    await main.getByRole('tab', { name: 'Results' }).click();
    await main.getByRole('button', { name: 'Stop this campaign' }).click();
    await expect(main.getByText(/^Stopped /)).toBeVisible();
    await page.goto('/dashboard/qr');
    const which = page.getByLabel('Which link?');
    await expect(which.locator('option')).toHaveText([
      'Your page link',
      'Pop-up (stopped)',
    ]);
    await which.selectOption({ label: 'Pop-up (stopped)' });
    await expect(page.locator('.dpq-link')).toHaveText(
      `${WEB_HOST}/@${handle}/${ending}`,
    );
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}/${ending}?src=qr`);
    // A Pro design for it is drawn too (the server checks it is this page's own campaign).
    const drawn = page.waitForResponse(
      (r) =>
        r.url().includes('/v1/me/qr-art/heart.png') &&
        r.url().includes(`campaign=${ending}`),
    );
    await page
      .getByRole('group', { name: 'QR style' })
      .getByRole('button', { name: 'Heart modules' })
      .click();
    expect((await drawn).status()).toBe(200);
    await expect(
      page.locator('.dpq-plate img.dpq-image').last(),
    ).toHaveAttribute('alt', /QR code for .*Heart modules design/);
    // The print page keeps it too.
    await page.goto(`/dashboard/qr/print?c=${ending}`);
    await expect(
      page.locator('.qr-format, canvas.print-card__canvas').first(),
    ).toBeVisible();
  });

  test('@alone Share image is the paper card as shown, and it reads the link', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    // No share sheet in the test browser: the picture downloads instead.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => false });
    });
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Share image' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`tipme-${handle}.png`);
    const png = (await import('node:fs')).readFileSync(await download.path());
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    ).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    // The white card of the reference (its top-left corner pixel, inside the rounded corner).
    const at = (x: number, y: number) =>
      [
        ...data.subarray(
          (y * info.width + x) * 4,
          (y * info.width + x) * 4 + 3,
        ),
      ].join(',');
    expect(at(40, 40)).toBe('255,255,255');
  });

  test('@alone Share image on the black card keeps four modules of white round the code, and reads', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(
      `UPDATE profiles SET qr_card_colour = 'black', qr_style = 'night' WHERE handle_lower = $1`,
      [handle],
    );
    await page.goto('/dashboard/qr');
    await expect(page.getByTestId('qr-card')).toHaveCSS(
      'background-color',
      'rgb(11, 11, 11)',
    );
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => false });
    });
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Share image' }).click();
    const png = (await import('node:fs')).readFileSync(
      await (await downloading).path(),
    );
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Read as it is, black paper right outside the white box.
    expect(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    ).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    const at = (x: number, y: number) =>
      [
        ...data.subarray(
          (y * info.width + x) * 4,
          (y * info.width + x) * 4 + 3,
        ),
      ].join(',');
    expect(at(30, 30)).toBe('11,11,11');
    // Along the middle row, from the black card inwards: the white runs at least four modules
    // before the first dark module (the left finder). One module is the code's width / (n + 8).
    const row = Math.round(info.height / 2);
    // From the black card to the first pure white pixel (the box's edge is anti-aliased).
    let x = 0;
    while (at(x, row) !== '255,255,255') x += 1;
    const whiteStart = x;
    while (at(x, row) === '255,255,255') x += 1;
    // At most this wide: version 2 (25 modules) is smaller than any code this link makes.
    const n = 25;
    const box = info.width - (2 * (22 * info.width)) / 320;
    const moduleMax = box / (n + 8);
    expect(x - whiteStart).toBeGreaterThanOrEqual(Math.floor(4 * moduleMax));
  });

  test('@alone colours: code colour, card colour and the lettering switch save and survive a reload', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    const card = page.getByTestId('qr-card');
    // The reference's default: a white card.
    await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.getByRole('button', { name: 'Black card' }).click();
    await expect(page.getByTestId('qr-status')).toHaveText('Card colour saved');
    await expect(card).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    await page
      .getByRole('group', { name: 'Code colours' })
      .getByRole('button', { name: 'Purple', exact: true })
      .click();
    await expect(page.getByTestId('qr-status')).toHaveText('Colour saved');
    await expect(
      card.locator('.dpq-qrbox svg path[fill="#7a32f9"]').first(),
    ).toBeAttached();
    // Whatever the colours, the code still reads the page's link.
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    const letters = page.getByRole('switch', {
      name: 'Show “Scan to tip” and my handle',
    });
    await expect(letters).toHaveAttribute('aria-checked', 'true');
    await letters.click();
    await expect(page.getByTestId('qr-status')).toHaveText(
      'Name and link hidden on the card',
    );
    await expect(letters).toHaveAttribute('aria-checked', 'false');
    await expect(card.locator('.dpq-scan')).toHaveCount(0);
    await expect(card.locator('.dpq-h')).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole('button', { name: 'Black card' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page
        .getByRole('group', { name: 'Code colours' })
        .getByRole('button', { name: 'Purple', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('switch', { name: 'Show “Scan to tip” and my handle' }),
    ).toHaveAttribute('aria-checked', 'false');
    await expect(card).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    // Saved on the server, not in this browser: the API itself answers with the look.
    const mine = await page.request.get(`${API_ORIGIN}/v1/me/profile`);
    expect(mine.ok()).toBe(true);
    const { data } = (await mine.json()) as {
      data: {
        qrCodeColour: string | null;
        qrCardColour: string | null;
        qrShowHandle: boolean;
      };
    };
    expect([data.qrCodeColour, data.qrCardColour, data.qrShowHandle]).toEqual([
      'purple',
      'black',
      false,
    ]);
  });

  test('@alone colours: a code colour recolours a Pro design on the card and in its download', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(
      `UPDATE profiles SET plan = 'pro', qr_style = 'jewel' WHERE handle_lower = $1`,
      [handle],
    );
    await page.goto('/dashboard/qr');
    const image = page.locator('.dpq-qrbox img.dpq-image').last();
    await expect(image).toHaveAttribute('alt', /Jewel design/);
    const colours = page.getByRole('group', { name: 'Code colours' });
    // Nothing chosen: the design keeps its own colours, no swatch pressed.
    for (const name of ['Black with purple corners', 'Purple', 'All black'])
      await expect(
        colours.getByRole('button', { name, exact: true }),
      ).toHaveAttribute('aria-pressed', 'false');
    const drawn = page.waitForResponse(
      (r) =>
        r.url().includes('/v1/me/qr-art/jewel.png') &&
        r.url().includes('colour=purple'),
    );
    await colours.getByRole('button', { name: 'Purple', exact: true }).click();
    const response = await drawn;
    expect(response.status()).toBe(200);
    // The page has read that body already: ask again for the same picture, with the same cookies.
    const again = await page.request.get(response.url());
    expect(again.ok()).toBe(true);
    const { data, info } = await sharp(await again.body())
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    ).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    // Its modules are now TipMe purple (Jewel's own are four dark jewel tones).
    let purple = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        Math.abs(data[i]! - 122) < 20 &&
        Math.abs(data[i + 1]! - 50) < 20 &&
        Math.abs(data[i + 2]! - 249) < 20
      )
        purple += 1;
    expect(purple).toBeGreaterThan((info.width * info.height) / 10);
    await expect(page.getByTestId('qr-status')).toHaveText('Colour saved');
    // The download carries the colour too.
    const asked = page.waitForRequest(
      (r) =>
        r.url().includes('/v1/me/qr-art/jewel.png') &&
        r.url().includes('size=1400') &&
        r.url().includes('colour=purple'),
    );
    await page.getByRole('button', { name: 'Download image' }).click();
    await asked;
  });

  test('@alone a Pro design sits in the same paper card: card colour and lettering still apply', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await page
      .getByRole('group', { name: 'QR style' })
      .getByRole('button', { name: 'Heart modules (Pro)' })
      .click();
    const card = page.getByTestId('qr-card');
    await expect(card.locator('.dpq-qrbox img.dpq-image').last()).toBeVisible();
    await expect(card.locator('.dpq-scan')).toHaveText('Scan to tip');
    await expect(
      page.getByRole('button', { name: 'Black card' }),
    ).toBeEnabled();
    await expect(
      page.getByRole('switch', { name: 'Show “Scan to tip” and my handle' }),
    ).toBeEnabled();
    // No vector for a design.
    await expect(
      page.getByRole('button', { name: 'SVG for print' }),
    ).toHaveCount(0);
  });

  test('@alone SVG for print downloads the code as a vector that still reads the link', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await expect
      .poll(() => scanCard(page))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'SVG for print' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(`tipme-${handle}-qr.svg`);
    const path = await download.path();
    const svg = (await import('node:fs')).readFileSync(path, 'utf8');
    expect(svg).toMatch(/^<svg [^>]*viewBox=/);
    const { data, info } = await sharp(Buffer.from(svg))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(
      jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data,
    ).toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
  });

  test('@alone print sizes: A6 stays the default, and Table tent and Sticker are extra', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/qr');
    await page.getByRole('button', { name: 'Print card' }).click();
    const dialog = page.getByRole('dialog', { name: 'Print card' });
    const sizes = dialog.getByRole('group', { name: 'Size' });
    await expect(sizes.getByRole('button')).toHaveText([
      'A6',
      'Table tent',
      'Sticker',
    ]);
    await expect(sizes.getByRole('button', { name: 'A6' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const open = dialog.getByRole('link', { name: 'Open the print page' });
    await expect(open).toHaveAttribute('href', '/dashboard/qr/print');
    await sizes.getByRole('button', { name: 'Table tent' }).click();
    await expect(open).toHaveAttribute('href', '/dashboard/qr/print?size=tent');
    await open.click();
    await page.waitForURL(/\/dashboard\/qr\/print\?size=tent$/);
    await expect(page.locator('.print-size--tent canvas')).toBeVisible();
    await page.goto('/dashboard/qr');
    await page.getByRole('button', { name: 'Print card' }).click();
    await dialog
      .getByRole('group', { name: 'Size' })
      .getByRole('button', { name: 'Sticker' })
      .click();
    await dialog.getByRole('link', { name: 'Open the print page' }).click();
    await page.waitForURL(/\/dashboard\/qr\/print\?size=sticker$/);
    await expect(page.locator('.print-size--sticker canvas')).toBeVisible();
    // Today's address is unchanged: A6 and no size box.
    await page.goto('/dashboard/qr/print');
    await expect(page.locator('canvas.print-card__canvas')).toBeVisible();
    await expect(page.locator('.print-size')).toHaveCount(0);
  });

  test('@alone a Pro design prints as a table tent or a sticker from the sheet', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(
      `UPDATE profiles SET plan = 'pro', qr_style = 'heart' WHERE handle_lower = $1`,
      [handle],
    );
    await page.goto('/dashboard/qr/print?size=tent');
    await expect(page.locator('.qr-format--tent')).toBeVisible();
    await expect(page.getByRole('radio', { name: /Table tent/ })).toBeChecked();
    await page.goto('/dashboard/qr/print?size=sticker');
    await expect(page.locator('.qr-format--sticker')).toBeVisible();
    // Today's page lists its eight formats and no tent.
    await page.goto('/dashboard/qr/print');
    await expect(page.getByRole('radio', { name: /Table tent/ })).toHaveCount(
      0,
    );
    await expect(page.locator('.qr-format--counter')).toBeVisible();
  });

  test.describe('in the dark theme', () => {
    test.use({ colorScheme: 'dark' });
    test('@alone dark: the lilac scene and the card stay as the reference', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard/qr');
      const frame = page.locator('main.dps');
      await expect(frame).toHaveAttribute('data-scene', 'lilac');
      await expect(frame).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('.dpq .dpq-card-controls')).toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)',
      );
      await expect(page.locator('.dpq .dpq-stylebtn').first()).toHaveCSS(
        'background-color',
        'rgb(244, 242, 238)',
      );
    });
  });
});
