import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';
import { designTests, interactionLatency } from './studio-probes';
import { TEMPLATE_COPY } from '../../packages/contracts/src/template-copy';
import { STUDIO_STYLES } from '../../packages/contracts/src/studio-styles';
import { STUDIO_TEMPLATE_IDS } from '../../packages/contracts/src/studio-templates';
import { linkKey } from '../../packages/contracts/src/social-links';

// The Templates section of Page Studio's Style tab (templates design 2026-11-28 §9, §10.1, §13;
// plan Task 8). A template applies at once, as one undo step, and never touches the person's
// photo, bio, links or blocks. With a template on its own style, Pro chooses the Tip wording and
// each link's words from lists. Every word here comes from TEMPLATE_COPY, so the test follows the
// owner's wording wherever it changes. The `page_studio` switch is on in the e2e stack.

const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };

// Sign-up, saves and the design probes take a while on a busy machine.
test.describe.configure({ timeout: 120_000 });

const MUSICIAN = TEMPLATE_COPY.name.musician;
const PERSONAL = TEMPLATE_COPY.name.personal;
const SPOTIFY = 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb';
const INSTAGRAM = 'https://www.instagram.com/kemi.sings';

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

async function setLinks(page: Page, urls: { platform: string; url: string }[]) {
  const saved = await page.request.put(`${API_ORIGIN}/v1/me/links`, {
    headers,
    data: { links: urls, show: true },
  });
  expect(saved.status(), await saved.text()).toBe(200);
}

async function myProfile(page: Page) {
  const mine = await page.request.get(`${API_ORIGIN}/v1/me/profile`);
  expect(mine.status()).toBe(200);
  return (await mine.json()).data;
}

/** A new person on Pro, with `draft` saved over the default one. */
async function proWith(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  draft: Record<string, unknown> = {},
  links: { platform: string; url: string }[] = [],
) {
  const who = await signUpRecipient(page, testInfo, { live: false });
  await setPlan(who.handle, 'pro');
  if (links.length) await setLinks(page, links);
  if (Object.keys(draft).length) await saveDraft(page, draft);
  return who;
}

const PARAGRAPH = {
  id: 'tpled001',
  kind: 'text',
  variant: 'paragraph',
  text: 'New single out Friday.',
};
/** Musician on its own style, as applying it leaves the draft. */
const MUSICIAN_DOC = {
  style: 'creator',
  accent: 'rose',
  mode: 'dark',
  cover: 'yours',
  template: 'musician',
  tipLabel: null,
};

const bar = (page: Page) => page.locator('.pst-bar');
const undoButton = (page: Page) =>
  bar(page).getByRole('button', { name: /^Undo/ });
const section = (page: Page) => page.locator('.pst-tpl');
const templates = (page: Page) =>
  page.getByRole('radiogroup', { name: 'Start from a template' });
const templateCard = (page: Page, name: string) =>
  templates(page).getByRole('radio', { name, exact: true });
const styleCard = (page: Page, name: string) =>
  page
    .getByRole('radiogroup', { name: 'Style', exact: true })
    .getByRole('radio', { name: new RegExp(`^${name},`) });
const tipGroup = (page: Page) =>
  page.getByRole('radiogroup', { name: 'Tip button wording' });
const rowSelect = (page: Page, site: string) =>
  page.getByRole('combobox', { name: `Words for your ${site} link` });
const previewPage = (page: Page) =>
  page.frameLocator('iframe[title="Preview of your page"]').locator('.studio');

async function openEditor(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(templates(page)).toBeVisible();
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

const templateFields = (draft: Record<string, unknown>) => ({
  template: draft.template ?? null,
  tipLabel: draft.tipLabel ?? null,
  linkLabels: draft.linkLabels ?? null,
});

test('applying Musician changes style, accent and mode as one undo step, and leaves blocks, links, photo and bio untouched', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [PARAGRAPH] }, [
    { platform: 'spotify', url: SPOTIFY },
    { platform: 'instagram', url: INSTAGRAM },
  ]);
  const profileBefore = await myProfile(page);
  await openEditor(page);
  await expect(templateCard(page, 'No template')).toBeChecked();

  await templateCard(page, MUSICIAN).click();
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(previewPage(page)).toHaveAttribute('data-style', 'creator');
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
  await savedWhere(page, (d) => d.template === 'musician');
  const draft = (await savedStudio(page)).draft;
  expect(draft).toMatchObject({ ...MUSICIAN_DOC, blocks: [PARAGRAPH] });
  // No labels are stored on a page that already has links (§9.2).
  expect(draft.linkLabels).toBeUndefined();
  const profileAfter = await myProfile(page);
  for (const key of ['links', 'bio', 'avatarPath', 'displayName', 'cover'])
    expect(profileAfter[key], key).toEqual(profileBefore[key]);

  // One step: a single undo takes style, accent, mode and the template back together.
  await undoButton(page).click();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await savedWhere(page, (d) => d.style === 'clear' && !('template' in d));
  expect((await savedStudio(page)).draft).toMatchObject({
    style: 'clear',
    accent: null,
    mode: 'light',
    blocks: [PARAGRAPH],
  });
});

