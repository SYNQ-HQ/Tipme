import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type Route,
} from '@playwright/test';
import { expectAccessible, look, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';
import { contrastProblems, geometryProblems } from './studio-probes';

// "Start with this layout" (addendum 2026-11-27-studio-creator-professional §7.6; plan Task 7):
// a Pro page on Creator or Professional with no blocks yet is offered that style's starter
// blocks, new and empty, as one undo step. Free never sees it. "No thanks" hides it for the
// session. The hints are placeholders, never saved. The `page_studio` switch is on in the e2e
// stack.

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };

// Sign-up, saves and publishing take a while on a busy machine.
test.describe.configure({ timeout: 120_000 });

const START = 'Start with this layout';
const CREATOR_LINE =
  'Adds 5 empty blocks you can fill in or remove. Nothing on your page moves.';
const PROFESSIONAL_LINE =
  'Adds 6 empty blocks you can fill in or remove. Nothing on your page moves.';

async function setPlan(handle: string, plan: 'pro' | 'free') {
  await sql(
    `UPDATE profiles SET staff_pro = $2, plan = $3 WHERE handle_lower = $1`,
    [handle, plan === 'pro', plan],
  );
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

async function publishNow(page: Page) {
  const mine = await savedStudio(page);
  const published = await page.request.post(
    `${API_ORIGIN}/v1/me/studio/publish`,
    { headers, data: { rev: mine.rev } },
  );
  expect(published.status(), await published.text()).toBe(200);
}

/** A new person on Pro with an empty draft in `style`. */
async function proOn(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  style: 'creator' | 'professional',
  { live = false } = {},
) {
  const who = await signUpRecipient(page, testInfo, { live });
  await setPlan(who.handle, 'pro');
  await saveDraft(page, { style, blocks: [] });
  return who;
}

const PARAGRAPH = {
  id: 'e2estr01',
  kind: 'text',
  variant: 'paragraph',
  text: 'Out on Friday.',
};

const bar = (page: Page) => page.locator('.pst-bar');
const undoButton = (page: Page) =>
  bar(page).getByRole('button', { name: /^Undo/ });
const publishButton = (page: Page) =>
  bar(page).getByRole('button', { name: /^Publish/ });
const card = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Style', exact: true })
    .getByRole('radio', { name: new RegExp(`^${name},`) });
const panel = (page: Page, name: 'Style' | 'Blocks') =>
  page.getByRole('tabpanel', { name });
const startButton = (scope: Page | Locator) =>
  scope.getByRole('button', { name: START, exact: true });
const noThanks = (scope: Page | Locator) =>
  scope.getByRole('button', { name: 'No thanks', exact: true });
const starterCard = (page: Page) => page.locator('.pst-starter');
const blockList = (page: Page) =>
  page.getByRole('list', { name: 'Your blocks' });
const blockKinds = (page: Page) =>
  blockList(page).locator('[data-block-handle] b').allTextContents();

async function openEditor(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(undoButton(page)).toBeVisible();
}

async function openBlocks(page: Page) {
  await page.getByRole('tab', { name: 'Blocks' }).click();
  await expect(page.getByRole('heading', { name: 'Blocks' })).toBeVisible();
}

/** Waits until the API holds a draft that passes `check`. */
async function savedWhere(
  page: Page,
  check: (draft: Record<string, unknown>) => boolean,
) {
  await expect
    .poll(async () => check((await savedStudio(page)).draft), {
      timeout: 15_000,
    })
    .toBe(true);
}

type Block = { id: string; kind: string; variant?: string; text?: string };
const blocksOf = (draft: Record<string, unknown>) => draft.blocks as Block[];
const shapes = (draft: Record<string, unknown>) =>
  blocksOf(draft).map((b) => (b.kind === 'text' ? b.variant : b.kind));
const CREATOR = ['heading', 'gallery', 'heading', 'paragraph', 'quote'];
const PROFESSIONAL = [
  'heading',
  'paragraph',
  'heading',
  'gallery',
  'heading',
  'services',
];

test('a Pro person on an empty Creator page starts with the layout: five empty blocks and one undo step "Undo: starter layout added"', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'creator');
  await openEditor(page);
  const style = panel(page, 'Style');
  const start = startButton(style);
  await expect(start).toBeVisible();
  await expect(start).toHaveAccessibleDescription(CREATOR_LINE);
  await expect(starterCard(page)).toContainText(CREATOR_LINE);
  // Nothing to undo before.
  await expect(undoButton(page)).toHaveAccessibleName('Undo');

  await start.click();
  await expect(start).toHaveCount(0);
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: starter layout added',
  );
  // Focus stays in the tab: on the chosen style card, just above where the offer was.
  await expect(card(page, 'Creator')).toBeFocused();
  await savedWhere(
    page,
    (d) => JSON.stringify(shapes(d)) === JSON.stringify(CREATOR),
  );
  const saved = blocksOf((await savedStudio(page)).draft);
  for (const block of saved) {
    if ('text' in block) expect(block.text).toBe('');
    if ('images' in block) expect(block.images).toEqual([]);
  }
  await openBlocks(page);
  expect(await blockKinds(page)).toEqual([
    'Text',
    'Gallery',
    'Text',
    'Text',
    'Quote',
  ]);
  await expect(startButton(panel(page, 'Blocks'))).toHaveCount(0);
});

