import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountOf, seedBusiness } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import {
  chooseAndSave,
  chooseImage,
  cropStep,
  jpegOf,
} from './image-picker-helpers';
import { API_ORIGIN } from './stack';

// One picker for the page photo, a business logo and the cover (owner, 14 Nov 2026): a real
// button, drag and drop on desktop, and a position-and-zoom step before anything is saved.

const photoCard = (page: Page) => page.locator('#photo');
const PHONE_HINT =
  'Phones show this frame on Stage, Horizon, Creator and Professional.';
const coverCard = (page: Page) => page.locator('#cover');

/**
 * The cover save's answer, awaited within the test's own time and named by its status. A framed
 * save sends the whole picture and the API cuts the band and three tall crops from it, so under a
 * parallel run it can take longer than an expect's 5 s (CI 1 Dec 2026, burn-in): a slow save
 * passes, and a refused one says why instead of failing as a missing "Cover saved." line.
 */
function coverAnswer(page: Page) {
  return page.waitForResponse(
    (r) =>
      r.url().split('?')[0] === `${API_ORIGIN}/v1/me/cover` &&
      r.request().method() === 'PUT',
  );
}

/** Every upload or removal the page sends to this address. */
function watchWrites(page: Page, path: string) {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() !== 'GET')
      sent.push(request.method());
  });
  return sent;
}

/** The file input stays in the page but is never seen: no "Choose File", no "No file chosen". */
async function expectNoBareInput(page: Page, scope: Locator) {
  await expect(page.getByText('No file chosen')).toHaveCount(0);
  const inputs = scope.locator('input[type="file"]');
  await expect(inputs).toHaveCount(1);
  const box = await inputs.boundingBox();
  expect(box === null || (box.width <= 1 && box.height <= 1)).toBe(true);
}

/** Where the chosen image sits in the frame (its left edge, as the frame's percentage). */
const imageLeft = (step: Locator) =>
  step
    .getByTestId('image-picker-crop-image')
    .evaluate((img: HTMLElement) => parseFloat(img.style.left));

test('the page photo: choose, position, cancel uploads nothing, save shows the new photo', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const writes = watchWrites(page, '/v1/me/avatar');
  await page.goto('/dashboard/settings');
  const card = photoCard(page);
  await expect(
    card.getByRole('button', { name: 'Choose a photo', exact: true }),
  ).toBeVisible();
  await expectNoBareInput(page, card);
  await expect(card.getByText('or drag one here')).toBeVisible();
  await expect(
    card.getByText(
      'JPEG, PNG or WebP, up to 5 MB. TipMe crops it to a square and removes hidden details such as where it was taken.',
    ),
  ).toBeVisible();

  // A landscape picture: at zoom 1 it can still move sideways in the square frame.
  const file = {
    name: 'me.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(800, 600),
  };
  await chooseImage(page, card, 'Choose a photo', file);
  const step = cropStep(card, 'photo');
  await expect(step).toBeVisible();
  const frame = step.getByRole('application', { name: 'Photo position' });
  await expect(frame).toBeFocused();
  await expectNoBareInput(page, card);
  await expectAccessible(page);

  // Cancel: nothing was sent, the initials stay, and focus returns to the button.
  await step.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(step).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Choose a photo', exact: true }),
  ).toBeFocused();
  expect(writes).toEqual([]);

  // Keyboard only: zoom with the slider, move with the arrow keys on the frame.
  await chooseImage(page, card, 'Choose a photo', file);
  await expect(step).toBeVisible();
  const zoom = step.getByRole('slider', { name: 'Zoom' });
  await zoom.focus();
  await expect(zoom).toHaveValue('1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(zoom).toHaveValue('1.2');
  await page.keyboard.press('End');
  await expect(zoom).toHaveValue('4');
  await page.keyboard.press('Home');
  await expect(zoom).toHaveValue('1');
  await frame.focus();
  const centred = await imageLeft(step);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => imageLeft(step)).toBeGreaterThan(centred);
  // As far right as it goes: the image's left edge meets the frame's, never past it.
  for (let i = 0; i < 30; i += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(() => imageLeft(step)).toBe(0);
  expect(writes).toEqual([]);

  // The save's answer, awaited within the test's own time as the cover's is (coverAnswer): the
  // crop, shrink and upload can take longer than an expect's 5 s under a parallel run (burn-in).
  const answer = page.waitForResponse(
    (r) =>
      r.url().split('?')[0] === `${API_ORIGIN}/v1/me/avatar` &&
      r.request().method() === 'PUT',
  );
  await step.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await answer).ok(), 'the photo is saved').toBe(true);
  await expect(
    card.getByRole('status').getByText('Photo saved.'),
  ).toBeVisible();
  expect(writes).toEqual(['PUT']);
  await expect(step).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Change photo', exact: true }),
  ).toBeFocused();
  const shown = card.getByRole('img', { name: /^Photo of / });
  await expect
    .poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expectAccessible(page);
});

