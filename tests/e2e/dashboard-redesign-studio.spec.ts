import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { fitsViewport, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The redesigned Design my page behind dashboard_redesign (approved on the review board, 24 Dec
// 2026). Behaviour only: how it looks is checked by eye on the pull request's pictures. The draft,
// publishing and the covers are the real server's.

test.describe.configure({ timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };
const main = (page: Page) => page.locator('main.dr');
const sheet = (page: Page) => page.locator('.dr-setsheet');
const toast = (page: Page, words: string | RegExp) =>
  expect(page.locator('.dr-toast').filter({ hasText: words })).toBeVisible();
const part = (page: Page, name: string) =>
  main(page)
    .getByRole('group', { name: 'Part of the design' })
    .getByRole('button', { name });
const said = (page: Page) => main(page).locator('.dr-stu__said');
const preview = (page: Page) =>
  page.frameLocator('iframe[title="Preview of your page"]');

const picture = (): Promise<Buffer> =>
  createRequire(resolve('apps/api/package.json'))('sharp')({
    create: {
      width: 1600,
      height: 1200,
      channels: 3,
      background: { r: 58, g: 98, b: 160 },
    },
  })
    .jpeg()
    .toBuffer();

async function saved(page: Page) {
  const mine = await page.request.get(`${API_ORIGIN}/v1/me/studio`);
  expect(mine.status()).toBe(200);
  return (await mine.json()).data;
}

async function saveDraft(page: Page, draft: Record<string, unknown>) {
  const mine = await saved(page);
  const sent = await page.request.put(`${API_ORIGIN}/v1/me/studio/draft`, {
    headers,
    data: { rev: mine.rev, draft: { ...mine.draft, ...draft } },
  });
  expect(sent.status(), await sent.text()).toBe(200);
}

async function open(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    main(page).getByRole('heading', { level: 1, name: 'Design my page' }),
  ).toBeVisible();
  await expect(part(page, 'Look')).toHaveAttribute('aria-pressed', 'true');
}

async function start(
  page: Page,
  testInfo: TestInfo,
  { pro = false, draft }: { pro?: boolean; draft?: object } = {},
) {
  const who = await signUpRecipient(page, testInfo, { live: true });
  if (pro)
    await sql(
      `UPDATE profiles SET staff_pro = true, plan = 'pro' WHERE handle_lower = $1`,
      [who.handle.toLowerCase()],
    );
  if (draft) await saveDraft(page, { ...draft });
  await redesignOn(page);
  await open(page);
  return who;
}

const TEXT = {
  id: 'e2edrs02',
  kind: 'text',
  variant: 'heading',
  text: 'Open on Sundays',
};

test('A style is tried on the page, saved, and only published when asked @mobile', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { handle } = await start(page, testInfo);
  expect(await fitsViewport(page)).toBe(true);
  await main(page)
    .getByRole('radiogroup', { name: 'Style', exact: true })
    .getByRole('radio', { name: /^Journal/ })
    .click();
  await expect(said(page)).toHaveText('Saved. Not published yet');
  expect((await saved(page)).draft.style).toBe('journal');
  expect((await saved(page)).published?.style).not.toBe('journal');

  await main(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Publish your page?');
  await expect(sheet(page)).toContainText('Journal');
  await sheet(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Your new look is live');
  await expect(
    sheet(page).getByRole('link', { name: 'See my page' }),
  ).toHaveAttribute('href', new RegExp(`/@${handle}$`, 'i'));
  expect((await saved(page)).published.style).toBe('journal');
});

test('Nothing changed: Publish and Discard wait, and undo has nothing to undo', async ({
  page,
}, testInfo) => {
  await start(page, testInfo, { draft: { mode: 'auto' } });
  await main(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await sheet(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Your new look is live');
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(said(page)).toHaveText('This is what people see now');
  for (const name of ['Publish', 'Discard']) {
    const button = main(page).getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toHaveCount(0);
  }

  // One change: undo takes it back, and Discard returns to what people see.
  await main(page).getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(said(page)).toHaveText('Saved. Not published yet');
  await main(page).getByRole('button', { name: /^Undo/ }).click();
  await toast(page, 'Undone');
  await expect(
    main(page).getByRole('button', { name: 'Auto', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await main(page).getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(said(page)).toHaveText('Saved. Not published yet');
  await main(page)
    .getByRole('button', { name: 'Discard', exact: true })
    .click();
  await sheet(page).getByRole('button', { name: 'Discard changes' }).click();
  await toast(page, 'Your changes are gone');
  await expect(said(page)).toHaveText('This is what people see now');
  expect((await saved(page)).draft.mode).toBe('auto');
});

test('Free can look at a Pro style, but it is never saved', async ({
  page,
}, testInfo) => {
  await start(page, testInfo);
  const before = (await saved(page)).draft.style;
  await main(page)
    .getByRole('radio', { name: /^Horizon/ })
    .click();
  await expect(main(page)).toContainText('Horizon comes with Pro');
  await expect(main(page)).toContainText(
    'You can look, but it won’t be saved.',
  );
  await expect(said(page)).toHaveText('Trying a Pro style. Not saved');
  await expect(
    main(page).getByRole('link', { name: 'See Pro' }),
  ).toHaveAttribute('href', '/dashboard/pro');
  expect((await saved(page)).draft.style).toBe(before);
});

test('A TipMe cover waits for Publish; a locked one says why @mobile', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  await start(page, testInfo);
  await part(page, 'Cover').click();
  const pictures = main(page).getByRole('group', { name: 'Pictures' });
  await expect(pictures.getByRole('button')).toHaveCount(8);
  await main(page)
    .getByRole('button', { name: /^Show all \d+$/ })
    .click();
  expect(await pictures.getByRole('button').count()).toBeGreaterThan(8);
  await expect(pictures.getByRole('button').nth(8)).toBeFocused();

  const live = async () =>
    (await (await page.request.get(`${API_ORIGIN}/v1/me/profile`)).json()).data
      .coverChoice.design;
  const before = await live();
  const second = pictures.getByRole('button').nth(1);
  const name = (await second.innerText()).trim();
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(said(page)).toHaveText('Saved. Not published yet');
  expect(await live()).toBe(before);
  const waiting = (await saved(page)).draftCover;
  expect(waiting.action).toBe('design');

  const locked = main(page)
    .getByRole('group', { name: 'Moving' })
    .locator('[aria-disabled="true"]')
    .first();
  await locked.focus();
  await page.keyboard.press('Enter');
  await toast(page, /comes with Pro\./);
  expect((await saved(page)).draftCover.choice).toEqual(waiting.choice);
  expect(await fitsViewport(page)).toBe(true);

  // Still chosen after a reload, then published.
  await open(page);
  await part(page, 'Cover').click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await main(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText(name);
  await sheet(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Your new look is live');
  expect(await live()).toBe(waiting.choice.design);
  await page.keyboard.press('Escape');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(said(page)).toHaveText('This is what people see now');
});

test('Discard takes a waiting TipMe cover back', async ({ page }, testInfo) => {
  await start(page, testInfo);
  await part(page, 'Cover').click();
  const tile = main(page)
    .getByRole('group', { name: 'Pictures' })
    .getByRole('button')
    .first();
  await tile.click();
  await expect(said(page)).toHaveText('Saved. Not published yet');
  await main(page)
    .getByRole('button', { name: 'Discard', exact: true })
    .click();
  await sheet(page).getByRole('button', { name: 'Discard changes' }).click();
  await toast(page, 'Your changes are gone');
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
  expect((await saved(page)).draftCover).toBeNull();
});

test('A cover that could not be saved goes back to the one before', async ({
  page,
}, testInfo) => {
  await start(page, testInfo);
  await page.route('**/v1/me/studio/cover-design', (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
    }),
  );
  await part(page, 'Cover').click();
  const tile = main(page)
    .getByRole('group', { name: 'Pictures' })
    .getByRole('button')
    .nth(2);
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
  await toast(page, 'We couldn’t save that cover. Please try again.');
  await expect(tile).toHaveAttribute('aria-pressed', 'false');
});

test('Your own photo waits for Publish', async ({ page }, testInfo) => {
  const photo = await picture();
  await start(page, testInfo);
  await part(page, 'Cover').click();
  await main(page).locator('.dr-stu__picker input[type="file"]').setInputFiles({
    name: 'cover.jpg',
    mimeType: 'image/jpeg',
    buffer: photo,
  });
  await main(page)
    .locator('.dr-stu__picker')
    .getByRole('button', { name: /^(Use|Save)/ })
    .click();
  await expect(said(page)).toHaveText('Saved. Not published yet', {
    timeout: 30_000,
  });
  const mine = await saved(page);
  expect(mine.draftCover).toBeTruthy();
  const live = await (
    await page.request.get(`${API_ORIGIN}/v1/me/profile`)
  ).json();
  expect(live.data.coverChoice.hasPhoto).toBe(false);
  await main(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Your new photo');
});

test('A block is added in one step, moved, changed and removed @mobile', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  await start(page, testInfo, { draft: { blocks: [TEXT] } });
  await part(page, 'Blocks').click();
  await main(page).getByRole('button', { name: 'Add a block' }).click();
  await sheet(page)
    .getByRole('button', { name: /^Quote/ })
    .click();
  await expect(sheet(page)).toContainText('Add a quote');
  // Not finished: said here, and nothing is on the page.
  await sheet(page).getByRole('button', { name: 'Add to my page' }).click();
  await expect(sheet(page)).toContainText('Write a few words first.');
  expect((await saved(page)).draft.blocks).toHaveLength(1);
  await sheet(page).getByRole('textbox').first().fill('Best braids in town.');
  await sheet(page).getByRole('button', { name: 'Add to my page' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await toast(page, 'Added. People see it once you publish.');
  const rows = main(page).getByRole('list', { name: 'Your blocks' });
  await expect(rows.getByRole('listitem')).toHaveCount(2);

  const up = rows.getByRole('button', { name: 'Move Quote up' });
  await up.click();
  await expect(rows.getByRole('listitem').first()).toContainText('Quote');
  await expect(up).toBeFocused();
  await expect(up).toHaveAttribute('aria-disabled', 'true');
  await expect
    .poll(async () =>
      (await saved(page)).draft.blocks.map((b: { kind: string }) => b.kind),
    )
    .toEqual(['quote', 'text']);

  await rows.getByRole('button', { name: 'Edit Quote, 1 of 2' }).click();
  await sheet(page).getByRole('textbox').first().fill('The best in town.');
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(rows).toContainText('The best in town.');
  await rows.getByRole('button', { name: 'Edit Quote, 1 of 2' }).click();
  await sheet(page).getByRole('button', { name: 'Remove this block' }).click();
  await expect(rows.getByRole('listitem')).toHaveCount(1);
  await main(page).getByRole('button', { name: /^Undo/ }).click();
  await expect(rows.getByRole('listitem')).toHaveCount(2);
  expect(await fitsViewport(page)).toBe(true);
});

test('A service typed but not added is never lost quietly', async ({
  page,
}, testInfo) => {
  await start(page, testInfo, { pro: true });
  await part(page, 'Blocks').click();
  await main(page).getByRole('button', { name: 'Add a block' }).click();
  await sheet(page)
    .getByRole('button', { name: /^Services/ })
    .click();
  await sheet(page).getByRole('textbox').first().fill('Knotless braids');
  await sheet(page).getByRole('button', { name: 'Add to my page' }).click();
  await expect(sheet(page)).toContainText(
    'Finish or clear the service you started first.',
  );
});

test('The check stops an unfinished page and opens what to fix', async ({
  page,
}, testInfo) => {
  await start(page, testInfo, { pro: true });
  const sent = await page.request.post(`${API_ORIGIN}/v1/me/studio/images`, {
    headers: { ...headers, 'content-type': 'image/jpeg' },
    data: await picture(),
  });
  expect(sent.ok(), await sent.text()).toBe(true);
  const imageId = (await sent.json()).meta.imageId;
  await saveDraft(page, {
    blocks: [{ id: 'e2edrs03', kind: 'photo', imageId, alt: '' }, TEXT],
  });
  await open(page);
  await expect(part(page, 'Check')).toContainText('1');
  await main(page)
    .getByRole('button', { name: 'Publish', exact: true })
    .click();
  await expect(sheet(page)).toContainText('Fix this before you publish');
  await sheet(page)
    .getByRole('button', { name: /description/i })
    .click();
  // The block's own form, at the field to fill in.
  await expect(sheet(page)).toContainText('Photo');
  await expect(
    sheet(page).locator('[data-field="alt"] input, input[data-field="alt"]'),
  ).toBeFocused();
  await page.keyboard.type('Long braids from behind');
  await sheet(page).getByRole('button', { name: 'Save', exact: true }).click();
  await part(page, 'Check').click();
  await expect(main(page)).toContainText('Everything looks good');
});

test('Changed in another tab: this one stops and shows the latest', async ({
  page,
}, testInfo) => {
  await start(page, testInfo);
  await saveDraft(page, { mode: 'dark' });
  await main(page)
    .getByRole('radio', { name: /^Journal/ })
    .click();
  await expect(main(page)).toContainText('This design changed in another tab');
  await main(page).getByRole('button', { name: 'Show the latest' }).click();
  await expect(main(page)).not.toContainText('changed in another tab');
  await expect(
    main(page).getByRole('button', { name: 'Dark', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('A template asks first, then says what it did', async ({
  page,
}, testInfo) => {
  await start(page, testInfo, { pro: true, draft: { blocks: [TEXT] } });
  const card = main(page).locator('.dr-stu__rows .dr-row').first();
  const name = await card.locator('b').innerText();
  await card.click();
  await expect(sheet(page)).toContainText(
    'It changes your style, colour, cover and button words.',
  );
  await sheet(page).locator('.dr-btn--full, .dr-btn').first().click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(main(page)).toContainText(`${name} applied`);
  await expect(main(page)).toContainText('Words on your page');
  await expect
    .poll(async () => (await saved(page)).draft.blocks.length)
    .toBe(1);
});

test('The preview is a picture: nothing on it is typed over', async ({
  page,
}, testInfo) => {
  await start(page, testInfo);
  await expect(preview(page).locator('h1').first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    preview(page).getByRole('button', { name: /^Display name/ }),
  ).toHaveCount(0);
  await main(page)
    .getByRole('button', { name: 'Desktop', exact: true })
    .click();
  await expect(main(page).getByTestId('studio-preview')).toHaveAttribute(
    'data-device',
    'desktop',
  );
});

test('A design that would not load says so and can be tried again', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.route(`${API_ORIGIN}/v1/me/studio`, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
    }),
  );
  await page.goto('/dashboard/studio');
  const again = main(page).getByRole('button', { name: /again/i });
  await expect(again).toBeVisible({ timeout: 20_000 });
  await page.unroute(`${API_ORIGIN}/v1/me/studio`);
  await again.click();
  await expect(part(page, 'Look')).toBeVisible();
});

test('Without the redesign, today’s editor opens', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.dr-stu')).toHaveCount(0);
});

test('A pointer on a photo button never hides its words', async ({
  page,
}, testInfo) => {
  await start(page, testInfo, { pro: true });
  const colours = (button: ReturnType<Page['locator']>) =>
    button.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.color, style.backgroundColor, style.backgroundImage];
    });
  await part(page, 'Cover').click();
  const upload = main(page).locator('.dr-stu__picker .image-picker__button');
  const before = await colours(upload);
  await upload.hover();
  await expect.poll(() => colours(upload)).toEqual(before);
  await part(page, 'Blocks').click();
  await main(page).getByRole('button', { name: 'Add a block' }).click();
  await sheet(page)
    .getByRole('button', { name: /^Gallery/ })
    .click();
  const choose = sheet(page).locator('.image-picker__button');
  await page.mouse.move(0, 0);
  const resting = await colours(choose);
  await choose.hover();
  await expect.poll(() => colours(choose)).toEqual(resting);
});