test('undo empties the page and the offer returns', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'creator');
  await openEditor(page);
  await startButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  await undoButton(page).click();
  // One step: every starter block goes at once.
  await expect(startButton(panel(page, 'Style'))).toBeVisible();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await savedWhere(page, (d) => blocksOf(d).length === 0);
  await openBlocks(page);
  await expect(blockList(page)).toHaveCount(0);
  await expect(startButton(panel(page, 'Blocks'))).toBeVisible();
});

test('discard restores the published blocks', async ({ page }, testInfo) => {
  await proOn(page, testInfo, 'creator', { live: true });
  await saveDraft(page, { style: 'creator', blocks: [PARAGRAPH] });
  await publishNow(page);
  // The draft is emptied afterwards, so the offer shows on top of a published paragraph.
  await saveDraft(page, { blocks: [] });
  await openEditor(page);
  await startButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 5);

  await bar(page).getByRole('button', { name: 'Discard changes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard your changes?' });
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(dialog).toHaveCount(0);
  await savedWhere(
    page,
    (d) =>
      blocksOf(d)
        .map((b) => b.id)
        .join() === PARAGRAPH.id,
  );
  // The published page has a block, so the offer doesn't come back.
  await expect(startButton(page)).toHaveCount(0);
  await openBlocks(page);
  expect(await blockKinds(page)).toEqual(['Text']);
});

test('publish is blocked by empty-block until each starter block is filled or removed', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'creator', { live: true });
  await openEditor(page);
  await expect(publishButton(page)).toHaveText('Publish');
  await startButton(page).click();
  await expect(publishButton(page)).toHaveText('Publish · 5 to fix');
  await page.getByRole('tab', { name: /^Check/ }).click();
  const checkPanel = page.getByRole('tabpanel', { name: /^Check/ });
  for (const words of [
    'Text is empty',
    'A gallery is empty',
    'A quote is empty',
  ])
    await expect(checkPanel.getByText(words).first()).toBeVisible();
  await expect(checkPanel.getByText(/ is empty$/)).toHaveCount(5);

  await openBlocks(page);
  const list = blockList(page);
  const fill = async (index: number, words: string) => {
    const item = list.locator('li[data-block]').nth(index);
    await item.locator('[data-block-handle]').click();
    await item.locator('[data-field="text"]').fill(words);
    await item.locator('[data-block-handle]').click();
  };
  await fill(0, 'My work');
  // The empty gallery goes without a question: nothing in it to lose.
  await list.getByRole('button', { name: 'Remove Gallery' }).click();
  await expect(list.locator('li[data-block]')).toHaveCount(4);
  await expect(publishButton(page)).toHaveText('Publish · 3 to fix');
  await fill(1, 'About me');
  await fill(2, 'I make songs about home.');
  await fill(3, 'Sang like home.');
  await expect(publishButton(page)).toHaveText('Publish');
  await savedWhere(page, (d) =>
    blocksOf(d).every((b) => (b.text ?? '').length > 0),
  );
  await publishButton(page).click();
  const confirm = page.getByRole('dialog', { name: 'Publish your page?' });
  await confirm.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(bar(page).getByRole('status')).toHaveText('Published');
});