test('a file that is too big or not a picture says so in plain words and keeps the photo', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const writes = watchWrites(page, '/v1/me/avatar');
  await page.goto('/dashboard/settings');
  const card = photoCard(page);

  await chooseImage(page, card, 'Choose a photo', {
    name: 'huge.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.alloc(6 * 1024 * 1024, 7),
  });
  await expect(
    card
      .getByRole('alert')
      .getByText('That photo is over 5 MB. Please choose a smaller one.'),
  ).toBeVisible();
  await expect(cropStep(card, 'photo')).toHaveCount(0);
  // The error is tied to the button.
  const button = card.getByRole('button', {
    name: 'Choose a photo',
    exact: true,
  });
  await expect(button).toHaveAccessibleDescription(/over 5 MB/);

  await chooseImage(page, card, 'Choose a photo', {
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a picture'),
  });
  await expect(
    card
      .getByRole('alert')
      .getByText('Please choose a JPEG, PNG or WebP photo.'),
  ).toBeVisible();
  await expect(cropStep(card, 'photo')).toHaveCount(0);
  expect(writes).toEqual([]);
  await expectAccessible(page);
});

test('a photo that could not be saved can be sent again with Try again', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings');
  let fail = true;
  await page.route('**/v1/me/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/v1/me/events') return route.fulfill({ status: 204 });
    if (path === '/v1/me/avatar' && route.request().method() === 'PUT' && fail)
      return route.fulfill({
        status: 503,
        json: { error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } },
      });
    return route.fallback();
  });
  const card = photoCard(page);
  await chooseAndSave(page, card, 'Choose a photo', 'photo', {
    name: 'me.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(400, 400),
  });
  await expect(
    card
      .getByRole('alert')
      .getByText('We couldn’t save that. Please try again.'),
  ).toBeVisible();
  // The initials stay: nothing was saved.
  await expect(
    card.getByRole('button', { name: 'Choose a photo', exact: true }),
  ).toBeVisible();
  fail = false;
  await card.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(
    card.getByRole('status').getByText('Photo saved.'),
  ).toBeVisible();
  await expect(card.getByRole('alert')).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Try again', exact: true }),
  ).toHaveCount(0);
});

test('dropping a photo on the picker opens the same position step (desktop)', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const writes = watchWrites(page, '/v1/me/avatar');
  await page.goto('/dashboard/settings');
  const card = photoCard(page);
  const zone = card.getByTestId('image-picker');
  await expect(card.getByText('or drag one here')).toBeVisible();
  const bytes = [...(await jpegOf(300, 300))];
  const transfer = await page.evaluateHandle((data) => {
    const dt = new DataTransfer();
    dt.items.add(
      new File([new Uint8Array(data)], 'dropped.jpg', { type: 'image/jpeg' }),
    );
    return dt;
  }, bytes);
  await zone.dispatchEvent('dragenter', { dataTransfer: transfer });
  await expect(zone).toHaveAttribute('data-dropping', 'true');
  await expect(card.getByText('Drop it to use this photo')).toBeVisible();
  await zone.dispatchEvent('drop', { dataTransfer: transfer });
  const step = cropStep(card, 'photo');
  await expect(step).toBeVisible();
  expect(writes).toEqual([]);
  // Cancel brings the picker back without the highlight.
  await step.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(zone).toBeVisible();
  await expect(zone).not.toHaveAttribute('data-dropping', 'true');
  expect(writes).toEqual([]);
});

