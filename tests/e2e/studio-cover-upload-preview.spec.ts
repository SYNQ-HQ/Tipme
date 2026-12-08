import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The editor preview's cover (spec 2026-12-07-studio-cover-upload §4.4, Preview; plan Task 4).
// The preview draws the cover Publish would show: a draft photo from the owner's own route, the
// live photo from the public route while the page is live, else from the owner's. A real file
// input lies over the preview's cover box ("Change cover photo"): the photo chosen there opens
// the Style tab's picker on its framing step, and saving keeps it a draft until Publish. The
// chooser is a real one, opened by the tap itself (iPhone Safari opens none for a message).

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };
const CHANGE = 'Change cover photo';

test.describe.configure({ timeout: 120_000 });

type MakeImage = (options: {
  create: {
    width: number;
    height: number;
    channels: 3;
    background: { r: number; g: number; b: number };
  };
}) => { jpeg(): { toBuffer(): Promise<Buffer> } };
const sharp = createRequire(resolve('apps/api/package.json'))(
  'sharp',
) as MakeImage;

const picture = (r = 58) =>
  sharp({
    create: {
      width: 1600,
      height: 1200,
      channels: 3,
      background: { r, g: 98, b: 160 },
    },
  })
    .jpeg()
    .toBuffer();

async function savedStudio(page: Page) {
  const mine = await page.request.get(`${API_ORIGIN}/v1/me/studio`);
  expect(mine.status()).toBe(200);
  return (await mine.json()).data;
}

async function saveDraft(page: Page, draft: Record<string, unknown>) {
  const mine = await savedStudio(page);
  const saved = await page.request.put(`${API_ORIGIN}/v1/me/studio/draft`, {
    headers,
    data: { rev: mine.rev, draft: { ...mine.draft, ...draft } },
  });
  expect(saved.status(), await saved.text()).toBe(200);
}

/** A new person on Pro with a live cover photo (uploaded in Settings) and a Stage draft. */
async function proWithCover(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  {
    live,
    cover = 'yours',
    framed = false,
  }: { live: boolean; cover?: string; framed?: boolean },
) {
  const who = await signUpRecipient(page, testInfo, { live });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  // Framed: the "On phones" region is the picture's middle 0.6 (960×1200 of 1600×1200).
  const query = framed
    ? '?frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1'
    : '';
  const sent = await page.request.put(`${API_ORIGIN}/v1/me/cover${query}`, {
    headers: { ...headers, 'content-type': 'image/jpeg' },
    data: await picture(),
  });
  expect(sent.status(), await sent.text()).toBe(200);
  await saveDraft(page, { style: 'stage', cover });
  return who;
}

async function openEditor(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
}

/** A tap on a touch device (the local iPhone WebKit run), a click elsewhere. */
const press = (target: Locator, touch: boolean) =>
  touch ? target.tap() : target.click();
const touchOf = (testInfo: { project: { use: { hasTouch?: boolean } } }) =>
  Boolean(testInfo.project.use.hasTouch);

const preview = (page: Page) =>
  page.frameLocator('iframe[title="Preview of your page"]');

/** The preview's cover photo, once its file has loaded: its address. */
async function previewPhoto(page: Page) {
  const photo = preview(page).locator('img.studio-cover__photo');
  await expect
    .poll(
      () =>
        photo.evaluate((img: HTMLImageElement) =>
          img.complete && img.naturalWidth > 0 ? img.currentSrc : '',
        ),
      { timeout: 20_000 },
    )
    .not.toBe('');
  return photo.evaluate((img: HTMLImageElement) => img.currentSrc);
}

test('a page that isn’t live: the phone preview draws the person’s own phone framing from their versioned files', async ({
  page,
}, testInfo) => {
  await proWithCover(page, testInfo, { live: false, framed: true });
  const { cover } = (
    await (await page.request.get(`${API_ORIGIN}/v1/me/profile`)).json()
  ).data;
  const version = /\/(\d+)\.webp$/.exec(cover.path)?.[1];
  expect(version).toBeTruthy();
  expect(cover.tall?.length).toBeGreaterThan(0);
  await openEditor(page);
  // The phone preview (390 wide) of a photo-led style: the tall crops, from the owner's route.
  const at = `${API_ORIGIN}/v1/me/cover/${version}`;
  const source = preview(page).locator('picture source');
  await expect(source).toHaveAttribute(
    'srcset',
    new RegExp(`^${at}/tall-\\d+ \\d+w`),
  );
  expect(await previewPhoto(page)).toMatch(new RegExp(`^${at}/tall-\\d+$`));
});