test('a page with blocks never sees the offer, and switching style never adds or moves blocks', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  await setPlan(who.handle, 'pro');
  await saveDraft(page, { style: 'creator', blocks: [PARAGRAPH] });
  await openEditor(page);
  await expect(card(page, 'Creator')).toHaveAttribute('aria-checked', 'true');
  await expect(startButton(page)).toHaveCount(0);
  await openBlocks(page);
  await expect(startButton(page)).toHaveCount(0);

  // The starter blocks, then two switches: same ids, same order, nothing added.
  await saveDraft(page, { style: 'creator', blocks: [] });
  await openEditor(page);
  await startButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  const ids = blocksOf((await savedStudio(page)).draft).map((b) => b.id);
  for (const [name, id] of [
    ['Professional', 'professional'],
    ['Clear', 'clear'],
  ] as const) {
    await card(page, name).click();
    // The other new style doesn't offer its starter: the page isn't empty.
    await expect(startButton(page)).toHaveCount(0);
    await savedWhere(
      page,
      (d) =>
        d.style === id &&
        blocksOf(d)
          .map((b) => b.id)
          .join() === ids.join(),
    );
  }
});

test('"No thanks" hides the offer until the editor is opened again', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'creator');
  await openEditor(page);
  await noThanks(panel(page, 'Style')).click();
  await expect(starterCard(page)).toHaveCount(0);
  // Focus stays in the tab.
  await expect(card(page, 'Creator')).toBeFocused();
  // Hidden for the session: on the Blocks tab, and on Professional too.
  await openBlocks(page);
  await expect(page.getByText('No blocks yet. Add one below.')).toBeVisible();
  await expect(starterCard(page)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Style' }).click();
  await card(page, 'Professional').click();
  await expect(card(page, 'Professional')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(starterCard(page)).toHaveCount(0);
  // Nothing was added or stored.
  await savedWhere(page, (d) => d.style === 'professional');
  expect(blocksOf((await savedStudio(page)).draft)).toEqual([]);
  // Opening the editor again offers it again.
  await openEditor(page);
  await expect(startButton(panel(page, 'Style'))).toBeVisible();
  await expect(startButton(page)).toHaveAccessibleDescription(
    PROFESSIONAL_LINE,
  );
});

test('pressing "Start with this layout" twice adds the blocks once', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'creator');
  await openEditor(page);
  // Two presses in one task, before React draws again: the second sees the first one's blocks.
  await startButton(page).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  await undoButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 0);
  await expect(undoButton(page)).toHaveAccessibleName('Undo');

  // A double click. The offer goes and the accent swatches move up under the pointer: the second
  // click is the same press and lands on nothing (no accent chosen, one step).
  await startButton(page).dblclick();
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: starter layout added',
  );
  expect((await savedStudio(page)).draft.accent).toBeNull();
  await undoButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 0);
  await expect(undoButton(page)).toHaveAccessibleName('Undo');

  // The same in the Blocks tab: the first new block, now under the pointer, stays closed.
  await openBlocks(page);
  await startButton(panel(page, 'Blocks')).dblclick();
  await expect(blockList(page).locator('li[data-block]')).toHaveCount(5);
  await expect(
    blockList(page).locator('[data-block-handle]').first(),
  ).toHaveAttribute('aria-expanded', 'false');
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  await undoButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 0);
  await page.getByRole('tab', { name: 'Style' }).click();

  // Pressed while a save is on its way: the first press's save is held, undo, press again.
  const held: Route[] = [];
  const sent: Request[] = [];
  await page.route(`${API_ORIGIN}/v1/me/studio/draft`, (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    sent.push(route.request());
    if (held.length === 0) {
      held.push(route);
      return;
    }
    return route.fallback();
  });
  await startButton(page).click();
  await expect.poll(() => held.length).toBe(1);
  await expect(bar(page).getByRole('status')).toHaveText('Saving…');
  await undoButton(page).click();
  await startButton(page).click();
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: starter layout added',
  );
  await held[0]!.fallback();
  await page.unroute(`${API_ORIGIN}/v1/me/studio/draft`);
  await savedWhere(page, (d) => blocksOf(d).length === 5);
  await openBlocks(page);
  await expect(blockList(page).locator('li[data-block]')).toHaveCount(5);
  // One undo empties the page; the undo of the first press was its own step.
  await undoButton(page).click();
  await savedWhere(page, (d) => blocksOf(d).length === 0);
  await expect(blockList(page)).toHaveCount(0);
  expect(sent.length).toBeGreaterThanOrEqual(1);
});

