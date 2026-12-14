import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { setPosterSwitch } from './poster-switch';
import { WEB_ORIGIN } from './stack';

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
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};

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
    // The exact address, read from the canvas itself (the card on the page is tilted, with grain).
    const canvas = page.locator('.dpq canvas.dpq-canvas');
    await expect
      .poll(() => scanCanvas(canvas))
      .toBe(`${WEB_ORIGIN}/@${handle}?src=qr`);
    // A looser smoke check on the card as it hangs: the code is there to see.
    await expect(canvas).toBeVisible();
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
      .poll(() => scanCanvas(page.locator('.dpq canvas.dpq-canvas')))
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