test('a tap moves focus to the status line "Musician applied. Undo"; its Undo puts focus back on the card it returns to', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo);
  await openEditor(page);
  await templateCard(page, MUSICIAN).click();
  const line = section(page).locator('.pst-tpl__applied');
  await expect(line).toBeFocused();
  await expect(line).toHaveText(`${MUSICIAN} applied. Undo`);
  // Personal over Musician, then the line's Undo: Musician is checked again and has focus
  // (review T8-I1: not the first card in the group).
  await templateCard(page, PERSONAL).click();
  await expect(line).toBeFocused();
  await expect(line).toHaveText(`${PERSONAL} applied. Undo`);
  await line.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(line).toHaveCount(0);
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(templateCard(page, MUSICIAN)).toBeFocused();
});

test('arrow keys apply the next card and keep focus in the group; Space and Enter move it to the status line', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo);
  await openEditor(page);
  // Card order: No template, then STUDIO_TEMPLATE_IDS (ruling T8-I3; WCAG 3.2.2).
  const names = [
    'No template',
    ...STUDIO_TEMPLATE_IDS.map((t) => TEMPLATE_COPY.name[t]),
  ];
  const nameAt = (i: number): string => names[i] ?? `card ${i}`;
  const line = section(page).locator('.pst-tpl__applied');
  const status = section(page).getByRole('status');
  await templateCard(page, nameAt(0)).focus();
  for (const i of [1, 2]) {
    await page.keyboard.press('ArrowRight');
    await expect(templateCard(page, nameAt(i))).toBeChecked();
    await expect(templateCard(page, nameAt(i))).toBeFocused();
    // The live region still says it.
    await expect(status).toContainText(`${nameAt(i)} applied.`);
  }
  await expect(line).not.toBeFocused();
  // Space on an unchecked card applies it and moves focus to the line.
  await templateCard(page, nameAt(4)).focus();
  await page.keyboard.press('Space');
  await expect(templateCard(page, nameAt(4))).toBeChecked();
  await expect(line).toBeFocused();
  await expect(line).toHaveText(`${nameAt(4)} applied. Undo`);
  // So does Enter.
  await templateCard(page, nameAt(5)).focus();
  await page.keyboard.press('Enter');
  await expect(templateCard(page, nameAt(5))).toBeChecked();
  await expect(line).toBeFocused();
  await expect(line).toHaveText(`${nameAt(5)} applied. Undo`);
});

test('the starter offer shows only on an empty Pro draft, as "Add the Musician blocks"', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { blocks: [] });
  await openEditor(page);
  const add = page.getByRole('button', {
    name: `Add the ${MUSICIAN} blocks`,
    exact: true,
  });
  await expect(add).toHaveCount(0);
  await templateCard(page, MUSICIAN).click();
  await expect(add).toBeVisible();
  await expect(add).toHaveAccessibleDescription(
    'Adds 5 empty blocks you can fill in or remove. Nothing on your page moves.',
  );
  await add.click();
  await expect(add).toHaveCount(0);
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: starter layout added',
  );
  await savedWhere(
    page,
    (d) =>
      JSON.stringify(
        (d.blocks as { kind: string; variant?: string }[]).map(
          (b) => b.variant ?? b.kind,
        ),
      ) ===
      JSON.stringify(['heading', 'gallery', 'heading', 'events', 'quote']),
  );
  // A page with blocks never gets the offer, on any template.
  await templateCard(page, PERSONAL).click();
  await expect(templateCard(page, PERSONAL)).toBeChecked();
  await expect(
    page.getByRole('button', { name: `Add the ${PERSONAL} blocks` }),
  ).toHaveCount(0);
});

test('starter hints come back after a reload', async ({ page }, testInfo) => {
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [] });
  await openEditor(page);
  await page
    .getByRole('button', { name: `Add the ${MUSICIAN} blocks`, exact: true })
    .click();
  await savedWhere(page, (d) => (d.blocks as unknown[]).length === 5);
  const hints = [
    TEMPLATE_COPY.hint['my-music'],
    TEMPLATE_COPY.hint['upcoming-shows'],
  ];
  const check = async () => {
    await page.getByRole('tab', { name: 'Blocks' }).click();
    const items = page
      .getByRole('list', { name: 'Your blocks' })
      .locator('li[data-block]');
    for (const [i, at] of [0, 2].entries()) {
      const item = items.nth(at);
      await item.locator('[data-block-handle]').click();
      await expect(item.locator('input[data-field="text"]')).toHaveAttribute(
        'placeholder',
        hints[i]!,
      );
      await item.locator('[data-block-handle]').click();
    }
  };
  await check();
  // The hints are never stored.
  expect(JSON.stringify((await savedStudio(page)).draft)).not.toContain('e.g.');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await check();
});