test('the Blocks tab’s empty state offers the same layout', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'professional');
  await openEditor(page);
  await openBlocks(page);
  const blocks = panel(page, 'Blocks');
  await expect(blocks.getByText('No blocks yet. Add one below.')).toBeVisible();
  const start = startButton(blocks);
  await expect(start).toHaveAccessibleDescription(PROFESSIONAL_LINE);
  await start.click();
  await expect(blockList(page).locator('li[data-block]')).toHaveCount(6);
  // Focus lands on the first new block.
  await expect(
    blockList(page)
      .locator('li[data-block]')
      .first()
      .locator('[data-block-handle]'),
  ).toBeFocused();
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: starter layout added',
  );
  await savedWhere(
    page,
    (d) => JSON.stringify(shapes(d)) === JSON.stringify(PROFESSIONAL),
  );
});

test('Free never sees the offer', async ({ page }, testInfo) => {
  // A Free person previewing Creator.
  await signUpRecipient(page, testInfo, { live: false });
  await openEditor(page);
  await card(page, 'Creator').click();
  await expect(bar(page).getByRole('status')).toHaveText(
    'Previewing a Pro style: not saved',
  );
  await expect(startButton(page)).toHaveCount(0);
  await openBlocks(page);
  await expect(page.getByText('No blocks yet. Add one below.')).toBeVisible();
  await expect(startButton(page)).toHaveCount(0);
});

test('a lapsed page on Creator with no blocks never sees the offer', async ({
  page,
}, testInfo) => {
  const who = await proOn(page, testInfo, 'creator');
  await setPlan(who.handle, 'free');
  await openEditor(page);
  await expect(card(page, 'Creator')).toHaveAttribute('aria-checked', 'true');
  await expect(startButton(page)).toHaveCount(0);
  await openBlocks(page);
  await expect(startButton(page)).toHaveCount(0);
});

test('the placeholders show in the starter headings and are not saved', async ({
  page,
}, testInfo) => {
  await proOn(page, testInfo, 'professional');
  await openEditor(page);
  const bodies: { draft: Record<string, unknown> }[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      request.url() === `${API_ORIGIN}/v1/me/studio/draft`
    )
      bodies.push(request.postDataJSON());
  });
  await startButton(page).click();
  await expect
    .poll(() => bodies.length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  const headings = blocksOf(bodies.at(-1)!.draft).filter(
    (b) => b.variant === 'heading',
  );
  expect(headings.map((b) => b.text)).toEqual(['', '', '']);
  expect(JSON.stringify(bodies)).not.toContain('e.g.');

  await openBlocks(page);
  const items = blockList(page).locator('li[data-block]');
  const hints = ['e.g. About me', 'e.g. My portfolio', 'e.g. Work with me'];
  for (const [i, at] of [0, 2, 4].entries()) {
    const item = items.nth(at);
    await item.locator('[data-block-handle]').click();
    const input = item.locator('input[data-field="text"]');
    await expect(input).toHaveAttribute('placeholder', hints[i]!);
    await expect(input).toHaveValue('');
    // The hint is readable: the placeholder colour at 4.5:1 on the field.
    await look(async () =>
      expect(await placeholderContrast(input)).toBeGreaterThanOrEqual(4.5),
    );
    await item.locator('[data-block-handle]').click();
  }
  // The paragraph has no hint.
  const paragraph = items.nth(1);
  await paragraph.locator('[data-block-handle]').click();
  await expect(
    paragraph.locator('textarea[data-field="text"]'),
  ).not.toHaveAttribute('placeholder', /./);
});

