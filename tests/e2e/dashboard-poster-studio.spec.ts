import { expect, test, type Page } from '@playwright/test';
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
  await expect(page.locator('.dpsd')).toBeVisible({ timeout: 20_000 });
  await expect(
    page.getByRole('radiogroup', { name: 'Cover', exact: true }),
  ).toBeVisible({ timeout: 20_000 });
}

const toast = (page: Page) => page.locator('.dpsd .dpw-toast');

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
  await expect(page.locator('.dpsd')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's editor again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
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
    await expect(page.locator('.dpsd .dp-chip')).toHaveText('Page Studio');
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
    await expect(page.locator('.dpsd .dpsd-tycard q')).toHaveText(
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
    await expect(page.locator('.dpsd')).toHaveCount(0);
  });
});
