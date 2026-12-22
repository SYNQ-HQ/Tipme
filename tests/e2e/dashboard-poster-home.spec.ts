import { expect, test, type Browser, type Page } from '@playwright/test';
import { fitsViewport, signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { API_ORIGIN } from './stack';
import { posterOn } from './poster-preview';

// The poster Home behind the dashboard_poster switch (plan 2026-12-12-dashboard-poster-home,
// Task 5): /dashboard picks it on the server while the switch is on, and today's Home otherwise.
// Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.

/** The signed-in page's first name, as the account chip shows it (its text, not the initial). */
async function signedInName(page: Page) {
  const firstName = (
    (await page.locator('.dps-me .dps-me-name').textContent()) ?? ''
  ).trim();
  expect(firstName.length).toBeGreaterThan(0);
  return { firstName };
}

/** The poster's balance, once Home has read everything (the sentence shows with the state). */
async function posterReady(page: Page) {
  await page.goto('/dashboard');
  await expect(page.locator('.dp:not(.dp-lower)')).toBeVisible();
  await expect(page.locator('.dp .dp-say')).toBeVisible();
  return page.locator('.dp').getByTestId('balance');
}

test.describe('with the switch on', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  test('shell desktop: the account chip opens More', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard');
    await expect(page.locator('.dps-me')).toBeVisible();
    // The chip's own words: the first name (the avatar's initial is hidden from its name).
    const { firstName } = await signedInName(page);
    await page.getByRole('button', { name: firstName, exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: 'Get help' }).click();
    await expect(page).toHaveURL(/\/dashboard\/help$/);
    await expect(page.locator('.site-header')).toBeHidden();
  });

  test('shell: leaving the dashboard brings the site header back', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard');
    await expect(page.locator('main.dps')).toBeVisible();
    await page.locator('.dps-me').click();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await sheet.getByRole('link', { name: 'My page' }).click();
    await expect(page).toHaveURL(new RegExp(`/@${handle}$`, 'i'));
    await expect(page.locator('.site-header')).toBeVisible();
    await expect(page.locator('.dps')).toBeHidden();
  });

  test('sound: the toggle starts off and is remembered', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard');
    const sound = page.getByRole('button', { name: 'Sound' });
    await expect(sound).toHaveAttribute('aria-pressed', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(sound).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('tm-dp-sound'))).toBe(
      '1',
    );
  });

  /** A tip with a note clears into the balance, and Home shows its sentence. */
  async function tippedWithNote(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
    message: string,
  ) {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message });
    await expect(async () => {
      const balance = await posterReady(page);
      await expect(balance).toHaveText('₦1,900', { timeout: 1000 });
      await expect(page.locator('.dp .dp-say')).toContainText('1 tip today', {
        timeout: 1000,
      });
    }).toPass({ timeout: 30_000 });
  }

  test('hero: a long note keeps the page inside 390px', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await tippedWithNote(
      page,
      browser,
      testInfo,
      'A long note '.repeat(17).trim().slice(0, 200),
    );
    await expect(page.locator('.dp .dp-say')).toHaveText(/…”$/);
    expect(await fitsViewport(page)).toBe(true);
  });

  test('banners: the take-back notice sits above the poster', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    // An approved take-back, as two staff would leave it (ops-usernames.spec.ts walks the approval).
    await sql(
      `INSERT INTO handle_take_backs
         (id, profile_id, handle_lower, kind, category, notice_days, reason, state, requested_by,
          approved_at)
       SELECT gen_random_uuid(), p.id, p.handle_lower, 'current', 'trademark', 3,
              'e2e: the poster banner', 'approved', p.user_id, now()
         FROM profiles p WHERE p.handle_lower = $1`,
      [handle.toLowerCase()],
    );
    const seen = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        /\/v1\/me\/handle\/take-back\/[^/]+\/seen$/.test(request.url()),
    );
    await posterReady(page);
    const banner = page.locator('.take-back-banner');
    await expect(banner).toBeVisible();
    const bannerBox = await banner.boundingBox();
    const posterBox = await page.locator('.dp-loud').boundingBox();
    expect(bannerBox && posterBox && bannerBox.y < posterBox.y).toBe(true);
    await seen;
  });

  test('stickers: + Sticker adds one that survives a reload', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    await page.getByRole('button', { name: '+ Sticker' }).click();
    const stickers = page.locator('.dp-stklayer > *');
    await expect(stickers).toHaveCount(1);
    await page.reload();
    await posterReady(page);
    await expect(stickers).toHaveCount(1);
    await stickers.first().dblclick();
    await expect(stickers).toHaveCount(0);
  });

  test('stickers: on every screen but Withdraw, and gone while a sheet is open', async ({
    page,
  }, testInfo) => {
    // Owner, 13 Dec 2026 (DESIGN §13 item 2, option A): the frame draws them, once.
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const fab = page.getByRole('button', { name: '+ Sticker' });
    await expect(fab).toHaveCount(1);
    await fab.click();
    const stickers = page.locator('.dp-stklayer > *');
    await expect(stickers).toHaveCount(1);
    // The same sticker follows to another screen; the frame's copy is the only one.
    await page.goto('/dashboard/settings');
    await expect(fab).toHaveCount(1);
    await expect(page.locator('.dp-stklayer')).toHaveCount(1);
    await expect(stickers).toHaveCount(1);
    // Not on Withdraw (stickers could cover its controls).
    await page.goto('/dashboard/withdraw');
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(fab).toHaveCount(0);
    await expect(page.locator('.dp-stklayer')).toHaveCount(0);
    // Not while a sheet is open: the account menu's More sheet.
    await page.goto('/dashboard/settings');
    await expect(fab).toBeVisible();
    await page.locator('.dps-me').click();
    await expect(page.locator('dialog[open]')).toBeVisible();
    await expect(fab).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(fab).toBeVisible();
  });

  /** "+ Sticker" adds one; resolves to the layer's stickers. */
  async function oneSticker(page: Page) {
    await page.getByRole('button', { name: '+ Sticker' }).click();
    const stickers = page.locator('.dp-stklayer > *');
    await expect(stickers).toHaveCount(1);
    // Past the slap (0.4s), so it holds still under the pointer.
    await page.waitForTimeout(500);
    return stickers;
  }

  test('stickers: dragging one onto the remove zone peels it off; the zone shows only while dragging', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const stickers = await oneSticker(page);
    const zone = page.getByText('Drop here to remove');
    await expect(zone).toBeHidden();
    const box = await stickers.first().boundingBox();
    if (!box) throw new Error('the sticker has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + 30, {
      steps: 4,
    });
    await expect(zone).toBeVisible();
    const bin = await zone.boundingBox();
    if (!bin) throw new Error('the zone has no box');
    await page.mouse.move(bin.x + bin.width / 2, bin.y + bin.height / 2, {
      steps: 8,
    });
    await expect(page.locator('.dp-stkbin')).toHaveAttribute('data-over', '');
    await page.mouse.up();
    await expect(stickers).toHaveCount(0);
    await expect(zone).toBeHidden();
    await page.reload();
    await posterReady(page);
    await expect(stickers).toHaveCount(0);
  });

  test('stickers: Delete or Backspace removes a focused sticker', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const stickers = await oneSticker(page);
    const sticker = page.getByRole('img', {
      name: /sticker\. Press Delete to remove/,
    });
    await expect(sticker).toHaveCount(1);
    await sticker.focus();
    await page.keyboard.press('Delete');
    await expect(stickers).toHaveCount(0);
    // Focus goes back to the button, not to the page's top.
    await expect(page.getByRole('button', { name: '+ Sticker' })).toBeFocused();
    await oneSticker(page);
    await sticker.focus();
    await page.keyboard.press('Backspace');
    await expect(stickers).toHaveCount(0);
  });

  /** Every script the page loads that carries three.js (its renderer's own error prefix). */
  function watchThree(page: Page) {
    const found: string[] = [];
    page.on('response', async (response) => {
      if (response.request().resourceType() !== 'script') return;
      const body = await response.text().catch(() => '');
      if (body.includes('WebGLRenderer')) found.push(response.url());
    });
    return found;
  }

  test('stage: lite shows the poster and loads no 3D', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const three = watchThree(page);
    await page.goto('/dashboard?lite=1', { waitUntil: 'load' });
    await expect(page.locator('.dp:not(.dp-lower)')).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForTimeout(2000);
    // No three.js chunk was asked for at all (review I4), and the poster shows.
    expect(three).toEqual([]);
    await expect(page.locator('.dp-stage')).not.toHaveAttribute(
      'data-tried',
      '',
    );
    await expect(page.locator('.dp-stage canvas')).toHaveCount(0);
    await expect(page.locator('.dp-poster')).toBeVisible();
  });

  test('stage: with lite off the scene mounts or the poster stays', async ({
    page,
  }, testInfo) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await signUpRecipient(page, testInfo);
    const three = watchThree(page);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp:not(.dp-lower)')).toBeVisible({
      timeout: 15_000,
    });
    // The import and mount have run to the end (poster-stage.tsx sets data-tried), review I4.
    await expect(page.locator('.dp-stage')).toHaveAttribute('data-tried', '', {
      timeout: 20_000,
    });
    await expect
      .poll(() => three.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    // Either the scene drew a frame (canvas, poster gone) or the poster is still shown.
    const mounted = (await page.locator('.dp-poster.dp-gone').count()) === 1;
    if (mounted)
      expect(await page.locator('.dp-stage canvas').count()).toBeGreaterThan(0);
    else await expect(page.locator('.dp-poster')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(errors).toEqual([]);
  });

  test('notes: three notes hang in the pile with amount and time', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    for (const message of ['First note', 'Second note', 'Third note'])
      await tipAsVisitor(browser, handle, { name: 'Ada M.', message });
    const notes = page.locator('.dp-pile .dp-note');
    await expect(async () => {
      await posterReady(page);
      await expect(notes).toHaveCount(3, { timeout: 2000 });
    }).toPass({ timeout: 40_000 });
    const first = notes.first();
    await expect(first).toContainText('₦');
    await expect(first).toContainText('Third note');
    await expect(first).toContainText(/Just now|min ago/);

    // G2 #2 and #5: Hide balance takes every real amount out of the balance block and the notes:
    // a fixed stand-in, blurred, with "Amount hidden" for screen readers.
    const noteAmount = (
      (await first.locator('.dp-note-a').textContent()) ?? ''
    ).trim();
    const balanceBlock = page.locator('.dp .dp-bal');
    const total = (
      (await balanceBlock.getByTestId('balance').textContent()) ?? ''
    ).trim();
    expect(noteAmount).toMatch(/^₦\d/);
    await page.getByRole('button', { name: 'Hide balance' }).click();
    await expect(first.getByText('Amount hidden')).toBeAttached();
    await expect(first.locator('.dp-note-a .dp-amt')).toHaveText('₦00,000');
    for (const block of [balanceBlock, page.locator('.dp-pile')]) {
      const html = await block.innerHTML();
      expect(html).not.toContain(noteAmount.slice(1));
      expect(html).not.toContain(total.replace(/^₦/, ''));
    }
    // Fix round 1 (owner, 19 Dec: "hide every amount"): nowhere on Home either, the stamps,
    // sentence, tapes and lower sections included. Prices (the Business band) are not their money.
    await expect(page.locator('.dp-lower').first()).toBeVisible();
    const everywhere = await page.evaluate(() => {
      const copy = document.querySelector('main')?.cloneNode(true) as
        HTMLElement | undefined;
      copy?.querySelectorAll('.dp-biz').forEach((band) => band.remove());
      return copy?.innerHTML ?? '';
    });
    expect(everywhere).not.toMatch(/₦\s*[1-9]/);
    expect(everywhere).not.toContain(total.replace(/^₦/, ''));
    // Round 2 (re-review I-A): the bell's sheet too. The server writes each tip's amount into its
    // notification ("₦2,000 from Ada M."), so its rows show the stand-in while hidden.
    const bell = page.getByRole('button', { name: /^Notifications/ });
    const sheet = page.locator('dialog.dpnt-sheet');
    await bell.click();
    await expect(sheet.locator('.dpnt-list li')).not.toHaveCount(0);
    await expect(sheet.getByText('Amount hidden').first()).toBeAttached();
    expect(await sheet.innerHTML()).not.toMatch(/₦\s*[1-9]/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'Hide balance' }).click();
    await expect(first.locator('.dp-note-a')).toHaveText(noteAmount);
    // Shown again: the bell's amounts are back.
    await bell.click();
    await expect(sheet.locator('.dpnt-list')).toContainText(/₦\s*[1-9]/);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await first.click();
    await expect(page).toHaveURL(/\/dashboard\/tips\//);
  });

  test('notes: dragging a note does not open it', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.', message: 'Drag me' });
    const note = page.locator('.dp-pile .dp-note').first();
    await expect(async () => {
      await posterReady(page);
      await expect(note).toContainText('Drag me', { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    const box = await note.boundingBox();
    if (!box) throw new Error('The note has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('shell: every width has a nav, and More reaches Earnings, Campaigns and Settings', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await signUpRecipient(page, testInfo);
    // A phone, the 1024–1100px band the tabs and the old tab bar both skipped, and a desktop.
    for (const width of [390, 1060, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dashboard');
      await expect(page.locator('main.dps')).toBeVisible();
      await expect(
        page
          .getByRole('navigation', { name: 'Dashboard' })
          .filter({ visible: true }),
      ).toHaveCount(1);
      await page
        .locator('.dps-me, .dps-tabbar button')
        .filter({ visible: true })
        .first()
        .click();
      const sheet = page.getByRole('dialog', { name: 'More' });
      await expect(sheet).toBeVisible();
      for (const name of ['Earnings', 'Campaigns', /^Settings/])
        await expect(sheet.getByRole('link', { name })).toHaveCount(1);
      // No recovery email yet: Settings in More carries the attention dot.
      await expect(
        sheet.getByRole('link', { name: /^Settings/ }).locator('.dps-dot'),
      ).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    }
  });

  test.describe('shell on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('shell phone: More opens a sheet with every other page and closes on Escape', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard');
      const more = page
        .getByRole('navigation', { name: 'Dashboard' })
        .getByRole('button', { name: 'More' });
      await more.click();
      const sheet = page.getByRole('dialog', { name: 'More' });
      await expect(sheet).toBeVisible();
      for (const name of [
        'Earnings',
        'Campaigns',
        'What’s new',
        'Get help',
        'My page',
        /^Settings/,
      ])
        await expect(sheet.getByRole('link', { name })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(more).toBeFocused();
    });
  });

  test('a new account sees ₦0, the first-tip sentence and Share link', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const balance = await posterReady(page);
    await expect(balance).toHaveText('₦0');
    const home = page.locator('.dp');
    await expect(
      home.getByText('Share your link. Your first tip lands right here.'),
    ).toBeVisible();
    await expect(
      home
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('button', { name: 'Share link' }),
    ).toBeVisible();
    // Today's Home is not there beside it: one balance, the poster's.
    await expect(page.getByTestId('balance')).toHaveCount(1);
    await expect(page.locator('.balance-card')).toHaveCount(0);
    // The first-day steps stay below the poster. Campaigns and Get help moved from Home's old
    // More links into the frame's More sheet (the account chip on a desktop, the tab on a phone).
    await expect(
      page.getByRole('heading', { name: 'Get your page ready to share' }),
    ).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'More' })).toHaveCount(0);
    await page
      .locator('.dps-me, .dps-tabbar button')
      .filter({ visible: true })
      .first()
      .click();
    const more = page.getByRole('dialog', { name: 'More' });
    await expect(more.getByRole('link', { name: 'Campaigns' })).toBeVisible();
    await expect(more.getByRole('link', { name: 'Get help' })).toBeVisible();
  });

  test('the balance cannot be held with nothing to withdraw', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const balance = await posterReady(page);
    await expect(balance).toHaveText('₦0');
    await expect(page.getByText('Hold the number to withdraw')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Withdraw: hold/ }),
    ).toHaveCount(0);
    await expect(balance).not.toHaveAttribute('role', 'button');
    await expect(balance).not.toHaveAttribute('tabindex');
    // Enter on it does nothing either.
    await balance.press('Enter').catch(() => undefined);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  /**
   * A tip clears; with no bank the number asks for one; with one, holding it (or Enter) opens
   * Withdraw.
   */
  async function holdOpensWithdraw(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
  ) {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    // The tip has cleared once it is in the balance.
    await expect(async () => {
      const balance = await posterReady(page);
      await expect(balance).toHaveText('₦1,900', { timeout: 1000 });
    }).toPass({ timeout: 20_000 });

    // No bank: the pretend provider always has somewhere to pay, so the quote answers as the real
    // one does for a person with no bank saved. Home asks for one, and the number is not a button.
    await page.route('**/v1/me/withdrawal-quote', (route) =>
      route.fulfill({
        json: { data: { inReview: false, state: 'no_destination' } },
      }),
    );
    await posterReady(page);
    await expect(
      page
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('link', { name: 'Add bank account' }),
    ).toBeVisible();
    await expect(page.getByText('Hold the number to withdraw')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Withdraw: hold/ }),
    ).toHaveCount(0);
    await page.unroute('**/v1/me/withdrawal-quote');

    await posterReady(page);
    await expect(page.getByTestId('ready-line')).toHaveText(
      '₦1,900 ready to withdraw',
    );
    await expect(page.getByText('Hold the number to withdraw')).toBeVisible();
    // Its name says the amount, since a name replaces what is inside it.
    const hold = page.getByRole('button', {
      name: 'Your balance, ₦1,900. Withdraw: hold for a moment, or press Enter',
    });
    await expect(hold).toBeVisible();

    // Holding it opens Withdraw (it never sends money from Home).
    const box = await hold.boundingBox();
    if (!box) throw new Error('The balance has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(page).toHaveURL(/\/dashboard\/withdraw$/);
    await page.mouse.up();

    // Enter on it does the same, at once.
    await posterReady(page);
    await hold.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/withdraw$/);
  }

  test('after a tip, holding the balance opens Withdraw', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await holdOpensWithdraw(page, browser, testInfo);
  });

  test('hiding the balance survives a reload', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const balance = await posterReady(page);
    const eye = page.getByRole('button', { name: 'Hide balance' });
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(balance.getByText('Amount hidden')).toBeAttached();
    // The real amount is not in the page: a fixed stand-in is blurred instead (G2 #5).
    await expect(balance.locator('.dp-amt')).toHaveText('₦00,000');

    await page.reload();
    await posterReady(page);
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(balance.getByText('Amount hidden')).toBeAttached();

    // And showing it again lasts too.
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await posterReady(page);
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await expect(balance.getByText('Amount hidden')).toHaveCount(0);
    await expect(balance.locator('.dp-amt')).toHaveText('₦0');
  });

  test('the balance shows before the withdrawal quote answers; the pills wait for it', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/v1/me/withdrawal-quote', async (route) => {
      await answered;
      await route.continue();
    });
    await page.goto('/dashboard');
    const home = page.locator('.dp');
    await expect(home.getByTestId('balance')).toHaveText('₦0');
    await expect(home.locator('.dp-say')).toBeVisible();
    await expect(home.getByRole('navigation', { name: 'Actions' })).toHaveCount(
      0,
    );
    answer();
    await expect(
      home
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('button', { name: 'Share link' }),
    ).toBeVisible();
  });

  test('after a refresh fails, the balance says when it was last read', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const { handle } = await signUpRecipient(page, testInfo);
    const balance = await posterReady(page);
    await expect(balance).toHaveText('₦0');
    await expect(page.getByTestId('refresh-note')).toHaveCount(0);
    // The tip's live signal re-reads the summary, and that read fails.
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ status: 500, json: { error: 'boom' } }),
    );
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await expect(page.getByTestId('refresh-note')).toHaveText(/^Updated /, {
      timeout: 30_000,
    });
    // The last figures stay, marked as stale: never a blank or a made-up ₦0 after a failure.
    await expect(balance).toHaveText('₦0');
  });

  // Task 15: states, keyboard, targets and reduced motion.
  /** A new page with one cleared ₦2,000 tip: ₦1,900 to hold. */
  async function tippedHome(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
  ) {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await expect(async () => {
      const balance = await posterReady(page);
      await expect(balance).toHaveText('₦1,900', { timeout: 1000 });
      await expect(balance).toHaveAttribute('role', 'button', {
        timeout: 1000,
      });
    }).toPass({ timeout: 30_000 });
    return page.locator('.dp').getByTestId('balance');
  }

  test('states: offline disables money actions and says so', async ({
    page,
    browser,
    context,
  }, testInfo) => {
    test.setTimeout(90_000);
    const balance = await tippedHome(page, browser, testInfo);
    await context.setOffline(true);
    try {
      await expect(page.getByTestId('offline')).toHaveText(
        'You’re offline. Showing what we last had.',
      );
      // First among the banners.
      await expect(page.locator('.dp-banners > *').first()).toHaveAttribute(
        'data-testid',
        'offline',
      );
      const withdraw = page
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('button', { name: /Withdraw when you’re back online/ });
      await expect(withdraw).toBeVisible();
      await expect(withdraw).toBeDisabled();
      await expect(balance).not.toHaveAttribute('role', 'button');
      await expect(page.getByText('Hold the number to withdraw')).toHaveCount(
        0,
      );
    } finally {
      await context.setOffline(false);
    }
    await expect(page.getByTestId('offline')).toHaveCount(0);
    await expect(balance).toHaveAttribute('role', 'button');
  });

  test('states: a failed read shows That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/dashboard', (route) =>
      route.fulfill({ status: 500, json: { error: 'boom' } }),
    );
    await page.goto('/dashboard');
    const failed = page.locator('.dp-failed');
    await expect(
      failed.getByRole('heading', { name: 'That didn’t load.' }),
    ).toBeVisible();
    await expect(
      failed.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await expect(failed.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
    // Try again reads again: once the read works, Home shows.
    await page.unroute('**/v1/me/dashboard');
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.dp .dp-say')).toBeVisible();
  });

  test('states: page offline', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo, { live: false });
    await posterReady(page);
    await expect(page.locator('.dp .dp-chip')).toHaveText(
      'Your page is offline',
    );
    const actions = page.getByRole('navigation', { name: 'Actions' });
    // Never online (no welcome go-live), so never "back online"; and no share prompt (audit #17).
    await expect(
      actions.getByRole('link', { name: 'Put my page online' }),
    ).toBeVisible();
    await expect(
      page
        .locator('.dp')
        .getByText('Put your page online to start getting tips.'),
    ).toBeVisible();
    await expect(
      page.locator('.dp').getByText('Share your link. Your first tip'),
    ).toHaveCount(0);
    await expect(
      actions.getByRole('button', { name: 'Share link' }),
    ).toHaveCount(0);
  });

  test.describe('keyboard on a desktop', () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test('keyboard: every Home action is reachable', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      await tippedHome(page, browser, testInfo);
      await page.locator('.dps-logo').focus();
      const visited: { name: string; outline: string }[] = [];
      for (let i = 0; i < 40; i += 1) {
        await page.keyboard.press('Tab');
        const seen = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const name = (
            el.getAttribute('aria-label') ??
            el.textContent ??
            ''
          ).trim();
          return { name, outline: getComputedStyle(el).outlineStyle };
        });
        if (!seen) continue;
        visited.push(seen);
        if (seen.name.startsWith('Show QR')) break;
      }
      const names = visited.map((v) => v.name);
      const wanted = [
        /^Home$/,
        /^Tips$/,
        /^Earnings$/,
        /^Withdraw$/,
        /^Campaigns$/,
        /^My QR$/,
        /^Settings/,
        /^Sound$/,
        /notification/i,
        /^\S+( Pro)?$/,
        /^Hide balance$/,
        /^Your balance, ₦1,900\. Withdraw: hold/,
        /^Withdraw$/,
        /^Share link$/,
        /^Show QR$/,
      ];
      let at = 0;
      for (const want of wanted) {
        const found = names.findIndex((name, i) => i >= at && want.test(name));
        expect(
          found,
          `${want} after ${names.slice(0, at).join(' | ')}`,
        ).toBeGreaterThanOrEqual(at);
        at = found + 1;
      }
      for (const v of visited)
        expect(v.outline, `${v.name} shows no focus ring`).not.toBe('none');
      // Enter on the balance opens Withdraw.
      await page
        .getByRole('button', { name: /Withdraw: hold for a moment/ })
        .press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/withdraw$/);
    });
  });

  test.describe('with motion reduced', () => {
    test.use({ reducedMotion: 'reduce' });
    test('motion: reduced motion shows the final balance at once', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      await tippedHome(page, browser, testInfo);
      await page.goto('/dashboard');
      await expect(page.locator('.dp .dp-say')).toBeVisible();
      // No count-up: the first read after the sentence shows is the final amount.
      expect(
        await page.locator('.dp').getByTestId('balance').textContent(),
      ).toBe('₦1,900');
      const tape = page.locator('.dp-tape-track').first();
      expect(
        await tape.evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('none');
    });
  });
});