test('a label swap saves, undoes and discards correctly', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [] }, [
    { platform: 'spotify', url: SPOTIFY },
  ]);
  await publishNow(page);
  await openEditor(page);
  const select = rowSelect(page, 'Spotify');
  await expect(select).toHaveValue('');
  await select.selectOption({ label: TEMPLATE_COPY.link['listen-spotify'] });
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: link words changed',
  );
  await savedWhere(page, (d) =>
    JSON.stringify(d.linkLabels ?? []).includes('listen-spotify'),
  );
  // Undo puts the site's own words back.
  await undoButton(page).click();
  await expect(select).toHaveValue('');
  await savedWhere(page, (d) => !('linkLabels' in d));
  // The one-tap suggestion, then Discard: back to the published page, which has no label.
  await section(page)
    .getByRole('button', {
      name: `Use '${TEMPLATE_COPY.link['listen-spotify']}'`,
    })
    .click();
  await expect(select).toHaveValue('listen-spotify');
  await savedWhere(page, (d) => 'linkLabels' in d);
  await bar(page).getByRole('button', { name: 'Discard changes' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard changes' })
    .click();
  await expect(select).toHaveValue('');
  await savedWhere(page, (d) => !('linkLabels' in d));
});

test('changing template drops out-of-list labels with the notice', async ({
  page,
}, testInfo) => {
  await proWith(
    page,
    testInfo,
    {
      ...MUSICIAN_DOC,
      blocks: [],
      linkLabels: [{ link: linkKey(SPOTIFY), label: 'listen-spotify' }],
    },
    [{ platform: 'spotify', url: SPOTIFY }],
  );
  await openEditor(page);
  await expect(rowSelect(page, 'Spotify')).toHaveValue('listen-spotify');
  await templateCard(page, PERSONAL).click();
  await expect(section(page).getByRole('status')).toContainText(
    "1 link label goes back to the site's own words.",
  );
  await savedWhere(page, (d) => d.template === 'personal');
  expect((await savedStudio(page)).draft.linkLabels).toBeUndefined();
  // One step: undo brings Musician and its label back.
  await undoButton(page).click();
  await expect(rowSelect(page, 'Spotify')).toHaveValue('listen-spotify');
});

test('No template clears the fields', async ({ page }, testInfo) => {
  await proWith(page, testInfo, {
    ...MUSICIAN_DOC,
    blocks: [PARAGRAPH],
    tipLabel: 'support-my-music',
  });
  await openEditor(page);
  await templateCard(page, 'No template').click();
  await expect(tipGroup(page)).toHaveCount(0);
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template removed');
  await savedWhere(page, (d) => !('template' in d));
  const draft = (await savedStudio(page)).draft;
  expect(templateFields(draft)).toEqual({
    template: null,
    tipLabel: null,
    linkLabels: null,
  });
  // The look stays as it is.
  expect(draft).toMatchObject({
    style: 'creator',
    accent: 'rose',
    mode: 'dark',
    blocks: [PARAGRAPH],
  });
});

test('the Tip wording is a native radio group, each previewed with ₦2,000', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [] });
  await openEditor(page);
  const group = tipGroup(page);
  const first = group.getByRole('radio').first();
  await expect(first).toBeChecked();
  await expect(group.locator('input[type="radio"]')).toHaveCount(
    await group.getByRole('radio').count(),
  );
  // Creator's Tip shows the chosen line; line 2 and the amount sit under it (final review I-1).
  const wording = TEMPLATE_COPY.tip['support-my-music'].line;
  await group.getByRole('radio', { name: wording }).check();
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: tip wording changed',
  );
  await savedWhere(page, (d) => d.tipLabel === 'support-my-music');
});

// Final review I-1 (ruling T4-d): each wording option reads exactly as the preview's Tip draws it
// at ₦2,000. Creator: the chosen line. Professional: "label · amount" where it fits the pill, else
// the label alone.
test('each Tip wording option reads as the page draws the Tip', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { blocks: [] });
  await openEditor(page);
  const tip = previewPage(page).locator(
    '.studio-tip .composer-action .composer-submit',
  );
  const drawn = (skin: string) =>
    (skin === 'creator'
      ? tip.locator('.tip-skin__line').first()
      : tip.locator('.tip-skin__words')
    ).evaluate((el) =>
      (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
    );
  const seen: Record<string, string[]> = {};
  for (const id of ['musician', 'seller', 'creative', 'consultant'] as const) {
    const skin = id === 'musician' ? 'creator' : 'professional';
    await templateCard(page, TEMPLATE_COPY.name[id]).click();
    await expect(templateCard(page, TEMPLATE_COPY.name[id])).toBeChecked();
    const options = tipGroup(page).locator('label');
    const count = await options.count();
    expect(count, id).toBeGreaterThan(1);
    seen[id] = [];
    for (let i = 0; i < count; i++) {
      const option = options.nth(i);
      const text = (await option.innerText()).trim();
      await option.getByRole('radio').check();
      await expect(option.getByRole('radio')).toBeChecked();
      await expect.poll(() => drawn(skin), `${id}: ${text}`).toBe(text);
      seen[id].push(text);
    }
  }
  // The ones the review found misstated: the default wordings and the label-only pills.
  expect(seen.musician![0]).toBe(TEMPLATE_COPY.tip['tip-the-artist'].line);
  expect(seen.seller).toEqual([
    'Support our brand',
    'Send a ₦2,000 tip',
    'Say thank you · ₦2,000',
  ]);
  expect(seen.creative).toEqual([
    'Support my art',
    'Send a ₦2,000 tip',
    'Appreciate my work',
  ]);
  expect(seen.consultant).toEqual([
    'Send a ₦2,000 tip',
    'Say thank you · ₦2,000',
    'Appreciate my work',
  ]);
});