test('the business logo uses the same picker and step', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await seedBusiness({ owner: userId, name: 'Kiosk Ade' });
  await page.goto('/dashboard/business');
  const details = page.getByRole('region', { name: 'Details' });
  await expectNoBareInput(page, details);
  const file = {
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: await jpegOf(600, 400, { r: 200, g: 120, b: 20 }),
  };
  await chooseImage(page, details, 'Choose a logo', file);
  const step = cropStep(details, 'logo');
  await expect(step).toBeVisible();
  await step.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(step).toHaveCount(0);
  await expect(
    details.getByRole('button', { name: 'Choose a logo', exact: true }),
  ).toBeFocused();

  await chooseAndSave(page, details, 'Choose a logo', 'logo', file);
  await expect(
    details.getByRole('status').getByText('Logo saved.'),
  ).toBeVisible();
  await expect(
    details.getByRole('button', { name: 'Change logo', exact: true }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('the cover: a wide frame, Cancel sends nothing, Save shows the new cover', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const writes = watchWrites(page, '/v1/me/cover');
  await page.goto('/dashboard/settings');
  const card = coverCard(page);
  await expectNoBareInput(page, card);
  // A tall phone picture, the case centre-cropping served worst.
  const file = {
    name: 'cover.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(900, 1600, { r: 31, g: 77, b: 58 }),
  };
  await chooseImage(page, card, 'Upload a cover', file);
  const step = cropStep(card, 'cover');
  await expect(step).toBeVisible();
  // The frame has the saved cover's own shape: 2240 x 600.
  const frame = step.getByRole('application', { name: 'Cover position' });
  const box = (await frame.boundingBox())!;
  expect(Math.abs(box.width / box.height - 2240 / 600)).toBeLessThan(0.05);
  await step.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(step).toHaveCount(0);
  expect(writes).toEqual([]);

  const answered = coverAnswer(page);
  await chooseAndSave(page, card, 'Upload a cover', 'cover', file);
  const answer = await answered;
  expect(answer.status(), await answer.text()).toBe(200);
  await expect(
    card.getByRole('status').getByText('Cover saved.'),
  ).toBeVisible();
  expect(writes).toEqual(['PUT']);
  await expect(
    card.getByRole('button', { name: 'Change cover', exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      card
        .getByTestId('cover-preview')
        .locator('img')
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
});

test('at 320px the picker and its step fit, with large controls @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings');
  const card = photoCard(page);
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await chooseImage(page, card, 'Choose a photo', {
      name: 'me.jpg',
      mimeType: 'image/jpeg',
      buffer: await jpegOf(600, 900),
    });
    const step = cropStep(card, 'photo');
    await expect(step).toBeVisible();
    expect(await fitsViewport(page), `page overflows at ${width}px`).toBe(true);
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('#photo *')]
        .filter(
          (el) =>
            el.getBoundingClientRect().right >
            document.documentElement.clientWidth + 1,
        )
        .map((el) => el.tagName.toLowerCase()),
    );
    expect(clipped, `clipped at ${width}px`).toEqual([]);
    for (const name of ['Save', 'Cancel']) {
      const target = await step
        .getByRole('button', { name, exact: true })
        .boundingBox();
      expect(target!.height).toBeGreaterThanOrEqual(44);
    }
    await expectNoBareInput(page, card);
    await expectAccessible(page);
    await step.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(step).toHaveCount(0);
  }
});

test('on a touch phone the button carries the job: no drag line, and touch drag moves the photo', async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 720 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings');
  const card = photoCard(page);
  await expect(
    card.getByRole('button', { name: 'Choose a photo', exact: true }),
  ).toBeVisible();
  await expect(card.getByText('or drag one here')).toHaveCount(0);
  await chooseImage(page, card, 'Choose a photo', {
    name: 'me.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(900, 600),
  });
  const step = cropStep(card, 'photo');
  await expect(step).toBeVisible();
  const frame = step.getByRole('application', { name: 'Photo position' });
  const box = (await frame.boundingBox())!;
  const before = await imageLeft(step);
  // A one-finger drag to the right, as pointer events (what touch produces in the browser).
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await frame.dispatchEvent('pointerdown', {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    clientX: x,
    clientY: y,
  });
  await frame.dispatchEvent('pointermove', {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    clientX: x + 30,
    clientY: y,
  });
  await frame.dispatchEvent('pointerup', {
    pointerId: 1,
    pointerType: 'touch',
    isPrimary: true,
    clientX: x + 30,
    clientY: y,
  });
  await expect.poll(() => imageLeft(step)).toBeGreaterThan(before);
  expect(await fitsViewport(page)).toBe(true);
  await context.close();
});

// Phone cover framing (addendum 28 Nov 2026, A6): the cover step has a second frame, "On phones"
// (4:5), over the same picture. Each frame has its own position and zoom, both looks always show,
// and one Save sends the whole picture with both frames.

const widthOf = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => { metadata(): Promise<{ width?: number; height?: number }> };

/**
 * Every cover upload the page sends, with its address and body. Read through a route: Chromium
 * reports a large file body to `page.on('request')` as null.
 */