// Desktop, and a phone (@mobile, 360 wide: the preview is the Style tab's small one).
for (const tag of ['', ' @mobile'])
  test(`a photo chosen on the preview’s cover opens the framing step in the Style tab; saved, the preview shows the draft and the public page doesn’t${tag}`, async ({
    page,
    browser,
  }, testInfo) => {
    const who = await proWithCover(page, testInfo, { live: true });
    const mine = await savedStudio(page);
    const published = await page.request.post(
      `${API_ORIGIN}/v1/me/studio/publish`,
      { headers, data: { rev: mine.rev } },
    );
    expect(published.status(), await published.text()).toBe(200);
    const live = async () => {
      const context = await browser.newContext();
      const visitor = await context.newPage();
      await visitor.goto(`/@${who.handle}`);
      const photo = visitor.locator('img.studio-cover__photo');
      await expect(photo).toBeVisible({ timeout: 20_000 });
      const src = await photo.getAttribute('src');
      // The public page never holds the preview's input.
      await expect(visitor.getByLabel(CHANGE)).toHaveCount(0);
      await context.close();
      return src;
    };
    const before = await live();
    expect(before).toMatch(/\/v1\/covers\//);

    await saveDraft(page, { cover: 'gradient' });
    await openEditor(page);
    // On Gradient, from the Blocks tab on a desktop (a phone shows its small preview on the Style
    // tab only): the photo chosen on the preview's cover brings back the Style tab with Your cover,
    // on the framing step.
    const touch = touchOf(testInfo);
    if ((page.viewportSize()?.width ?? 0) >= 1024)
      await page.getByRole('tab', { name: /^Blocks/ }).click();
    const input = preview(page).getByLabel(CHANGE);
    await expect(input).toHaveAttribute('type', 'file');
    const chooser = page.waitForEvent('filechooser');
    await press(input, touch);
    await (
      await chooser
    ).setFiles({
      name: 'new-cover.jpg',
      mimeType: 'image/jpeg',
      buffer: await picture(200),
    });
    await expect(page.getByRole('tab', { name: /^Style/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(
      page
        .getByRole('radiogroup', { name: 'Cover', exact: true })
        .getByRole('radio', { name: 'Your cover', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    const frame = page.getByRole('application', {
      name: 'Cover position, wide',
    });
    await expect(frame).toBeFocused();
    // While the picker positions this photo, the preview offers no input (a file would be lost).
    await expect(preview(page).getByLabel(CHANGE)).toHaveCount(0);
    await press(page.getByRole('button', { name: 'Save', exact: true }), touch);
    await expect(
      page.getByText('New cover · goes live when you publish.'),
    ).toBeVisible({ timeout: 30_000 });
    // Saved: the input is back.
    await expect(preview(page).getByLabel(CHANGE)).toHaveCount(1);
    const draft = (await savedStudio(page)).draftCover;
    expect(draft?.action).toBe('replace');
    // The preview draws the draft from the owner's own route; the public page is unchanged.
    await expect
      .poll(() => previewPhoto(page), { timeout: 20_000 })
      .toMatch(
        new RegExp(
          `/v1/me/studio-cover/${draft.version}/(wide-\\d+|tall-\\d+|band)$`,
        ),
      );
    expect(await live()).toBe(before);
  });

test('keyboard: the preview’s cover input is reachable by Tab and shows its focus ring', async ({
  page,
}, testInfo) => {
  await proWithCover(page, testInfo, { live: false });
  await openEditor(page);
  const input = preview(page).getByLabel(CHANGE);
  await expect(input).toHaveCount(1);
  // From the bar's Publish button, Tab reaches the input inside the frame.
  await page.getByRole('button', { name: 'Publish' }).focus();
  let reached = false;
  for (let i = 0; i < 40 && !reached; i += 1) {
    await page.keyboard.press('Tab');
    reached = await input.evaluate((el) => el === document.activeElement);
  }
  expect(reached).toBe(true);
  await expect(input).toBeFocused();
  const ring = await input.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(ring.style).toBe('solid');
  expect(ring.width).toBeGreaterThan(0);
  // One Tab stop: the next Tab leaves the frame.
  await page.keyboard.press('Tab');
  expect(await input.evaluate((el) => el === document.activeElement)).toBe(
    false,
  );
  expect(
    await page.evaluate(() => document.activeElement?.tagName ?? ''),
  ).not.toBe('IFRAME');
});

test('"Show me" on the cover-photo notice opens the chooser within the press', async ({
  page,
}, testInfo) => {
  // Touch only (no CI project has touch): kept for the real-iPhone tap check before page_studio is on in prod.
  test.skip(!touchOf(testInfo), 'touch-only: see the real-iPhone check');
  const who = await signUpRecipient(page, testInfo, { live: false });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  // Your cover with no photo yet: Stage's cover-photo notice.
  await saveDraft(page, { style: 'stage', cover: 'yours' });
  await openEditor(page);
  const touch = touchOf(testInfo);
  await press(page.getByRole('tab', { name: /^Check/ }), touch);
  const chooser = page.waitForEvent('filechooser', { timeout: 5_000 });
  await press(
    page.getByRole('button', { name: 'Show me where to add a cover photo' }),
    touch,
  );
  await chooser;
  await expect(page.getByRole('tab', { name: /^Style/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('the Style tab’s own Upload button opens the chooser', async ({
  page,
}, testInfo) => {
  // Touch only (no CI project has touch): kept for the real-iPhone tap check before page_studio is on in prod.
  test.skip(!touchOf(testInfo), 'touch-only: see the real-iPhone check');
  const who = await signUpRecipient(page, testInfo, { live: false });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  await saveDraft(page, { style: 'stage', cover: 'yours' });
  await openEditor(page);
  const chooser = page.waitForEvent('filechooser', { timeout: 5_000 });
  await press(
    page.getByRole('button', { name: 'Upload a cover' }),
    touchOf(testInfo),
  );
  await chooser;
});