test('the changed-URL notice shows once on the next Studio open', async ({
  page,
}, testInfo) => {
  await proWith(
    page,
    testInfo,
    {
      ...MUSICIAN_DOC,
      blocks: [],
      linkLabels: [{ link: linkKey(SPOTIFY), label: 'listen-spotify' }],
    },
    [{ platform: 'spotify', url: SPOTIFY }],
  );
  // The link's URL changes in Settings (the links API).
  await setLinks(page, [
    {
      platform: 'spotify',
      url: 'https://open.spotify.com/artist/0abcdEFGH123',
    },
  ]);
  const notice = 'Your link to Spotify changed. Choose its label again.';
  await openEditor(page);
  await expect(section(page).getByRole('status')).toContainText(notice);
  await expect(rowSelect(page, 'Spotify')).toHaveValue('');
  // An edit: the next Pro save drops the stale label.
  await page
    .getByRole('radiogroup', { name: 'Appearance', exact: true })
    .getByRole('radio', { name: 'Light', exact: true })
    .click();
  await savedWhere(page, (d) => d.mode === 'light' && !('linkLabels' in d));
  await openEditor(page);
  await expect(rowSelect(page, 'Spotify')).toBeVisible();
  await expect(section(page)).not.toContainText(notice);
});

// Final review M-3: the notice asks for a choice only Pro can make (the pickers are Pro only).
test('on Free the changed-URL notice does not show', async ({
  page,
}, testInfo) => {
  const who = await proWith(
    page,
    testInfo,
    {
      ...MUSICIAN_DOC,
      blocks: [],
      linkLabels: [{ link: linkKey(SPOTIFY), label: 'listen-spotify' }],
    },
    [{ platform: 'spotify', url: SPOTIFY }],
  );
  await setLinks(page, [
    {
      platform: 'spotify',
      url: 'https://open.spotify.com/artist/0abcdEFGH123',
    },
  ]);
  await setPlan(who.handle, 'free');
  await openEditor(page);
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(section(page)).not.toContainText(
    'Your link to Spotify changed. Choose its label again.',
  );
  await expect(rowSelect(page, 'Spotify')).toHaveCount(0);
});

// Final review M-2: the save drops the stale label, but the step is named for what the person did.
test('after a link changes, picking Blue is named "accent changed to Blue"', async ({
  page,
}, testInfo) => {
  await proWith(
    page,
    testInfo,
    {
      ...MUSICIAN_DOC,
      blocks: [],
      linkLabels: [{ link: linkKey(SPOTIFY), label: 'listen-spotify' }],
    },
    [{ platform: 'spotify', url: SPOTIFY }],
  );
  await setLinks(page, [
    {
      platform: 'spotify',
      url: 'https://open.spotify.com/artist/0abcdEFGH123',
    },
  ]);
  await openEditor(page);
  await page
    .getByRole('radiogroup', { name: 'Accent', exact: true })
    .getByRole('radio', { name: 'Blue', exact: true })
    .click();
  await expect(undoButton(page)).toHaveAccessibleName(
    'Undo: accent changed to Blue',
  );
  await savedWhere(page, (d) => d.accent === 'blue' && !('linkLabels' in d));
  // Undo takes back the accent; the stale label stays gone.
  await undoButton(page).click();
  await savedWhere(page, (d) => d.accent === 'rose' && !('linkLabels' in d));
});

