// TEMPORARY (fix/safari-bugs): WebKit screenshots of the fixed screens for the pull request, taken
// by .github/workflows/tmp-safari-webkit.yml. Removed with that workflow before the pull request.
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { identity, signInWithEmail, signUpRecipient } from './helpers';
import { chooseImage, cropStep, jpegOf } from './image-picker-helpers';
import { encodeDoc } from './studio-probes';

const shot = (page: Page, testInfo: TestInfo, name: string) =>
  page.screenshot({ path: testInfo.outputPath(`${name}.png`) });

async function welcomeMoment(page: Page, testInfo: TestInfo) {
  const handle = `${identity(testInfo).handle}_${'x'.repeat(30)}`.slice(0, 30);
  await signInWithEmail(page, identity(testInfo).email, '/sign-up');
  await page.getByLabel('Username').fill(handle);
  await expect(page.getByText(`@${handle} is available`)).toBeVisible();
  await page.getByRole('button', { name: `Claim @${handle}` }).click();
  await page.waitForURL(/\/dashboard\/welcome$/);
  await expect(
    page.getByRole('dialog', { name: `@${handle} is yours.` }),
  ).toBeVisible();
  await page.waitForTimeout(2500);
}

async function coverStep(page: Page, testInfo: TestInfo) {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/settings');
  const card = page.locator('#cover');
  await chooseImage(page, card, 'Upload a cover', {
    name: 'cover.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(2400, 1200, { r: 58, g: 98, b: 160 }),
  });
  const step = cropStep(card, 'cover');
  await expect(step).toBeVisible();
  await step
    .getByRole('radiogroup', { name: 'Frame' })
    .getByRole('radio', { name: 'On phones' })
    .click();
  await step.getByRole('button', { name: 'Zoom in' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
}

const IMG = (n: number) =>
  `0000${n.toString(16).padStart(4, '0')}-0000-4000-8000-000000000000`;
const tilesDoc = encodeDoc({
  v: 2,
  style: 'tiles',
  accent: null,
  mode: 'light',
  cover: 'plain',
  blocks: [
    {
      id: 'tilegal1',
      kind: 'gallery',
      images: Array.from({ length: 6 }, (_, i) => ({
        imageId: IMG(3 + i),
        alt: `Photo ${i}`,
      })),
    },
  ],
});

for (const width of [390, 1440]) {
  test(`shot: welcome moment at ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await welcomeMoment(page, testInfo);
    await shot(page, testInfo, `welcome-${width}`);
  });

  test(`shot: tiles gallery at ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/dev/studio-lab?style=tiles&links=3&doc=${tilesDoc}`);
    const strip = page.locator('.studio-strip');
    await strip.waitFor();
    await page.waitForTimeout(1500);
    await strip.scrollIntoViewIfNeeded();
    await shot(page, testInfo, `tiles-${width}`);
  });

  test(`shot: cover step at ${width}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await coverStep(page, testInfo);
    await shot(page, testInfo, `cover-${width}`);
  });
}

test('shot: tiles photo beside the Tip at 1300', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  const doc = encodeDoc({
    v: 2,
    style: 'tiles',
    accent: null,
    mode: 'light',
    cover: 'plain',
    blocks: [
      {
        id: 'tilegal1',
        kind: 'gallery',
        images: [{ imageId: IMG(3), alt: 'Photo 0' }],
      },
    ],
  });
  await page.goto(`/dev/studio-lab?style=tiles&links=0&doc=${doc}`);
  await page.locator('.studio-strip').waitFor();
  await page.waitForTimeout(1500);
  await shot(page, testInfo, 'tiles-beside-1300');
});

test('shot: welcome moment at 320 @mobile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await welcomeMoment(page, testInfo);
  await shot(page, testInfo, 'welcome-320');
});

test('shot: cover step at 320 @mobile', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await coverStep(page, testInfo);
  await shot(page, testInfo, 'cover-320');
});
