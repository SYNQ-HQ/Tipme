import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Phone cover framing (addendum 2026-11-27-studio-creator-professional, 28 Nov, A5 and A6; plan
// Task 7b). On Stage, Horizon, Creator and Professional with Your cover, an uploaded cover whose
// phone crop is the automatic one gets one button under the Style tab's cover picker, "Add a phone
// framing for a sharper cover", which opens the picker on its "On phones" frame (spec
// 2026-12-07-studio-cover-upload §4.4; it linked to Settings before Studio uploaded covers). A
// framed cover's public page serves its tall crop on a phone and the band on a desktop. The
// `page_studio` switch is on in the e2e stack.

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };
const NUDGE = 'Add a phone framing for a sharper cover';
/** The picker's own button, which shows with or without the nudge. */
const PICKER = 'Change cover';
const FRAMES = 'frames=1&wide=0,0.3214,1,0.3571&tall=0.2,0,0.6,1';

// Sign-up, uploads and publishing take a while on a busy machine.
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

/** A generated 1600×1200 picture: its 0.6-wide 4:5 region is 960×1200, so every tall width fits. */
const picture = () =>
  sharp({
    create: {
      width: 1600,
      height: 1200,
      channels: 3,
      background: { r: 58, g: 98, b: 160 },
    },
  })
    .jpeg()
    .toBuffer();

async function upload(page: Page, framed: boolean) {
  const sent = await page.request.put(
    `${API_ORIGIN}/v1/me/cover${framed ? `?${FRAMES}` : ''}`,
    {
      headers: { ...headers, 'content-type': 'image/jpeg' },
      data: await picture(),
    },
  );
  expect(sent.status(), await sent.text()).toBe(200);
  return (await sent.json()) as { meta?: { framed?: boolean } };
}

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

/** A new person on Pro, with an uploaded cover (framed or not) and a draft in `style`. */
async function proWithCover(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  { framed = false, style = 'stage', live = false } = {},
) {
  const who = await signUpRecipient(page, testInfo, { live });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  await upload(page, framed);
  await saveDraft(page, { style, cover: 'yours' });
  return who;
}

async function openEditor(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole('radiogroup', { name: 'Style', exact: true }),
  ).toBeVisible();
}

const choice = (page: Page, group: string, name: string) =>
  page
    .getByRole('radiogroup', { name: group, exact: true })
    .getByRole('radio', { name, exact: true });
const styleCard = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Style', exact: true })
    .getByRole('radio', { name: new RegExp(`^${name},`) });

test('a Stage page with an automatic crop shows "Add a phone framing for a sharper cover", which opens the picker on its "On phones" frame', async ({
  page,
}, testInfo) => {
  await proWithCover(page, testInfo);
  expect((await savedStudio(page)).coverFraming).toBe('automatic');
  await openEditor(page);
  const nudge = page.getByRole('button', { name: NUDGE, exact: true });
  await expect(nudge).toBeVisible();
  // No link in the Cover section (Settings is no longer the way), and the check does not list it.
  const section = page.locator('section', {
    has: page.getByRole('heading', { name: 'Cover', exact: true }),
  });
  await expect(section.getByRole('link')).toHaveCount(0);
  await page.getByRole('tab', { name: /^Check/ }).click();
  await expect(page.getByText(NUDGE)).toHaveCount(0);
  // The other three photo-led styles show it too.
  await page.getByRole('tab', { name: /^Style/ }).click();
  for (const name of ['Horizon', 'Creator', 'Professional']) {
    await styleCard(page, name).click();
    await expect(
      page.getByRole('button', { name: NUDGE, exact: true }),
      name,
    ).toBeVisible();
  }
  // Pressing it opens the file chooser; the picture chosen opens on the "On phones" frame.
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: NUDGE, exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: 'cover.jpg',
    mimeType: 'image/jpeg',
    buffer: await picture(),
  });
  await expect(
    page
      .getByRole('radiogroup', { name: 'Frame' })
      .getByRole('radio', { name: 'On phones' }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('application', { name: 'Cover position on phones' }),
  ).toBeFocused();
});