test('switching style hides the template and says where its wording shows; switching back restores the labels', async ({
  page,
}, testInfo) => {
  await proWith(
    page,
    testInfo,
    {
      ...MUSICIAN_DOC,
      blocks: [],
      tipLabel: 'support-my-music',
      linkLabels: [{ link: linkKey(SPOTIFY), label: 'listen-spotify' }],
    },
    [{ platform: 'spotify', url: SPOTIFY }],
  );
  await openEditor(page);
  await expect(rowSelect(page, 'Spotify')).toHaveValue('listen-spotify');
  await styleCard(page, 'Clear').click();
  const hidden = `Your ${MUSICIAN} wording shows when you use ${STUDIO_STYLES.creator.name}.`;
  await expect(section(page)).toContainText(hidden);
  await expect(tipGroup(page)).toHaveCount(0);
  await expect(rowSelect(page, 'Spotify')).toHaveCount(0);
  // Hidden, not chosen: no card is checked.
  await expect(templates(page).locator('input:checked')).toHaveCount(0);
  await savedWhere(
    page,
    (d) => d.style === 'clear' && d.template === 'musician',
  );

  await styleCard(page, 'Creator').click();
  await expect(section(page)).not.toContainText(hidden);
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(rowSelect(page, 'Spotify')).toHaveValue('listen-spotify');
  await expect(
    tipGroup(page).getByRole('radio', {
      name: TEMPLATE_COPY.tip['support-my-music'].line,
    }),
  ).toBeChecked();
});

test('re-applying a template a style switch hid is named "Undo: template applied"', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, {
    ...MUSICIAN_DOC,
    style: 'clear',
    blocks: [],
  });
  await openEditor(page);
  await templateCard(page, MUSICIAN).click();
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
});

test('a double tap and a tap during a held save apply the template once, as one undo step', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [] });
  await openEditor(page);
  // A double tap is one step.
  await templateCard(page, MUSICIAN).dblclick();
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
  await undoButton(page).click();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await expect(styleCard(page, 'Clear')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await savedWhere(page, (d) => d.style === 'clear');

  // A tap while the save is held is one step too: the first PUT waits for the test.
  const held: Route[] = [];
  const hold = (route: Route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    held.push(route);
  };
  await page.route('**/v1/me/studio/draft', hold);
  await templateCard(page, MUSICIAN).click();
  await expect.poll(() => held.length, { timeout: 15_000 }).toBe(1);
  await templateCard(page, MUSICIAN).click({ force: true });
  await held[0]!.continue();
  await page.unroute('**/v1/me/studio/draft', hold);
  await savedWhere(page, (d) => d.template === 'musician');
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
  await undoButton(page).click();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await savedWhere(page, (d) => d.style === 'clear' && !('template' in d));
});

/** The CSS rules a document holds for `style`'s page (its sheet is loaded). */
const hasSheet = (frame: Locator, style: string) =>
  frame.evaluate(
    (_, style) =>
      [...document.styleSheets].some((sheet) => {
        try {
          return [...sheet.cssRules].some((rule) =>
            rule.cssText.includes(`.studio[data-style="${style}"]`),
          );
        } catch {
          return false;
        }
      }),
    style,
  );

test('"apply template" meets 200 ms INP on the throttled profile with both sheets preloaded', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [PARAGRAPH] });
  await openEditor(page);
  const frameRoot = page
    .frameLocator('iframe[title="Preview of your page"]')
    .locator('body');
  // Before any tap, the preview holds Creator's and Professional's sheets.
  for (const style of ['creator', 'professional'])
    await expect.poll(() => hasSheet(frameRoot, style)).toBe(true);
  const musician = templateCard(page, MUSICIAN);
  const personal = templateCard(page, PERSONAL);
  const ms = await interactionLatency(page, async () => {
    // Each sample applies a template the page doesn't show yet.
    await ((await musician.isChecked()) ? personal : musician).click();
  });
  expect(ms).toBeLessThan(200);
});

/**
 * Rules on the editor's page that read the document with `html:has(…)` / `body:has(…)` and style
 * an element named only by its tag or a pseudo-class (`.footer-nav a`, `.site-footer
 * :focus-visible`). Chrome re-checks those `:has()` on every inline style, focus or node change
 * anywhere in the page, and then restyles every element such a rule could name: every link, span
 * or the whole page, not just the footer's. That restyle was most of "apply template"'s INP. A
 * class, id or attribute on the styled element (`a:where([href])`) keeps it to that element.
 */
