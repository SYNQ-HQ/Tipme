import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The poster Page Studio behind the dashboard_poster switch (reference every-screen.html #/studio):
// /dashboard/studio picks it on the server while the switch is on, and today's editor otherwise.
// Behaviour only: how it looks is checked by eye on the PR's screenshots. The `page_studio` switch
// is on in the e2e stack.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's studio specs expect today's editor). The file runs in order in one worker:
// the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 90_000 });

async function setPlan(handle: string, plan: 'pro' | 'free') {
  await sql(
    `UPDATE profiles SET staff_pro = $2, plan = $3 WHERE handle_lower = $1`,
    [handle.toLowerCase(), plan === 'pro', plan],
  );
}

/** The live-updates stream is answered empty, before sign-up opens the dashboard. */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

async function myProfile(page: Page) {
  const read = await page.request.get(`${API_ORIGIN}/v1/me/profile`);
  expect(read.status()).toBe(200);
  return (await read.json()).data;
}

async function savedDraft(page: Page) {
  const read = await page.request.get(`${API_ORIGIN}/v1/me/studio`);
  expect(read.status()).toBe(200);
  return (await read.json()).data.draft;
}

async function openStudio(page: Page) {
  await page.goto('/dashboard/studio');
  await expect(page.locator('.dpst')).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole('radiogroup', { name: 'Cover', exact: true }),
  ).toBeVisible({ timeout: 20_000 });
}

const toast = (page: Page) => page.locator('.dpst .dpw-toast');

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
/**
 * A box in the preview page's own coordinates. The phone around the preview is tilted (-2deg), so
 * screen boxes (`boundingBox`) are the tilted boxes' upright hulls and grow into their neighbours;
 * the page's own boxes are the ones its lines are laid out with.
 */