// The lower half (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–14): pit, numbers, tips,
// moments, all-time tips, the business band and the footer. Its own block, with the switch on.
test.describe('the lower half, with the switch on', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  /** Signs up, has one tip land (₦2,000 unless told), and opens the poster once it is in the balance. */
  async function withOneTip(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
    tip: { amount?: string; name?: string; message?: string } = {
      name: 'Ada M.',
    },
  ) {
    const who = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, who.handle, tip);
    await expect(async () => {
      const balance = await posterReady(page);
      await expect(balance).not.toHaveText('₦0', { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    return who;
  }

  test('numbers: a reset page with tips still shows its numbers', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    // The page as it reads after a confirmed reset (account-reset.spec.ts runs the real one).
    await page.goto('about:blank');
    await page.route('**/v1/me/profile', async (route) => {
      try {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({
          response,
          json: { data: { ...body.data, afterReset: { freeRename: true } } },
        });
      } catch {
        await route.fallback().catch(() => {});
      }
    });
    await posterReady(page);
    await expect(page.getByTestId('reset-setup')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Your numbers.' }),
    ).toBeVisible();
  });

  test('tips: the list, the latest note and the page card', async ({
    page,
    browser,
    context,
  }, testInfo) => {
    test.setTimeout(120_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const { handle } = await withOneTip(page, browser, testInfo, {
      name: 'Ada M.',
    });
    await tipAsVisitor(browser, handle, {
      name: 'Bola',
      message: 'Appreciate you.',
    });
    await expect(async () => {
      await posterReady(page);
      await expect(page.locator('.dp-trow')).toHaveCount(2, { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(
      page.getByRole('heading', { name: 'Your tips.' }),
    ).toBeVisible();
    await expect(
      page.locator('.dp-trow').filter({ hasText: 'Appreciate you.' }),
    ).toHaveCount(1);
    await expect(page.locator('.dp-pnote')).toContainText('Appreciate you.');
    const card = page.locator('.dp-pagecard');
    await expect(card).toContainText(`@${handle}`);
    await expect(card).toContainText('Your page is live');
    await card.getByRole('button', { name: 'Copy link' }).click();
    await expect(card.getByRole('status')).toHaveText('Link copied');
  });

  test('moments: the first tip’s moment can be shared, and taken off again', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const { handle } = await withOneTip(page, browser, testInfo);
    // Recorded with the page's name, so staff pages can be left out of the totals.
    const recorded = page.waitForRequest(
      (request) =>
        request.url().endsWith('/v1/events') &&
        (request.postData() ?? '').includes('moment_shared'),
    );
    const moment = page.locator('.dp-moment');
    const share = moment.getByRole('switch', {
      name: 'Share this moment on my page',
    });
    await expect(share).toHaveAttribute('aria-checked', 'false');
    await expect(moment).toContainText('Share on my page');
    await share.click();
    await expect(share).toHaveAttribute('aria-checked', 'true');
    await expect(moment.getByRole('status')).toHaveText('Shared on your page');
    expect((await recorded).postDataJSON()).toMatchObject({ handle });
    await share.click();
    await expect(share).toHaveAttribute('aria-checked', 'false');
    await expect(moment.getByRole('status')).toHaveText(
      'Removed from your page',
    );
  });

  test('all-time: the count is the real one', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { handle } = await withOneTip(page, browser, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Bola' });
    await expect(async () => {
      await posterReady(page);
      await expect(page.locator('.dp-allt .dp-n')).toHaveText('2', {
        timeout: 2000,
      });
    }).toPass({ timeout: 30_000 });
  });

  test('band: the business price comes from the API', async ({
    page,
  }, testInfo) => {
    // playwright.config.ts runs the API with BUSINESS_ENABLED=true, so the roles read answers.
    await signUpRecipient(page, testInfo);
    const response = await fetch(`${API_ORIGIN}/v1/pro/business-price`);
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as {
      data: { amountMinor: string };
    };
    const naira = `₦${(Number(data.amountMinor) / 100).toLocaleString('en-NG')}`;
    await posterReady(page);
    const band = page.locator('.dp-biz');
    await expect(band).toContainText('Business is now');
    await expect(band).toContainText(`${naira} a month.`);
    await expect(
      band.getByRole('link', { name: 'Add your business' }),
    ).toHaveAttribute('href', '/dashboard/business/apply');
  });

  test('band: the struck price is the stored old price, only when it is above the live price', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    let old: string | undefined = '1000000';
    await page.route('**/v1/pro/business-price', (route) =>
      route.fulfill({
        json: {
          data: {
            amountMinor: '500000',
            currency: 'NGN',
            interval: 'month',
            ...(old ? { oldAmountMinor: old } : {}),
          },
        },
      }),
    );
    await posterReady(page);
    const band = page.locator('.dp-biz');
    await expect(band.locator('del')).toHaveText('₦10,000');
    await expect(band).toContainText('₦5,000 a month.');
    // Not higher than the live price: no strike.
    old = '500000';
    await posterReady(page);
    await expect(page.locator('.dp-biz')).toContainText('₦5,000 a month.');
    await expect(page.locator('.dp-biz del')).toHaveCount(0);
    // None stored: no strike.
    old = undefined;
    await posterReady(page);
    await expect(page.locator('.dp-biz')).toContainText('₦5,000 a month.');
    await expect(page.locator('.dp-biz del')).toHaveCount(0);
  });

  test('pit: a balance draws coins, the run loads, hiding empties it; a new account has none', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const { handle } = await signUpRecipient(page, testInfo);
    await posterReady(page);
    await expect(page.locator('.dp-pit')).toHaveCount(0);
    // ₦5,000 keeps ₦4,750 after the fee: one coin (₦2,000 would make none; review M-7).
    await tipAsVisitor(browser, handle, {
      amount: '5,000 NGN',
      name: 'Ada M.',
    });
    const canvas = page.locator('.dp-pit canvas');
    await expect(async () => {
      await posterReady(page);
      await expect(canvas).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(canvas).toHaveAttribute('data-coins', '1');
    // ?lite=0 overrides the test browser's lite: the physics loads once the pit is in view.
    // (Not posterReady: it opens /dashboard again, without ?lite=0.) The config reduces motion
    // for every test; the physics needs it on.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/dashboard?lite=0');
    // The lower half waits for the summary and activity reads; the 3D stage loads beside them.
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    await canvas.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as Window & { __dpPitRunning?: boolean }).__dpPitRunning ===
            true,
        ),
      )
      .toBe(true);
    // The eye hides the balance, and the pit with it (review I-2).
    await page.getByRole('button', { name: 'Hide balance' }).click();
    await expect(canvas).toHaveAttribute('data-coins', '0');
    await expect(page.locator('.dp-pit')).toContainText(
      'Your balance is hidden, so the coins are too.',
    );
    await page.getByRole('button', { name: 'Hide balance' }).click();
  });

  test.describe('with motion reduced', () => {
    test.use({ reducedMotion: 'reduce' });
    test('pit: lite and reduced motion draw a still pile', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      await withOneTip(page, browser, testInfo, {
        amount: '5,000 NGN',
        name: 'Ada M.',
      });
      // ?lite=0: only reduced motion can keep the physics away here (review M-7).
      await page.goto('/dashboard?lite=0');
      const pit = page.locator('.dp-pit');
      await expect(pit.locator('canvas')).toBeVisible({ timeout: 20_000 });
      await expect(pit.locator('canvas')).toHaveAttribute('data-coins', '1');
      await expect(pit).toContainText('Each coin is ₦5,000.');
      await pit.scrollIntoViewIfNeeded();
      // The run module sets this while its loop runs (coin-pit-run.ts): never loaded here.
      expect(
        await page.evaluate(
          () =>
            (window as Window & { __dpPitRunning?: boolean }).__dpPitRunning ===
            true,
        ),
      ).toBe(false);
    });
  });

  // Owner, 15 Dec 2026: "Coin can go back to its original full width position." The pit is its own
  // full-width section where the reference puts it (SCREENS §1 item 13): after the poster head, its
  // tapes and the reminders, before "Your numbers."; the hanging notes stay up beside the sentence.
  test('pit: full width after the poster head and tapes; the notes stay beside the sentence', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await withOneTip(page, browser, testInfo, {
      amount: '5,000 NGN',
      name: 'Ada M.',
      message: 'Thanks for the patience.',
    });
    const pit = page.locator('.dp-pit');
    await expect(pit.locator('canvas')).toHaveAttribute('data-coins', '1');
    await expect(page.locator('.dp-pile .dp-note')).toHaveCount(1);
    const measure = () =>
      page.evaluate(() => {
        const q = (s: string) => document.querySelector(s);
        const loud = q('.dp-loud');
        const pit = q('.dp-pit');
        const canvas = q('.dp-pit canvas');
        const copy = q('.dp-loud .dp-copy');
        const pile = q('.dp-loud .dp-pile');
        const tapes = document.querySelectorAll('.dp-tape');
        const tape = tapes[tapes.length - 1] ?? null;
        const banners = q('.dp-banners');
        const lower = q('.dp-lower');
        const follows = (a: Element | null, b: Element | null) =>
          Boolean(
            a &&
            b &&
            a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
        const box = (el: Element | null) =>
          el?.getBoundingClientRect() ?? new DOMRect();
        const head = box(loud);
        const cv = box(canvas);
        const cp = box(copy);
        const pl = box(pile);
        return {
          outsideHead: Boolean(pit && !loud?.contains(pit)),
          afterHead: follows(loud, pit),
          afterTapes: follows(tape, pit),
          afterBanners: banners ? follows(banners, pit) : true,
          beforeLower: follows(pit, lower),
          fullWidth:
            Math.abs(cv.width - head.width) <= 2 &&
            Math.abs(cv.left - head.left) <= 2,
          belowHead: cv.top >= head.bottom,
          belowNotes: cv.top >= pl.bottom,
          // On a desktop the notes hang beside the sentence (to its right, overlapping it in height).
          notesBesideCopy: pl.left >= cp.right && pl.top < cp.bottom,
          canvasHeight: Math.round(cv.height),
        };
      });
    const phone = await measure();
    expect(phone).toEqual({
      outsideHead: true,
      afterHead: true,
      afterTapes: true,
      afterBanners: true,
      beforeLower: true,
      fullWidth: true,
      belowHead: true,
      belowNotes: true,
      notesBesideCopy: false,
      canvasHeight: 280,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => (await measure()).canvasHeight).toBe(340);
    expect(await measure()).toEqual({
      outsideHead: true,
      afterHead: true,
      afterTapes: true,
      afterBanners: true,
      beforeLower: true,
      fullWidth: true,
      belowHead: true,
      belowNotes: true,
      notesBesideCopy: true,
      canvasHeight: 340,
    });
  });
});

// Fix batch B (owner, 14 Dec 2026): the guards-off effects not yet built (gap audit D #19, #26,
// #27, #32). The automated browser is lite and the lane reduces motion, so the effects that need
// motion open with ?lite=0 and motion allowed.
test.describe('batch B effects', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  /** Records whether an element matching `selector` was ever added to the page. */
  const watchFor = (page: Page, selector: string) =>
    page.evaluate((sel) => {
      const w = window as unknown as { __seen: Record<string, boolean> };
      w.__seen ??= {};
      w.__seen[sel] = false;
      new MutationObserver(() => {
        if (document.querySelector(sel)) w.__seen[sel] = true;
      }).observe(document.body, { childList: true, subtree: true });
    }, selector);
  const seen = (page: Page, selector: string) =>
    page.evaluate(
      (sel) =>
        (window as unknown as { __seen: Record<string, boolean> }).__seen[sel],
      selector,
    );

  test('wipe: none with reduced motion', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    await watchFor(page, '.dps-wipe');
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/, { timeout: 15_000 });
    expect(await seen(page, '.dps-wipe')).toBe(false);
  });

  const cursorOf = (page: Page) =>
    page.locator('main.dps').evaluate((el) => getComputedStyle(el).cursor);

  test('cursor: none with reduced motion', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    expect(await cursorOf(page)).not.toContain('data:image');
  });

  test('tip arriving: a new tip plays "A tip is landing", then "You got tipped."', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { handle } = await signUpRecipient(page, testInfo);
    await page.goto('/dashboard');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    // Nothing plays for what was already there.
    await expect(page.locator('.dpw-act[open]')).toHaveCount(0);
    await tipAsVisitor(browser, handle, {
      name: 'Ada M.',
      message: 'For the coffee next time.',
    });
    // The live signal re-reads Home (the lane reduces motion: the act jumps to its end).
    const act = page.getByRole('dialog', { name: 'You got tipped.' });
    await expect(act).toBeVisible({ timeout: 20_000 });
    await expect(act).toContainText('“For the coffee next time.” Ada M.');
    await expect(act.locator('.dpw-stampx')).toHaveText('TIPPED');
    await expect(act).toContainText('Your TipMe balance');
    await act.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.dpw-act[open]')).toHaveCount(0);
  });
});