const tagOnlyDocumentHasRules = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    /** `t` split where `at` says, outside brackets and parentheses. */
    const split = (t: string, at: RegExp) => {
      const parts: string[] = [];
      let depth = 0;
      let cur = '';
      for (const c of t) {
        if (c === '(' || c === '[') depth += 1;
        if (c === ')' || c === ']') depth -= 1;
        if (depth === 0 && at.test(c)) {
          if (cur.trim()) parts.push(cur.trim());
          cur = '';
        } else cur += c;
      }
      return cur.trim() ? [...parts, cur.trim()] : parts;
    };
    /** `t` with every bracket's inside dropped: `a:not(.b)[x]` → `a:not()[]`. */
    const shallow = (t: string) => {
      let r = '';
      let depth = 0;
      for (const c of t) {
        if (c === ')' || c === ']') depth -= 1;
        if (depth === 0) r += c;
        if (c === '(' || c === '[') depth += 1;
      }
      return r;
    };
    /**
     * A class, id or attribute of its own, or in each of an :is()'s choices (Chrome reads those;
     * it reads nothing inside :where(), so `a:where([href])` is named by its tag alone).
     */
    const named = (compound: string): boolean =>
      /[.#[]/.test(shallow(compound)) ||
      [...compound.matchAll(/:is\(/g)].some((m) => {
        const from = m.index + m[0].length;
        let depth = 1;
        let end = from;
        while (end < compound.length && depth > 0) {
          if (compound[end] === '(') depth += 1;
          if (compound[end] === ')') depth -= 1;
          end += 1;
        }
        return split(compound.slice(from, end - 1), /,/).every(named);
      });
    const walk = (list: CSSRuleList) => {
      for (const rule of [...list]) {
        // Only rules in force on this screen (a print sheet's aren't).
        if (
          rule instanceof CSSMediaRule &&
          !matchMedia(rule.conditionText).matches
        )
          continue;
        if (
          rule instanceof CSSSupportsRule &&
          !CSS.supports(rule.conditionText)
        )
          continue;
        if (rule instanceof CSSStyleRule)
          for (const selector of split(rule.selectorText, /,/)) {
            const compounds = split(selector, /[\s>+~]/);
            // The document read with :has() (html, body, :root, or :is() of one), then the
            // element styled.
            const anchor = compounds[0] ?? '';
            if (
              compounds.length < 2 ||
              !/^(?:html|body|:root|:is\(\s*(?:html|body|:root))/.test(
                anchor,
              ) ||
              !anchor.includes(':has(')
            )
              continue;
            if (!named(compounds.at(-1)!))
              out.push(selector.replace(/\s+/g, ' '));
          }
        if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of [...document.styleSheets]) {
      try {
        walk(sheet.cssRules);
      } catch {
        // Another origin's sheet: none of ours.
      }
    }
    return out;
  });

test('no document :has() rule on the editor styles an element by its tag or a pseudo-class alone', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [PARAGRAPH] });
  await openEditor(page);
  expect(await tagOnlyDocumentHasRules(page)).toEqual([]);
});

test('cards at 320: names and descriptions at their caps fit and all cards share one height', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await proWith(page, testInfo);
  await openEditor(page);
  const cards = templates(page).locator('.pst-tcard');
  await expect(cards).toHaveCount(7);
  const read = await cards.evaluateAll((els) =>
    els.map((el) => {
      const text = [
        ...el.querySelectorAll('.pst-tcard__name, .pst-tcard__line'),
      ];
      return {
        height: Math.round(el.getBoundingClientRect().height),
        width: Math.round(el.getBoundingClientRect().width),
        clipped: text.filter(
          (t) =>
            t.scrollWidth > t.clientWidth + 1 ||
            t.scrollHeight > t.clientHeight + 1 ||
            getComputedStyle(t).textOverflow === 'ellipsis',
        ).length,
      };
    }),
  );
  expect(new Set(read.map((r) => r.height)).size).toBe(1);
  for (const r of read) {
    expect(r.clipped).toBe(0);
    expect(r.width).toBeGreaterThanOrEqual(104);
  }
  // The longest name and description render whole.
  const longest = (list: Record<string, string>) =>
    Object.values(list).reduce((a, b) => (b.length > a.length ? b : a));
  await expect(templates(page)).toContainText(longest(TEMPLATE_COPY.name));
  await expect(templates(page)).toContainText(longest(TEMPLATE_COPY.describe));
});

test('the selected card keeps a 2 px Highlight outline in forced colours', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(
    browserName === 'webkit',
    'WebKit, like Safari, has no forced-colours mode: it never swaps in system colours',
  );
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [] });
  await page.emulateMedia({ forcedColors: 'active' });
  await openEditor(page);
  const outline = (el: Locator) =>
    el.evaluate((art) => {
      const probe = document.createElement('span');
      probe.style.color = 'Highlight';
      document.body.append(probe);
      const highlight = getComputedStyle(probe).color;
      const canvasText =
        ((probe.style.color = 'CanvasText'), getComputedStyle(probe).color);
      probe.remove();
      const cs = getComputedStyle(art);
      return {
        width: cs.outlineWidth,
        style: cs.outlineStyle,
        highlight: cs.outlineColor === highlight,
        canvasText: cs.outlineColor === canvasText,
      };
    });
  const selected = templates(page).locator(
    '.pst-tcard[data-checked] .pst-tcard__art',
  );
  await expect(selected).toHaveCount(1);
  expect(await outline(selected)).toMatchObject({
    width: '2px',
    style: 'solid',
    highlight: true,
  });
  await expect(
    templates(page).locator('.pst-tcard[data-checked] .pst-card__check'),
  ).toBeVisible();
  const other = templates(page)
    .locator('.pst-tcard:not([data-checked]) .pst-tcard__art')
    .first();
  expect(await outline(other)).toMatchObject({
    width: '1px',
    style: 'solid',
    canvasText: true,
  });
});