async function boxOf(locator: Locator): Promise<Box> {
  await expect(locator).toBeVisible();
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

/** The phone: today's live preview, whose name, bio and amounts open a field in place. */
const phone = (page: Page) =>
  page.frameLocator('iframe[title="Preview of your page"]');

test("@alone with the switch off, Page Studio is today's editor", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await quietEvents(page);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/studio');
  await expect(
    page.getByRole('heading', { name: 'Page Studio', level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.pst')).toBeVisible();
  await expect(page.locator('.dpst')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's editor again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the lilac Page Studio', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    await expect(page.locator('main.dps[data-scene="lilac"]')).toBeVisible();
    await expect(page.locator('.dpst')).toHaveCSS(
      'background-color',
      'rgb(233, 221, 255)',
    );
    await expect(page.locator('.dpst')).toHaveCSS('color', 'rgb(11, 11, 11)');
    const heading = page.getByRole('heading', {
      name: 'Make it yours.',
      level: 1,
    });
    await expect(heading).toBeVisible();
    // Not white-on-white: the voice line is the scene's black.
    expect(await heading.evaluate((el) => getComputedStyle(el).color)).not.toBe(
      'rgb(255, 255, 255)',
    );
    // Page Studio is free today (its free styles): the chip says Page Studio on every plan.
    await expect(page.locator('.dpst .dp-chip')).toHaveText('Page Studio');
    // One phone, and the line under it says what goes live at once.
    await expect(
      page.locator('iframe[title="Preview of your page"]'),
    ).toHaveCount(1);
    await expect(page.locator('.dpst .dpst-live-line')).toHaveText(
      'Name, bio, amounts and your thank-you go live as soon as you save them.',
    );
    // A real phone (owner, 13 Dec): the page drawn at the screen's own size, never scaled (sharp
    // text), in a phone's 9:19.5 shape, with the island; the whole page scrolls inside it, down
    // to the Tip button.
    const iframe = page.locator('iframe[title="Preview of your page"]');
    const drawn = await iframe.evaluate((el) => ({
      transform: getComputedStyle(el).transform,
      width: (el as HTMLIFrameElement).width,
      height: (el as HTMLIFrameElement).height,
      shownWidth: (el as HTMLElement).offsetWidth,
      shownHeight: (el as HTMLElement).offsetHeight,
    }));
    expect(drawn.transform).toBe('none');
    expect(String(drawn.shownWidth)).toBe(drawn.width);
    expect(String(drawn.shownHeight)).toBe(drawn.height);
    expect(drawn.shownWidth).toBeLessThanOrEqual(326);
    expect(
      Math.abs(drawn.shownHeight / drawn.shownWidth - 19.5 / 9),
    ).toBeLessThan(0.01);
    await expect(page.locator('.dpst .dpst-island')).toBeVisible();
    const tip = phone(page).locator('form button[type="submit"]').first();
    await tip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const tipBox = await boxOf(tip);
    const screenHeight = await tip.evaluate(() => window.innerHeight);
    expect(tipBox.y).toBeGreaterThanOrEqual(0);
    expect(tipBox.y + tipBox.height).toBeLessThanOrEqual(screenHeight);
    // The phone as drawn, kept beside the run's results to check its sharpness by eye.
    await testInfo.attach('phone', {
      body: await page
        .locator('.dpst .dpst-ph')
        .screenshot({ path: testInfo.outputPath('phone.png') }),
      contentType: 'image/png',
    });

    // Today's draft controls stay.
    await expect(page.getByRole('button', { name: /^Publish/ })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Discard changes' }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Check/ })).toBeVisible();
  });

  test('@alone the fields take their own text’s box: nothing sits on the handle or the Tip line', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const frame = phone(page);
    const name = frame.getByRole('button', { name: /^Display name: / });
    // A new account has no what-you-do or bio: the page draws each placeholder in its own line.
    const role = frame.getByRole('button', {
      name: 'What you do, empty: What you do',
    });
    const bio = frame.getByRole('button', {
      name: 'Bio, empty: Add a short bio',
    });
    await expect(role).toBeVisible();
    await expect(bio).toBeVisible();
    await expect(frame.locator('.profile-role')).toHaveText('What you do');
    await expect(frame.locator('.profile-bio')).toHaveText('Add a short bio');

    const handle = await boxOf(frame.locator('.profile-identity__handle'));
    const tipLine = await boxOf(
      frame.getByRole('heading', { name: /^Tip /, level: 2 }),
    );
    const spots = {
      name: await boxOf(name),
      role: await boxOf(role),
      bio: await boxOf(bio),
    };
    for (const [field, box] of Object.entries(spots)) {
      expect(overlaps(box, handle), `${field} is clear of the handle`).toBe(
        false,
      );
      expect(overlaps(box, tipLine), `${field} is clear of the Tip line`).toBe(
        false,
      );
    }
    expect(overlaps(spots.role, spots.bio), 'role and bio apart').toBe(false);
    // Each spot is its element's own box.
    for (const [spot, selector] of [
      [spots.name, '#profile-name'],
      [spots.role, '.profile-role'],
      [spots.bio, '.profile-bio'],
    ] as const) {
      const own = await boxOf(frame.locator(selector));
      expect(Math.abs(spot.x - own.x)).toBeLessThan(1.5);
      expect(Math.abs(spot.y - own.y)).toBeLessThan(1.5);
      expect(Math.abs(spot.width - own.width)).toBeLessThan(1.5);
      expect(Math.abs(spot.height - own.height)).toBeLessThan(1.5);
    }

    // Typing in the bio edits that very line: the field stays in the bio's box.
    await bio.click();
    const field = frame.getByRole('textbox', { name: 'Bio', exact: true });
    await expect(field).toBeFocused();
    await page.keyboard.type('Cooking every day');
    await expect(frame.locator('.profile-bio')).toHaveText('Cooking every day');
    const typed = await boxOf(field);
    expect(overlaps(typed, tipLine)).toBe(false);
    expect(overlaps(typed, handle)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(frame.locator('.profile-bio')).toHaveText('Add a short bio');
  });

  test('@alone the name typed on the phone is saved to the profile, and nothing saves when nothing changed', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    let patches = 0;
    page.on('request', (request) => {
      if (
        request.method() === 'PATCH' &&
        request.url().endsWith('/v1/me/profile')
      )
        patches += 1;
    });
    const frame = phone(page);
    await frame.getByRole('button', { name: /^Display name: / }).click();
    const name = frame.getByRole('textbox', { name: 'Display name' });
    await expect(name).toBeFocused();
    // Left untouched: no save.
    await page.keyboard.press('Enter');
    await expect(
      frame.getByRole('button', { name: /^Display name: / }),
    ).toBeVisible();
    expect(patches).toBe(0);

    await frame.getByRole('button', { name: /^Display name: / }).click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Ada Poster');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Name saved · live now');
    await expect
      .poll(async () => (await myProfile(page)).displayName)
      .toBe('Ada Poster');
    await expect(
      frame.getByRole('button', { name: 'Display name: Ada Poster' }),
    ).toBeVisible();
    expect(patches).toBe(1);
  });

  test('@alone Tab from the name to the bio: the name saves and the bio keeps its focus, its text and its new lines', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const frame = phone(page);
    await frame.getByRole('button', { name: /^Display name: / }).click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Tab Poster');
    const bio = frame.getByRole('textbox', { name: 'Bio', exact: true });
    // Name → What you do → Bio (each opens its field on focus).
    for (let i = 0; i < 4 && !(await bio.count()); i += 1)
      await page.keyboard.press('Tab');
    await expect(bio).toBeFocused();
    await page.keyboard.type('Line one');
    // The name's save redraws the page under the bio field.
    await expect(toast(page)).toHaveText('Name saved · live now');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Line two');
    await expect(bio).toBeFocused();
    await expect(bio).toHaveValue('Line one\nLine two');

    await bio.evaluate((el) => (el as HTMLTextAreaElement).blur());
    await expect(toast(page)).toHaveText('Bio saved · live now');
    await expect
      .poll(async () => (await myProfile(page)).bio)
      .toBe('Line one\nLine two');
    expect((await myProfile(page)).displayName).toBe('Tab Poster');
  });

  test('@alone Free: the amounts are the standard ones and say Pro; Pro types them in place', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await openStudio(page);
    await phone(page)
      .getByRole('button', { name: /^Suggested amount 1, ₦/ })
      .click();
    await expect(toast(page)).toHaveText(
      'Choosing your own amounts is part of TipMe Pro.',
    );

    await setPlan(handle, 'pro');
    await page.reload();
    await expect(page.locator('.dpst .dp-chip')).toHaveText('Page Studio');
    const frame = phone(page);
    await frame.getByRole('button', { name: /^Suggested amount 3: / }).click();
    const third = frame.getByRole('textbox', { name: 'Suggested amount 3' });
    await expect(third).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('7500');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Amount saved · live now');
    await expect
      .poll(async () => (await myProfile(page)).tipAmounts.presetsMinor)
      .toEqual(['200000', '500000', '750000']);

    // Under the smallest tip: raised to it (here it is already the first amount, so nothing saves).
    await frame.getByRole('button', { name: /^Suggested amount 1: / }).click();
    await expect(
      frame.getByRole('textbox', { name: 'Suggested amount 1' }),
    ).toBeFocused();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('500');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Your smallest tip is ₦2,000');
    expect((await myProfile(page)).tipAmounts.presetsMinor[0]).toBe('200000');
  });

  test('@alone Cover and Page colour change the draft, Undo takes it back, and Free keeps the Pro animations locked', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const covers = page.getByRole('radiogroup', { name: 'Cover', exact: true });
    // Your cover, Gradient, Plain; the reference's eight; today's six animated covers.
    await expect(covers.getByRole('radio')).toHaveCount(17);
    for (const name of [
      'Night',
      'Rising hearts',
      'Indigo grid',
      'Danfo',
      'Harmattan',
      'Lagoon',
      'City lights',
      'Sunburst',
      'Drifting',
      'Rising',
      'Ripple',
    ])
      await expect(
        covers.getByRole('radio', { name, exact: true }),
      ).not.toHaveAttribute('aria-disabled', 'true');
    // Only the Pro animations are locked on Free, as in Settings › My page.
    for (const name of ['Pulse', 'Night sky', 'Sunrise'])
      await expect(
        covers.getByRole('radio', { name, exact: true }),
      ).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled keeps it focusable; the tap explains the lock, so skip Playwright's enabled check.
    await covers
      .getByRole('radio', { name: 'Pulse', exact: true })
      .click({ force: true });
    await expect(toast(page)).toHaveText(
      'Pulse comes with Pro. Free includes Drifting, Rising and Ripple.',
    );

    await covers.getByRole('radio', { name: 'Plain', exact: true }).click();
    await expect
      .poll(async () => (await savedDraft(page)).cover, {
        timeout: 10_000,
      })
      .toBe('plain');

    // A reference cover is today's cover choice: saved at once, and the draft shows Your cover.
    await covers.getByRole('radio', { name: 'Danfo', exact: true }).click();
    await expect(toast(page)).toHaveText('Danfo saved · live now');
    await expect
      .poll(async () => (await myProfile(page)).coverChoice?.design)
      .toBe('danfo');
    await expect
      .poll(async () => (await savedDraft(page)).cover, {
        timeout: 10_000,
      })
      .toBe('yours');
    await expect(
      covers.getByRole('radio', { name: 'Danfo', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');

    const colours = page.getByRole('radiogroup', {
      name: 'Page colour',
      exact: true,
    });
    // The reference's five page colours lead, all free.
    for (const name of ['TipMe purple', 'Black', 'Pine', 'Ember', 'Magenta'])
      await expect(
        colours.getByRole('radio', { name, exact: true }),
      ).not.toHaveAttribute('aria-disabled', 'true');
    await colours.getByRole('radio', { name: 'Pine', exact: true }).click();
    await expect
      .poll(async () => (await savedDraft(page)).accent, {
        timeout: 10_000,
      })
      .toBe('pine');
    // The photo accent is Pro: locked on Free.
    await expect(
      colours.getByRole('radio', { name: 'From your photo', exact: true }),
    ).toHaveAttribute('aria-disabled', 'true');

    // Discard says what it leaves alone: the live saves.
    await page.getByRole('button', { name: 'Discard changes' }).click();
    await expect(page.getByRole('dialog')).toContainText(
      'This only undoes style, cover and colour changes (and your blocks). Your name, bio, amounts and thank-you are already live and stay.',
    );
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: /^Undo/ }).click();
    await expect
      .poll(async () => (await savedDraft(page)).accent, {
        timeout: 10_000,
      })
      .not.toBe('pine');
  });

  test('@alone a page colour and a reference cover reach the public page once published', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await openStudio(page);
    await page
      .getByRole('radiogroup', { name: 'Cover', exact: true })
      .getByRole('radio', { name: 'Lagoon', exact: true })
      .click();
    await expect(toast(page)).toHaveText('Lagoon saved · live now');
    await page
      .getByRole('radiogroup', { name: 'Page colour', exact: true })
      .getByRole('radio', { name: 'Magenta', exact: true })
      .click();
    await expect
      .poll(async () => (await savedDraft(page)).accent, {
        timeout: 10_000,
      })
      .toBe('magenta');
    const mine = await page.request.get(`${API_ORIGIN}/v1/me/studio`);
    const published = await page.request.post(
      `${API_ORIGIN}/v1/me/studio/publish`,
      {
        headers: { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' },
        data: { rev: (await mine.json()).data.rev },
      },
    );
    expect(published.status(), await published.text()).toBe(200);
    await expect(async () => {
      await page.goto(`/@${handle}`);
      // The Lagoon design is a picture (/covers/lagoon.webp, through the image optimiser).
      const html = await page.content();
      expect(html).toMatch(/covers(%2F|\/)lagoon\.webp/);
      // Magenta's fill, as the page's own colour.
      expect(html).toContain('#be185d');
    }).toPass({ timeout: 100_000, intervals: [2000] });
  });

  test('@alone the thank-you line saves; Violet and Night are Pro on Free', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const line = page.getByLabel('Your thank-you line');
    await line.fill('Thank you. You made my day.');
    await line.press('Enter');
    await expect(toast(page)).toHaveText('Thank-you saved · live now');
    await expect
      .poll(async () => (await myProfile(page)).thanks?.line)
      .toBe('Thank you. You made my day.');
    await expect(page.locator('.dpst .dpst-tycard q')).toHaveText(
      'Thank you. You made my day.',
    );
    const styles = page.getByRole('radiogroup', { name: 'Card style' });
    await expect(
      styles.getByRole('radio', { name: /^Violet/ }),
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(styles.getByRole('radio', { name: /^Night/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    // aria-disabled keeps it focusable; the tap explains the lock, so skip Playwright's enabled check.
    await styles.getByRole('radio', { name: /^Violet/ }).click({ force: true });
    await expect(toast(page)).toHaveText(
      'Card styles and your signature are part of TipMe Pro.',
    );
    expect((await myProfile(page)).thanks?.style).toBe('paper');
  });

  test('@alone Publish opens today’s publish dialog, and the Studio is gone from another page', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    await page.getByRole('button', { name: /^Publish/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Next keeps the route mounted but hidden: off its path the poster renders nothing.
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await expect(page.locator('.dpst')).toHaveCount(0);
  });
});