/** The placeholder's colour against the field's background (both opaque in the editor). */
const placeholderContrast = (input: Locator) =>
  input.evaluate((el) => {
    const rgb = (c: string) =>
      (/rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)/.exec(c) ?? [])
        .slice(1)
        .map(Number);
    const lum = (c: string) =>
      rgb(c)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const fg = lum(getComputedStyle(el, '::placeholder').color);
    const bg = lum(getComputedStyle(el).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });

for (const width of [390, 1440])
  test(`axe is clean on the starter card at ${width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width < 1024 ? 844 : 900 });
    await proOn(page, testInfo, 'creator');
    await openEditor(page);
    await expect(startButton(panel(page, 'Style'))).toBeVisible();
    await expectAccessible(page);
    await openBlocks(page);
    await expect(startButton(panel(page, 'Blocks'))).toBeVisible();
    await expectAccessible(page);
  });

/**
 * The owner's design rules (28 Nov) for the card and its buttons: readable, 44 px targets, nothing
 * clipped and no sideways scroll at any width (720 is a 1440 window at 200% zoom), no layout
 * shift once the editor shows, no motion when reduced, and a visible card and buttons in forced
 * colours.
 */
const targets = (scope: Locator) =>
  scope.getByRole('button').evaluateAll((all) =>
    all.map((el) => {
      const box = el.getBoundingClientRect();
      return {
        name: el.textContent,
        width: Math.round(box.width),
        height: Math.round(box.height),
        fits: el.scrollWidth <= el.clientWidth + 1,
      };
    }),
  );

for (const width of [320, 390, 430, 720, 1024])
  test(`the starter card fits and reads at ${width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width < 720 ? 844 : 900 });
    await proOn(page, testInfo, 'professional');
    await openEditor(page);
    for (const tab of ['Style', 'Blocks'] as const) {
      if (tab === 'Blocks') await openBlocks(page);
      const starter = starterCard(page);
      await expect(starter).toBeVisible();
      await starter.scrollIntoViewIfNeeded();
      expect(await geometryProblems(page, '.pst-starter')).toEqual([]);
      await look(async () =>
        expect(await contrastProblems(page, '.pst-starter')).toEqual([]),
      );
      const box = (await starter.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(
        await page.evaluate(() => document.documentElement.clientWidth),
      );
      for (const t of await targets(starter)) {
        expect(t.height, `${t.name} height`).toBeGreaterThanOrEqual(44);
        expect(t.width, `${t.name} width`).toBeGreaterThanOrEqual(44);
        expect(t.fits, `${t.name} fits`).toBe(true);
      }
    }
  });

test('the starter card: no layout shift, no motion when reduced, and visible in forced colours', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await proOn(page, testInfo, 'creator');
  await page.addInitScript(() => {
    (window as unknown as { shifts: number }).shifts = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      })[]) {
        const inCard = entry.sources?.some((s) =>
          (s.node as Element | null)?.closest?.('.pst-starter, .pst-section'),
        );
        if (!entry.hadRecentInput && inCard)
          (window as unknown as { shifts: number }).shifts += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await openEditor(page);
  const starter = starterCard(page);
  await expect(starter).toBeVisible();
  const before = await starter.boundingBox();
  await page.waitForTimeout(1500);
  expect(await starter.boundingBox()).toEqual(before);
  expect(
    await page.evaluate(() => (window as unknown as { shifts: number }).shifts),
  ).toBeLessThan(0.01);

  // Reduced motion: nothing on the card animates.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const motion = await starter.evaluate((el) =>
    [el, ...el.querySelectorAll('*')].map((n) => {
      const s = getComputedStyle(n);
      return Math.max(
        ...s.transitionDuration.split(',').map(parseFloat),
        ...s.animationDuration.split(',').map(parseFloat),
      );
    }),
  );
  expect(Math.max(...motion)).toBeLessThan(0.001);

  // Forced colours: the card keeps an edge and both buttons stay visible with their words.
  await page.emulateMedia({ forcedColors: 'active' });
  expect(
    await starter.evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.borderTopStyle, parseFloat(s.borderTopWidth) >= 1];
    }),
  ).toEqual(['solid', true]);
  await expect(startButton(starter)).toBeVisible();
  await expect(noThanks(starter)).toBeVisible();
  await expectAccessible(page);
});