test('cards scroll with snap on a phone and sit three to a row at 1440', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await proWith(page, testInfo);
  await openEditor(page);
  const strip = templates(page);
  expect(
    await strip.evaluate((el) => {
      const cs = getComputedStyle(el);
      const card = getComputedStyle(el.querySelector('.pst-tcard')!);
      return [
        cs.overflowX,
        cs.scrollSnapType,
        card.scrollSnapAlign,
        el.scrollWidth > el.clientWidth,
      ];
    }),
  ).toEqual(['auto', 'x mandatory', 'start', true]);
  // The page itself never scrolls sideways.
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  const tops = await strip
    .locator('.pst-tcard')
    .evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
  expect(tops.slice(0, 3).every((t) => t === tops[0])).toBe(true);
  expect(tops[3]).toBeGreaterThan(tops[0]!);
  expect(tops.slice(3, 6).every((t) => t === tops[3])).toBe(true);
});

test('reduced motion: card selection does not animate', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openEditor(page);
  await templateCard(page, MUSICIAN).click();
  const moving = await templates(page).evaluate((root) =>
    [root, ...root.querySelectorAll('*')].flatMap((el) => {
      const cs = getComputedStyle(el);
      // Reduced motion leaves every transition at 0.01 ms (globals.css): that is no motion.
      const timed = cs.transitionDuration
        .split(',')
        .some((d) => parseFloat(d) >= 0.001);
      return timed && cs.transitionProperty !== 'none'
        ? [`${el.className}: ${cs.transitionProperty}`]
        : [];
    }),
  );
  expect(moving).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter(
          (a) =>
            (a.effect as KeyframeEffect | null)?.target?.closest?.(
              '.pst-tcards',
            ) &&
            // Reduced motion's 0.01 ms transitions are no motion; WebKit lists them until
            // they end on the next frame.
            Number(a.effect?.getComputedTiming().duration) >= 1,
        ).length,
    ),
  ).toBe(0);
});

test('the Style tab passes axe with the Templates section open, at 390 and 1440', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [] }, [
    { platform: 'spotify', url: SPOTIFY },
  ]);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page);
    await expect(rowSelect(page, 'Spotify')).toBeVisible();
    await expectAccessible(page);
  }
});

test('designTests pass on the Style tab with the Templates section open', async ({
  page,
}, testInfo) => {
  test.setTimeout(400_000);
  await proWith(page, testInfo, { ...MUSICIAN_DOC, blocks: [PARAGRAPH] }, [
    { platform: 'spotify', url: SPOTIFY },
    { platform: 'instagram', url: INSTAGRAM },
  ]);
  const musician = (p: Page) => templateCard(p, MUSICIAN);
  const result = await designTests(page, '/dashboard/studio', {
    surface: {
      scope: '.pst-tpl',
      targets:
        '.pst-tcard__input, .pst-tpl__tip, .pst-tpl__select, .pst-tpl__use, .pst-tpl__add, .pst-tpl__undo',
      forced: [
        [
          'selected template card',
          '.pst-tcard[data-checked] .pst-tcard__art',
          true,
        ],
        ['template card', '.pst-tcard__art', true],
        ['Tip wording', '.pst-tpl__tip', true],
        ['row words', '.pst-tpl__select', true],
      ],
      frame: 'iframe[title="Preview of your page"]',
    },
    actions: [
      // "Apply template": each sample applies one the page doesn't show yet.
      async (p) =>
        ((await musician(p).isChecked())
          ? templateCard(p, PERSONAL)
          : musician(p)
        ).click(),
    ],
  });
  expect(result).toEqual({
    contrast: [],
    visibility: [],
    smoothness: [],
    fluidity: [],
  });
});

// From setup (templates design §10.2; plan Task 9, ruling T10): `?template=<id>` applies straight
// away only on a new empty page (Pro to the draft, Free as a preview). Any other page asks first,
// and nothing changes until the person says yes. Either way the editor drops `?template=`, so a
// reload neither applies nor asks again. An id outside the catalogue opens the editor as usual.

const confirmDialog = (page: Page) =>
  page.getByRole('dialog', { name: `Use the ${MUSICIAN} template?` });

/** Every draft save (PUT) the editor sends from here on. */
function draftSaves(page: Page) {
  const saves: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'PUT' &&
      request.url().startsWith(`${API_ORIGIN}/v1/me/studio/draft`)
    )
      saves.push(request.url());
  });
  return saves;
}

async function openFromSetup(page: Page, id: string) {
  await page.goto(`/dashboard/studio?template=${encodeURIComponent(id)}`);
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(templates(page)).toBeVisible();
}

