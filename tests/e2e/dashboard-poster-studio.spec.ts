import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN } from './stack';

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
    // Free: the chip says Page Studio is part of Pro.
    await expect(page.locator('.dpst .dp-chip')).toHaveText(
      'Page Studio · Pro',
    );
    // Today's draft controls stay.
    await expect(page.getByRole('button', { name: /^Publish/ })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Discard changes' }),
    ).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Check/ })).toBeVisible();
  });

  test('@alone the name typed on the phone is saved to the profile', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const name = page.getByRole('textbox', { name: 'Display name' });
    await name.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Ada Poster');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Name saved');
    await expect
      .poll(async () => (await myProfile(page)).displayName)
      .toBe('Ada Poster');
    await expect(name).toHaveText('Ada Poster');
  });

  test('@alone Free: the amounts are the standard ones and say Pro; Pro types them in place', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await openStudio(page);
    await page
      .getByRole('button', { name: /^Suggested amount 1, ₦2,000\./ })
      .click();
    await expect(toast(page)).toHaveText(
      'Choosing your own amounts is part of TipMe Pro.',
    );

    await setPlan(handle, 'pro');
    await page.reload();
    await expect(page.locator('.dpst .dp-chip')).toHaveText('Page Studio');
    const third = page.getByRole('textbox', { name: 'Suggested amount 3' });
    await third.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('7500');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Amount saved');
    await expect
      .poll(async () => (await myProfile(page)).tipAmounts.presetsMinor)
      .toEqual(['200000', '500000', '750000']);

    // Under the smallest tip: raised to it (here it is already the first amount, so nothing saves).
    const first = page.getByRole('textbox', { name: 'Suggested amount 1' });
    await first.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('500');
    await page.keyboard.press('Enter');
    await expect(toast(page)).toHaveText('Your smallest tip is ₦2,000');
    await expect(first).toHaveText('2,000');
  });

  test('@alone Cover and Page colour change the draft, Undo takes it back, and Free keeps 3 covers unlocked', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await openStudio(page);
    const covers = page.getByRole('radiogroup', { name: 'Cover', exact: true });
    // Every cover type is free today: none is disabled and the card has no Pro lock.
    await expect(covers.getByRole('radio')).toHaveCount(3);
    await expect(covers.locator('[aria-disabled="true"]')).toHaveCount(0);
    await covers.getByRole('radio', { name: 'Plain', exact: true }).click();
    await expect
      .poll(async () => (await savedDraft(page)).cover, {
        timeout: 10_000,
      })
      .toBe('plain');

    const colours = page.getByRole('radiogroup', {
      name: 'Page colour',
      exact: true,
    });
    await colours.getByRole('radio', { name: 'Blue', exact: true }).click();
    await expect
      .poll(async () => (await savedDraft(page)).accent, {
        timeout: 10_000,
      })
      .toBe('blue');
    // The photo accent is Pro: locked on Free.
    await expect(
      colours.getByRole('radio', { name: 'From your photo', exact: true }),
    ).toHaveAttribute('aria-disabled', 'true');

    await page.getByRole('button', { name: /^Undo/ }).click();
    await expect
      .poll(async () => (await savedDraft(page)).accent, {
        timeout: 10_000,
      })
      .not.toBe('blue');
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
    await expect(toast(page)).toHaveText('Saved');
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
    await styles.getByRole('radio', { name: /^Violet/ }).click();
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