test('after a framed upload the nudge is gone without a reload', async ({
  page,
}, testInfo) => {
  await proWithCover(page, testInfo);
  await openEditor(page);
  await expect(page.getByRole('button', { name: NUDGE })).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __noReload: number }).__noReload = 1;
  });
  expect((await upload(page, true)).meta?.framed).toBe(true);
  // The live signal (profile.changed) reads the Studio's facts again.
  await expect(page.getByRole('button', { name: NUDGE })).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: PICKER })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { __noReload?: number }).__noReload,
    ),
  ).toBe(1);
});

test('no nudge on Clear, on a design cover, or on Plain', async ({
  page,
}, testInfo) => {
  await proWithCover(page, testInfo, { style: 'clear' });
  await openEditor(page);
  await expect(page.getByRole('button', { name: PICKER })).toBeVisible();
  await expect(page.getByRole('button', { name: NUDGE })).toHaveCount(0);
  // Stage on Plain or Gradient: the cover isn't drawn, so nothing to frame.
  await styleCard(page, 'Stage').click();
  await expect(page.getByRole('button', { name: NUDGE })).toBeVisible();
  for (const cover of ['Plain', 'Gradient']) {
    await choice(page, 'Cover', cover).click();
    await expect(page.getByRole('button', { name: NUDGE }), cover).toHaveCount(
      0,
    );
  }
  // A design cover in Settings (the photo removed): no uploaded cover, no nudge.
  const removed = await page.request.delete(`${API_ORIGIN}/v1/me/cover`, {
    headers,
  });
  expect(removed.status()).toBe(200);
  expect((await savedStudio(page)).coverFraming).toBeNull();
  await openEditor(page);
  await choice(page, 'Cover', 'Your cover').click();
  await expect(
    page.getByRole('button', { name: 'Upload a cover' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: NUDGE })).toHaveCount(0);
});

// Horizon too (fix round 1): its LCP check leaves it out (Chromium skips a full-viewport photo),
// and its media width is 572, not Stage's 451.
for (const [style, name] of [
  ['stage', 'Stage'],
  ['horizon', 'Horizon'],
] as const)
  test(`the public ${name} page fetches -tall-960 at 390 (DPR 3) and the band at 1440`, async ({
    page,
    browser,
  }, testInfo) => {
    const who = await proWithCover(page, testInfo, {
      framed: true,
      live: true,
      style,
    });
    const mine = await savedStudio(page);
    expect(mine.coverFraming).toBe('framed');
    const published = await page.request.post(
      `${API_ORIGIN}/v1/me/studio/publish`,
      { headers, data: { rev: mine.rev } },
    );
    expect(published.status(), await published.text()).toBe(200);
    const visit = async (options: {
      viewport: { width: number; height: number };
      deviceScaleFactor: number;
    }) => {
      const context = await browser.newContext(options);
      const visitor = await context.newPage();
      const covers: string[] = [];
      visitor.on('request', (request) => {
        if (/\/v1\/covers\//.test(request.url())) covers.push(request.url());
      });
      await expect(async () => {
        covers.length = 0;
        await visitor.goto(`/@${who.handle}`);
        await expect(
          visitor.locator(`.studio[data-style="${style}"]`),
        ).toBeVisible({
          timeout: 3000,
        });
      }).toPass({ timeout: 30_000 });
      const photo = visitor.locator('img.studio-cover__photo');
      await expect
        .poll(() => photo.evaluate((img: HTMLImageElement) => img.currentSrc))
        .not.toBe('');
      await expect
        .poll(() =>
          photo.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth,
          ),
        )
        .toBeGreaterThan(0);
      const current = await photo.evaluate(
        (img: HTMLImageElement) => img.currentSrc,
      );
      await context.close();
      return { covers, current };
    };
    const phone = await visit({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
    });
    expect(phone.current).toMatch(/-tall-960\.webp$/);
    expect(phone.covers.filter((u) => /-tall-960\.webp$/.test(u))).toHaveLength(
      1,
    );
    // Not the band as well: the phone fetches its crop only.
    expect(phone.covers.filter((u) => !/-tall-/.test(u))).toEqual([]);
    const desk = await visit({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    expect(desk.current).not.toMatch(/-tall-/);
    expect(desk.covers.filter((u) => /-tall-/.test(u))).toEqual([]);
    expect(desk.covers.length).toBeGreaterThan(0);
  });
