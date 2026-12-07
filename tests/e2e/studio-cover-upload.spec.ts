import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Studio cover upload, end to end (spec 2026-12-07-studio-cover-upload §4.3–4.4; plan Task 5).
// A photo chosen in Page Studio is a draft until Publish: the editor's preview shows it, the public
// page doesn't. Publish makes it live; Discard and "Keep my live cover" drop it; "Remove photo"
// is a draft removal that Publish applies. The preview-click chooser, keyboard and busy states are
// in studio-cover-upload-preview.spec.ts. Test pictures are generated, never photos of people.

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };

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

/** A live Pro page on Stage with "Your cover" chosen and no photo yet. */
async function stagePage(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
) {
  const who = await signUpRecipient(page, testInfo, { live: true });
  await sql(
    `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
    [who.handle],
  );
  await saveDraft(page, { style: 'stage', cover: 'yours' });
  const mine = await savedStudio(page);
  const published = await page.request.post(
    `${API_ORIGIN}/v1/me/studio/publish`,
    { headers, data: { rev: mine.rev } },
  );
  // Stage with Your cover and no photo carries the Check notice, so the first publish is refused
  // (422); the page is live already (signUpRecipient live:true) on its own style.
  expect([200, 422]).toContain(published.status());
  return who;
}

async function openEditor(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
}

const preview = (page: Page) =>
  page.frameLocator('iframe[title="Preview of your page"]');
const previewPhoto = (page: Page) =>
  preview(page).locator('img.studio-cover__photo');
const checkTab = (page: Page) => page.getByRole('tab', { name: /^Check/ });
/** The Check tab's numbered spots on the preview ("1" over the cover for the cover-photo notice). */
const marks = (page: Page) => preview(page).locator('.spot-mark');
const coverSection = (page: Page) =>
  page.getByRole('radiogroup', { name: 'Cover', exact: true });

/** The public page as a visitor sees it: the cover photo's address, or null when it has none. */
async function publicPhoto(browser: Browser, handle: string) {
  const context = await browser.newContext();
  const visitor = await context.newPage();
  try {
    await visitor.goto(`/@${handle}`);
    await expect(visitor.locator('main, body').first()).toBeVisible();
    const photo = visitor.locator('img.studio-cover__photo');
    const count = await photo.count();
    return count === 0 ? null : await photo.first().getAttribute('src');
  } finally {
    await context.close();
  }
}

/** Waits (the public page revalidates a moment after Publish) until the photo is/isn't there. */
async function expectPublic(
  browser: Browser,
  handle: string,
  want: 'photo' | 'none',
) {
  await expect
    .poll(
      async () => ((await publicPhoto(browser, handle)) ? 'photo' : 'none'),
      {
        timeout: 30_000,
      },
    )
    .toBe(want);
}

/** Chooses a file at the Style tab's upload button and saves it as framed (both frames, centred). */
async function uploadInStudio(page: Page, buffer: Buffer) {
  await page.getByRole('tab', { name: /^Style/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page
    .getByRole('button', { name: /^(Upload a cover|Change cover)$/ })
    .click();
  await (
    await chooser
  ).setFiles({ name: 'cover.jpg', mimeType: 'image/jpeg', buffer });
  await expect(
    page.getByRole('application', { name: 'Cover position, wide' }),
  ).toBeVisible();
  // Both frames: look at "On phones" too, so the photo is saved with its own phone framing.
  await page
    .getByRole('group', { name: 'Position your cover' })
    .getByRole('radio', { name: 'On phones' })
    .click();
  await expect(
    page.getByRole('application', { name: 'Cover position on phones' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByText('New cover · goes live when you publish.'),
  ).toBeVisible({ timeout: 30_000 });
}

const confirmDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Publish your page?' });

async function publishNow(page: Page, summary: string) {
  await page
    .locator('.pst-bar')
    .getByRole('button', { name: /^Publish/ })
    .click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(summary)).toBeVisible();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

async function discardAll(page: Page) {
  await page.getByRole('button', { name: 'Discard changes' }).click();
  const ask = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Discard changes' }).click();
  await expect(ask).toHaveCount(0, { timeout: 30_000 });
}

const waiting =
  'You have a new cover waiting in Page Studio. It goes live when you publish there.';
const removalWaiting =
  'Your cover photo will be removed when you publish in Page Studio.';
/**
 * Settings' cover note comes from GET /v1/me/studio, null until it answers: wait for that answer
 * (and the frames that apply it) before any "note is absent" check can mean anything.
 */
const settingsNote = async (page: Page) => {
  const answered = page.waitForResponse(
    (r) =>
      r.url().split('?')[0] === `${API_ORIGIN}/v1/me/studio` &&
      r.request().method() === 'GET',
  );
  await page.goto('/dashboard/settings');
  await answered;
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
  return page.getByTestId('cover-studio-note');
};

test('upload in Studio stays a draft until Publish; Discard keeps the page; Remove photo and Publish removes it', async ({
  page,
  browser,
}, testInfo) => {
  const who = await stagePage(page, testInfo);
  await openEditor(page);

  // 1. No cover: the preview shows the gradient (no photo) and Check carries the one notice.
  await expect(previewPhoto(page)).toHaveCount(0);
  await checkTab(page).click();
  await expect(marks(page)).toHaveCount(1);
  await expect(marks(page).first()).toHaveText('1');
  await expect(
    page.getByText('Stage looks best with a cover photo. Add one under Cover.'),
  ).toBeVisible();
  expect(await publicPhoto(browser, who.handle)).toBeNull();

  // 2. Upload with both frames in Studio: the preview shows the photo, the notice is gone, and
  //    the public page still has none.
  await uploadInStudio(page, await picture());
  const draft = (await savedStudio(page)).draftCover;
  expect(draft?.action).toBe('replace');
  expect(draft?.phoneFramed).toBe(true);
  await expect(previewPhoto(page).first()).toBeVisible({ timeout: 20_000 });
  await expect(previewPhoto(page).first()).toHaveAttribute(
    'src',
    new RegExp(`/v1/me/studio-cover/${draft.version}/`),
  );
  await checkTab(page).click();
  await expect(marks(page)).toHaveCount(0);
  await expect(page.getByText('looks best with a cover photo')).toHaveCount(0);
  expect(await publicPhoto(browser, who.handle)).toBeNull();

  // The draft is private: only the owner's session can read its files.
  const stranger = await browser.newContext();
  const file = `${API_ORIGIN}/v1/me/studio-cover/${draft.version}/band`;
  const refused = await stranger.request.get(file);
  expect([401, 403, 404]).toContain(refused.status());
  await stranger.close();
  // The same address is a real file for its owner.
  expect((await page.request.get(file)).status()).toBe(200);

  // 3. Publish: the dialog names the photo, then the public page shows it.
  await publishNow(page, 'New cover photo');
  await expectPublic(browser, who.handle, 'photo');
  expect((await savedStudio(page)).draftCover).toBeNull();
  const live = await publicPhoto(browser, who.handle);
  expect(live).toMatch(/\/v1\/covers\//);

  // 4. Another photo, then Discard changes: the page is unchanged and the draft is gone.
  await uploadInStudio(page, await picture(200));
  expect((await savedStudio(page)).draftCover?.action).toBe('replace');
  expect(await publicPhoto(browser, who.handle)).toBe(live);
  await discardAll(page);
  expect((await savedStudio(page)).draftCover).toBeNull();
  await expect(
    page.getByText('New cover · goes live when you publish.'),
  ).toHaveCount(0);
  expect(await publicPhoto(browser, who.handle)).toBe(live);

  // 5. Remove photo, then Publish: the public page has no photo.
  await page.getByRole('tab', { name: /^Style/ }).click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(
    page.getByText('Your cover photo will be removed when you publish.'),
  ).toBeVisible({ timeout: 30_000 });
  expect((await savedStudio(page)).draftCover?.action).toBe('remove');
  expect(await publicPhoto(browser, who.handle)).toBe(live);
  // "Your cover" stays chosen: the cover-photo rule is only a notice, so Publish is not blocked,
  // and a Gradient choice would hide the photo whatever the removal did.
  await expect(
    coverSection(page).getByRole('radio', { name: 'Your cover' }),
  ).toHaveAttribute('aria-checked', 'true');
  await publishNow(page, 'Cover photo removed');
  await expectPublic(browser, who.handle, 'none');
  // Independent of the cover choice: the live cover is gone and its old file no longer serves.
  const mine = (
    await (await page.request.get(`${API_ORIGIN}/v1/me/profile`)).json()
  ).data;
  expect(mine.coverChoice.hasPhoto).toBe(false);
  expect((await savedStudio(page)).draftCover).toBeNull();
  const old = await page.request.get(
    live!.startsWith('http') ? live! : `${WEB_ORIGIN}${live}`,
  );
  expect(old.status()).not.toBe(200);
});

test('the Settings cover card says a cover is waiting while a draft exists, not after Publish or Discard, and names a pending removal', async ({
  page,
}, testInfo) => {
  await stagePage(page, testInfo);
  await openEditor(page);
  await uploadInStudio(page, await picture());

  // While the draft exists.
  let note = await settingsNote(page);
  await expect(note).toHaveText(waiting, { timeout: 20_000 });

  // After Discard it is gone.
  await openEditor(page);
  await discardAll(page);
  note = await settingsNote(page);
  await expect(
    page.getByRole('heading', { name: 'Cover', level: 3, exact: true }),
  ).toBeVisible();
  await expect(note).toHaveCount(0);

  // A new draft, then Publish: gone again.
  await openEditor(page);
  await uploadInStudio(page, await picture(120));
  note = await settingsNote(page);
  await expect(note).toHaveText(waiting, { timeout: 20_000 });
  await openEditor(page);
  await publishNow(page, 'New cover photo');
  note = await settingsNote(page);
  await expect(
    page.getByRole('heading', { name: 'Cover', level: 3, exact: true }),
  ).toBeVisible();
  await expect(note).toHaveCount(0);

  // The photo is live now. Remove photo in Studio: Settings names the pending removal.
  await openEditor(page);
  await page.getByRole('tab', { name: /^Style/ }).click();
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(
    page.getByText('Your cover photo will be removed when you publish.'),
  ).toBeVisible({ timeout: 30_000 });
  note = await settingsNote(page);
  await expect(note).toHaveText(removalWaiting, { timeout: 20_000 });
});

test('"Keep my live cover" drops the draft and leaves the live cover', async ({
  page,
  browser,
}, testInfo) => {
  const who = await stagePage(page, testInfo);
  await openEditor(page);
  await uploadInStudio(page, await picture());
  await publishNow(page, 'New cover photo');
  await expectPublic(browser, who.handle, 'photo');
  const live = await publicPhoto(browser, who.handle);

  await uploadInStudio(page, await picture(210));
  expect((await savedStudio(page)).draftCover?.action).toBe('replace');
  await page.getByRole('button', { name: 'Keep my live cover' }).click();
  await expect(
    page.getByText('New cover · goes live when you publish.'),
  ).toHaveCount(0, { timeout: 30_000 });
  await expect(
    page.getByRole('button', { name: 'Keep my live cover' }),
  ).toHaveCount(0);
  expect((await savedStudio(page)).draftCover).toBeNull();
  expect(await publicPhoto(browser, who.handle)).toBe(live);
  // The preview draws the live cover again.
  await expect(previewPhoto(page).first()).not.toHaveAttribute(
    'src',
    /studio-cover/,
  );
});

test('after Publish the picker knows the live photo without waiting for a live update', async ({
  page,
}, testInfo) => {
  // No live updates: the editor itself must refresh what it knows of the live cover on Publish.
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204, body: '' }),
  );
  await stagePage(page, testInfo);
  await openEditor(page);
  await uploadInStudio(page, await picture());
  await publishNow(page, 'New cover photo');
  // A second photo is a draft over a live one: both buttons that need a live photo show.
  await uploadInStudio(page, await picture(210));
  await expect(
    page.getByRole('button', { name: 'Keep my live cover' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Remove photo' }),
  ).toBeVisible();
});