test('on a new empty page the template applies straight away (Pro) or previews (Free)', async ({
  page,
  browser,
}, testInfo) => {
  await proWith(page, testInfo);
  await openFromSetup(page, 'musician');
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(confirmDialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
  await savedWhere(page, (d) => d.template === 'musician');
  expect((await savedStudio(page)).draft).toMatchObject({
    ...MUSICIAN_DOC,
    blocks: [],
  });

  // A new person on Free, on a new empty page: a preview (§9.4), and nothing is saved.
  const free = await (await browser.newContext()).newPage();
  await signUpRecipient(free, testInfo, { live: false });
  const before = await savedStudio(free);
  const saves = draftSaves(free);
  await openFromSetup(free, 'musician');
  await expect(templateCard(free, MUSICIAN)).toBeChecked();
  await expect(free.locator('.pst-bar__status')).toHaveText(
    'Previewing a Pro style: not saved',
  );
  await expect(free).toHaveURL(/\/dashboard\/studio$/);
  await expect(confirmDialog(free)).toHaveCount(0);
  await free.waitForTimeout(1500);
  expect(saves).toEqual([]);
  expect(JSON.stringify((await savedStudio(free)).draft)).toBe(
    JSON.stringify(before.draft),
  );
  await free.context().close();
});

test('on a page with content the confirm shows, and "Not now" leaves the draft byte-identical', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [PARAGRAPH] });
  const before = await savedStudio(page);
  const saves = draftSaves(page);
  await openFromSetup(page, 'musician');
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    'Your photo, bio, links and blocks stay as they are.',
  );
  // The safe answer has focus, so a stray Enter changes nothing.
  await expect(dialog.getByRole('button', { name: 'Not now' })).toBeFocused();
  await expect(
    dialog.getByRole('button', { name: 'Use template' }),
  ).toBeVisible();
  // Nothing changes while it asks.
  await expect(templateCard(page, 'No template')).toBeChecked();

  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(templateCard(page, 'No template')).toBeChecked();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  // Long enough for a save to have gone, were one coming (the editor saves after a short pause).
  await page.waitForTimeout(1500);
  expect(saves).toEqual([]);
  const after = await savedStudio(page);
  expect(JSON.stringify(after.draft)).toBe(JSON.stringify(before.draft));
  expect(after.rev).toBe(before.rev);
});

test('"Use template" applies as one undo step', async ({ page }, testInfo) => {
  await proWith(page, testInfo, { style: 'clear', blocks: [PARAGRAPH] });
  await openFromSetup(page, 'musician');
  await confirmDialog(page)
    .getByRole('button', { name: 'Use template' })
    .click();
  await expect(confirmDialog(page)).toHaveCount(0);
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(undoButton(page)).toHaveAccessibleName('Undo: template applied');
  await savedWhere(page, (d) => d.template === 'musician');
  expect((await savedStudio(page)).draft).toMatchObject({
    ...MUSICIAN_DOC,
    blocks: [PARAGRAPH],
  });
  // One step: one undo takes the whole template back.
  await undoButton(page).click();
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await savedWhere(page, (d) => d.style === 'clear' && !('template' in d));
  expect((await savedStudio(page)).draft).toMatchObject({
    style: 'clear',
    accent: null,
    mode: 'light',
    blocks: [PARAGRAPH],
  });
});

test('the template the page already shows opens the editor as it is, with no question', async ({
  page,
}, testInfo) => {
  // Review T9-M2: re-applying the shown template would only reset its wording, so nothing is asked.
  await proWith(page, testInfo, {
    ...MUSICIAN_DOC,
    tipLabel: 'support-my-music',
    blocks: [PARAGRAPH],
  });
  const before = await savedStudio(page);
  const saves = draftSaves(page);
  await openFromSetup(page, 'musician');
  await expect(templateCard(page, MUSICIAN)).toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await page.waitForTimeout(1500);
  expect(saves).toEqual([]);
  expect(JSON.stringify((await savedStudio(page)).draft)).toBe(
    JSON.stringify(before.draft),
  );
});

test('an unknown template id opens the editor unchanged, and a reload after applying asks nothing', async ({
  page,
}, testInfo) => {
  await proWith(page, testInfo);
  const before = await savedStudio(page);
  const saves = draftSaves(page);
  // Business and giving ids (§12), a name, and nothing at all: the editor as usual, no error.
  for (const id of ['church', 'restaurant', 'Musician', '']) {
    await openFromSetup(page, id);
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(templateCard(page, 'No template')).toBeChecked();
    await expect(undoButton(page)).toHaveAccessibleName('Undo');
  }
  await page.waitForTimeout(1500);
  expect(saves).toEqual([]);
  expect(JSON.stringify((await savedStudio(page)).draft)).toBe(
    JSON.stringify(before.draft),
  );

  // Applied from setup on this new empty page, then reloaded: nothing applies or asks again.
  await openFromSetup(page, 'personal');
  await expect(templateCard(page, PERSONAL)).toBeChecked();
  await savedWhere(page, (d) => d.template === 'personal');
  await expect(page).toHaveURL(/\/dashboard\/studio$/);
  const applied = await savedStudio(page);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(templateCard(page, PERSONAL)).toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(undoButton(page)).toHaveAccessibleName('Undo');
  await page.waitForTimeout(1500);
  const reread = await savedStudio(page);
  expect(reread.rev).toBe(applied.rev);
});