async function watchCoverPuts(page: Page) {
  const sent: { url: () => string; body: Buffer | null }[] = [];
  await page.route('**/v1/me/cover*', (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const url = request.url();
      sent.push({ url: () => url, body: request.postDataBuffer() });
    }
    return route.fallback();
  });
  return sent;
}

const imageAt = (step: Locator, side: 'left' | 'top') =>
  step
    .getByTestId('image-picker-crop-image')
    .evaluate((img: HTMLElement, side) => parseFloat(img.style[side]), side);

/** A wide 2:1 picture: the band moves only up and down, the 4:5 frame only across. */
const twoToOne = async () => ({
  name: 'cover.jpg',
  mimeType: 'image/jpeg',
  buffer: await jpegOf(2400, 1200, { r: 58, g: 98, b: 160 }),
});

async function openCoverStep(page: Page) {
  await page.goto('/dashboard/settings');
  const card = coverCard(page);
  await chooseImage(page, card, 'Upload a cover', await twoToOne());
  const step = cropStep(card, 'cover');
  await expect(step).toBeVisible();
  return { card, step };
}

const frameGroup = (step: Locator) =>
  step.getByRole('radiogroup', { name: 'Frame' });

test('the cover step has Wide and On phones: each frame moves on its own, both looks show, one Save sends both', async ({
  page,
  browserName,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const puts = await watchCoverPuts(page);
  const { card, step } = await openCoverStep(page);
  const group = frameGroup(step);
  await expect(group.getByRole('radio', { name: 'Wide' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(group.getByRole('radio', { name: 'On phones' })).toHaveAttribute(
    'aria-checked',
    'false',
  );
  // Both looks, whichever frame is selected.
  const looks = step.locator('.image-picker-crop__looks--cover figcaption');
  await expect(looks).toHaveText(['Wide', 'On phones']);
  await expect(step.getByText(PHONE_HINT)).toBeHidden();

  // Move the band down.
  const wide = step.getByRole('application', { name: 'Cover position, wide' });
  await expect(wide).toBeFocused();
  const wideTop = await imageAt(step, 'top');
  for (let i = 0; i < 3; i += 1) await wide.press('ArrowDown');
  const movedTop = await imageAt(step, 'top');
  expect(movedTop).toBeGreaterThan(wideTop);

  // On phones: its own frame, 4:5, its hint, and moving it leaves the band alone.
  await group.getByRole('radio', { name: 'On phones' }).click();
  const phone = step.getByRole('application', {
    name: 'Cover position on phones',
  });
  await expect(phone).toBeVisible();
  const box = (await phone.boundingBox())!;
  expect(Math.abs(box.width / box.height - 0.8)).toBeLessThan(0.02);
  await expect(step.getByText(PHONE_HINT)).toBeVisible();
  await expect(step.locator('.image-picker-crop__shape')).toHaveText(
    'On phones',
  );
  const phoneLeft = await imageAt(step, 'left');
  for (let i = 0; i < 3; i += 1) await phone.press('ArrowRight');
  expect(await imageAt(step, 'left')).toBeGreaterThan(phoneLeft);
  await step.getByRole('button', { name: 'Zoom in' }).click();

  await group.getByRole('radio', { name: 'Wide' }).click();
  await expect(wide).toBeVisible();
  expect(await imageAt(step, 'top')).toBe(movedTop);
  await expect(looks).toHaveText(['Wide', 'On phones']);

  // One Save, one upload: the whole picture with both frames.
  const answered = coverAnswer(page);
  await step.getByRole('button', { name: 'Save', exact: true }).click();
  const answer = await answered;
  expect(answer.status(), await answer.text()).toBe(200);
  await expect(
    card.getByRole('status').getByText('Cover saved.'),
  ).toBeVisible();
  expect(puts).toHaveLength(1);
  expect(puts[0]!.url()).toMatch(/\?frames=1&wide=[\d.,]+&tall=[\d.,]+$/);
  // Playwright's WebKit reports a Blob request body as null, so the picture's own size is checked in
  // Chromium only; the address above carries the frames in both.
  if (browserName !== 'webkit') {
    expect(puts[0]!.body, 'the upload body').not.toBeNull();
    const sent = await widthOf(puts[0]!.body!).metadata();
    expect(sent.width).not.toBe(2240);
    expect([sent.width, sent.height]).toEqual([2400, 1200]);
  }
  // The phone frame was moved right and zoomed: its region is narrower than at the first view.
  const tall = /tall=([\d.]+),([\d.]+),([\d.]+),([\d.]+)$/
    .exec(puts[0]!.url())!
    .slice(1)
    .map(Number);
  expect(tall[2]).toBeLessThan(0.4);
  expect(tall[0]).toBeGreaterThan(0);
});

test('On phones by keyboard: arrows switch the group, the frame moves with arrows, Escape cancels and sends nothing', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const puts = await watchCoverPuts(page);
  const { card, step } = await openCoverStep(page);
  // Tab order: the group, then the frame (focused when the step opens).
  await page.keyboard.press('Shift+Tab');
  const group = frameGroup(step);
  await expect(group.getByRole('radio', { name: 'Wide' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const onPhones = group.getByRole('radio', { name: 'On phones' });
  await expect(onPhones).toBeFocused();
  await expect(onPhones).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Tab');
  const phone = step.getByRole('application', {
    name: 'Cover position on phones',
  });
  await expect(phone).toBeFocused();
  const before = await imageAt(step, 'left');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect(await imageAt(step, 'left')).not.toBe(before);
  // Back to Wide with an arrow from the group, and End/Home move too.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('ArrowLeft');
  await expect(group.getByRole('radio', { name: 'Wide' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.keyboard.press('End');
  await expect(onPhones).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(step).toHaveCount(0);
  await expect(
    card.getByRole('button', { name: 'Upload a cover', exact: true }),
  ).toBeFocused();
  expect(puts).toHaveLength(0);
});

test('switching frames moves nothing below the stage', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const { step } = await openCoverStep(page);
  // Measured from the step's own top: the Settings page above it may still be settling.
  const at = () =>
    step.evaluate((root) => {
      const top = root.getBoundingClientRect().top;
      return [
        ...root.querySelectorAll<HTMLElement>(
          '.image-picker-crop__zoom, .image-picker-crop__actions, .image-picker-crop__looks--cover',
        ),
      ].map((el) => {
        const box = el.getBoundingClientRect();
        return [box.top - top, box.height, box.left, box.width];
      });
    });
  const first = await at();
  expect(first).toHaveLength(3);
  await frameGroup(step).getByRole('radio', { name: 'On phones' }).click();
  await expect(
    step.getByRole('application', { name: 'Cover position on phones' }),
  ).toBeVisible();
  expect(await at()).toEqual(first);
  await frameGroup(step).getByRole('radio', { name: 'Wide' }).click();
  expect(await at()).toEqual(first);
});

test('at 320 and 390 the phone frame, zoom and Save fit with no horizontal scroll, controls at least 44px @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    const { step } = await openCoverStep(page);
    await frameGroup(step).getByRole('radio', { name: 'On phones' }).click();
    const phone = step.getByRole('application', {
      name: 'Cover position on phones',
    });
    await expect(phone).toBeVisible();
    expect(await fitsViewport(page), `page overflows at ${width}px`).toBe(true);
    const frameBox = (await phone.boundingBox())!;
    expect(frameBox.x).toBeGreaterThanOrEqual(0);
    expect(frameBox.x + frameBox.width).toBeLessThanOrEqual(width);
    expect(Math.abs(frameBox.width / frameBox.height - 0.8)).toBeLessThan(0.02);
    // The step's own box: at 320 its column once grew to fit the zoom slider's default width,
    // so the Zoom in button stuck out of the card (and, with a phone's 48 px keys, off the screen).
    const stepRight = await step.evaluate(
      (el) => el.getBoundingClientRect().right,
    );
    for (const target of [
      frameGroup(step).getByRole('radio', { name: 'Wide' }),
      frameGroup(step).getByRole('radio', { name: 'On phones' }),
      step.getByRole('button', { name: 'Zoom in' }),
      step.getByRole('button', { name: 'Zoom out' }),
      step.getByRole('button', { name: 'Save', exact: true }),
      step.getByRole('button', { name: 'Cancel', exact: true }),
    ]) {
      const box = (await target.boundingBox())!;
      expect(box.height, `${width}px`).toBeGreaterThanOrEqual(44);
      expect(box.width, `${width}px`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(
        box.x + box.width,
        `inside the step at ${width}px`,
      ).toBeLessThanOrEqual(stepRight + 0.01);
    }
    await step.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(step).toHaveCount(0);
  }
});

test('the two-frame cover step is accessible, light and dark', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  const { step } = await openCoverStep(page);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const shape of ['Wide', 'On phones']) {
      await frameGroup(step).getByRole('radio', { name: shape }).click();
      await expectAccessible(page);
    }
  }
});
