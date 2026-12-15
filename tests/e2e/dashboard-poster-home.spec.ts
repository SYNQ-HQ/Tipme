import { expect, test, type Browser, type Page } from '@playwright/test';
import { accountOf, seedBusiness } from './business-fixtures';
import { fitsViewport, signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN } from './stack';

// The poster Home behind the dashboard_poster switch (plan 2026-12-12-dashboard-poster-home,
// Task 5): /dashboard picks it on the server while the switch is on, and today's Home otherwise.
// Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes /dashboard for every account on the lane, so nothing may run beside
// these tests (dashboard*.spec.ts expects today's Home). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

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

test("@alone with the switch off, Home is today's Home", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard');
  await expect(
    page.getByRole('heading', { name: 'Get your page ready to share' }),
  ).toBeVisible();
  await expect(page.getByTestId('balance')).toHaveText('₦0');
  await expect(page.locator('.dp')).toHaveCount(0);
  // @alone shell: with the switch off the site header and today's bar show.
  await expect(page.locator('.site-header')).toBeVisible();
  await expect(page.locator('.dps')).toHaveCount(0);
  await expect(page.locator('.dashboard-bar')).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Home again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone shell: with the switch on the purple frame replaces the header', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard');
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    await expect(page.locator('.site-header')).toBeHidden();
    await expect(page.locator('.site-footer')).toBeHidden();
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link')).toHaveText([
      'Home',
      'Tips',
      'Earnings',
      'Withdraw',
      'Campaigns',
      'My QR',
      // A new account has no recovery email yet: Settings carries the attention dot's words.
      /^Settings/,
    ]);
    await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Settings keeps the frame's own base scene (SCREENS.md §8).
    await page.goto('/dashboard/settings');
    await expect(page.locator('main.dps')).toBeVisible();
    await expect(page.locator('main.dps')).not.toHaveAttribute('data-scene');
  });

  test('@alone shell desktop: the account chip opens More', async ({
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

  test('@alone shell: leaving the dashboard brings the site header back', async ({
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

  test('@alone sound: the toggle starts off and is remembered', async ({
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

  test('@alone hero: a tip with a note today reads as the count and the note', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await tippedWithNote(page, browser, testInfo, 'Thanks for tonight!');
    await expect(page.locator('.dp .dp-say')).toHaveText(
      '1 tip today. The latest note: “Thanks for tonight!”',
    );
    const actions = page.getByRole('navigation', { name: 'Actions' });
    await expect(actions.getByRole('link', { name: 'Withdraw' })).toBeVisible();
    await expect(
      actions.getByRole('button', { name: 'Share link' }),
    ).toBeVisible();
    await expect(actions.getByRole('link', { name: 'Show QR' })).toBeVisible();
  });

  test('@alone hero: a long note keeps the page inside 390px', async ({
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

  test('@alone banners: the recovery email reminder is a banner with its action', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const banner = page
      .locator('.dp-banner')
      .filter({ hasText: 'Add a recovery email' });
    await expect(banner).toBeVisible();
    await expect(
      banner.getByRole('link', { name: 'Add recovery email' }),
    ).toBeVisible();
  });

  test('@alone banners: the take-back notice sits above the poster', async ({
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

  // PR #486 review: with "+ Sticker" in it, the top row ran to x≈1358, past the 1320 edge that
  // Withdraw (no sticker) lines up to.
  test('@alone header: with + Sticker the top row ends at the page edge, as on Withdraw', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    const rowEnd = () =>
      page.locator('.dps-nav').evaluate((nav) => {
        const kids = Array.from(nav.querySelectorAll('*')).filter(
          (el) => el.getClientRects().length > 0,
        );
        return {
          edge: nav.getBoundingClientRect().right,
          end: Math.max(...kids.map((el) => el.getBoundingClientRect().right)),
        };
      });
    await page.goto('/dashboard/withdraw');
    await expect(page.locator('.dps-nav')).toBeVisible();
    const withdraw = await rowEnd();
    await posterReady(page);
    await expect(page.getByRole('button', { name: '+ Sticker' })).toBeVisible();
    const home = await rowEnd();
    expect(withdraw.edge).toBe(1320);
    expect(home.edge).toBe(1320);
    expect(withdraw.end).toBeLessThanOrEqual(1320.5);
    expect(home.end).toBeLessThanOrEqual(1320.5);
    expect(Math.abs(home.end - withdraw.end)).toBeLessThanOrEqual(0.5);
  });

  test('@alone stickers: + Sticker adds one that survives a reload', async ({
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

  test('@alone stickers: on every screen but Withdraw, and gone while a sheet is open', async ({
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

  // Fix batch A (owner, 14 Dec 2026): the header carries the real TipMe logo, not typed text.
  test('@alone logo: the header logo is the real TipMe wordmark', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const logo = page.getByRole('link', { name: 'TipMe dashboard home' });
    await expect(logo.locator('.wordmark')).toBeVisible();
    await expect(logo).toHaveText('');
    const box = await logo.locator('.wordmark').boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(60);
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

  test('@alone stickers: dragging one onto the remove zone peels it off; the zone shows only while dragging', async ({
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

  test('@alone stickers: dropped anywhere else, a sticker moves and stays', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    const stickers = await oneSticker(page);
    const box = await stickers.first().boundingBox();
    if (!box) throw new Error('the sticker has no box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, box.y + 60, {
      steps: 6,
    });
    await page.mouse.up();
    await expect(stickers).toHaveCount(1);
    await expect(page.getByText('Drop here to remove')).toBeHidden();
    const moved = await stickers.first().boundingBox();
    expect(Math.abs((moved?.x ?? box.x) - (box.x - 120))).toBeLessThan(4);
  });

  test('@alone stickers: Delete or Backspace removes a focused sticker', async ({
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

  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ])
    test(`@alone stickers: + Sticker covers no button or link at ${size.width}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(size);
      await signUpRecipient(page, testInfo);
      await posterReady(page);
      const fab = page.getByRole('button', { name: '+ Sticker' });
      await expect(fab).toBeVisible();
      const box = await fab.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      // Every 120px down the page: a button fixed on screen would pass over something.
      const height = await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      );
      for (let y = 0; y <= height + 120; y += 120) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        const hits = await fab.evaluate((own) => {
          const a = own.getBoundingClientRect();
          return Array.from(
            document.querySelectorAll<HTMLElement>(
              'a, button, [role="button"]',
            ),
          )
            .filter(
              (el) => el !== own && !own.contains(el) && !el.contains(own),
            )
            .filter((el) => el.checkVisibility?.() ?? true)
            .filter((el) => {
              const b = el.getBoundingClientRect();
              return (
                b.width > 0 &&
                b.height > 0 &&
                a.left < b.right &&
                b.left < a.right &&
                a.top < b.bottom &&
                b.top < a.bottom
              );
            })
            .map(
              (el) =>
                el.textContent?.trim() ||
                el.getAttribute('aria-label') ||
                el.tagName,
            );
        });
        expect(hits, `at scroll ${y}`).toEqual([]);
      }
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

  test('@alone stage: lite shows the poster and loads no 3D', async ({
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

  test('@alone stage: with lite off the scene mounts or the poster stays', async ({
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

  test('@alone notes: three notes hang in the pile with amount and time', async ({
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
    await first.click();
    await expect(page).toHaveURL(/\/dashboard\/tips\//);
  });

  test('@alone notes: dragging a note does not open it', async ({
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

  test('@alone tape: a new account sees the share tape', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    await expect(page.locator('.dp-tape').first()).toContainText(
      'Put your QR where people can see it',
    );
  });

  test('@alone shell: every width has a nav, and More reaches Earnings, Campaigns and Settings', async ({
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

  test('@alone shell: the account switcher opens in full inside More', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const me = await signUpRecipient(page, testInfo, { live: false });
    const { userId } = await accountOf(me.email);
    await seedBusiness({ owner: userId, name: `Suya ${testInfo.workerIndex}` });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/dashboard');
      await page
        .locator('.dps-me, .dps-tabbar button')
        .filter({ visible: true })
        .first()
        .click();
      const sheet = page.getByRole('dialog', { name: 'More' });
      await sheet.getByRole('button', { name: /^Account:/ }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const signOut = menu.getByRole('menuitem', { name: 'Sign out' });
      await signOut.scrollIntoViewIfNeeded();
      await expect(signOut).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });

  test.describe('with a dark system theme', () => {
    test.use({ colorScheme: 'dark' });
    test('@alone theme: Home, Withdraw, Tips, Earnings and Settings turn dark; a page not yet remade stays light and has no toggle', async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await signUpRecipient(page, testInfo);
      for (const path of [
        '/dashboard',
        '/dashboard/withdraw',
        '/dashboard/tips',
        // Remade for dark with the poster Earnings (#459).
        '/dashboard/earnings',
        '/dashboard/settings',
      ]) {
        await page.goto(path);
        await expect(page.locator('main.dps')).toHaveAttribute(
          'data-theme',
          'dark',
        );
        await expect(
          page.getByRole('button', { name: /^Switch to .* theme$/ }),
        ).toBeVisible();
      }
      // Referrals is still today's screen, with no dark look (isDarkReady in lib/dashboard-nav.ts).
      await page.goto('/dashboard/referrals');
      // The server paints every page light (it cannot know the theme); the browser's theme applies
      // once the page has hydrated. The account chip's name shows only after the profile is read in
      // the browser, so "light" is checked after that, never on the server's first paint.
      await expect(page.locator('.dps-me .dps-me-name')).not.toBeEmpty();
      await expect(page.locator('main.dps')).toHaveAttribute(
        'data-theme',
        'light',
      );
      await expect(
        page.getByRole('button', { name: /^Switch to .* theme$/ }),
      ).toHaveCount(0);
    });
  });

  test.describe('shell on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('@alone shell phone: the tab bar has Home, Tips, My QR, Withdraw and More', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard');
      const bar = page.getByRole('navigation', { name: 'Dashboard' });
      await expect(bar).toBeVisible();
      for (const name of ['Home', 'Tips', 'My QR', 'Withdraw'])
        await expect(bar.getByRole('link', { name })).toBeVisible();
      await expect(bar.getByRole('button', { name: 'More' })).toBeVisible();
      await expect(bar.getByRole('link', { name: 'My QR' })).toHaveAttribute(
        'href',
        '/dashboard/qr',
      );
      await expect(bar.getByRole('link', { name: 'Home' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    test('@alone shell phone: More opens a sheet with every other page and closes on Escape', async ({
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

    test('@alone stage: phones show the stage on top at 230px', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard');
      const stage = page.locator('.dp-stage');
      await expect(stage).toBeVisible();
      const box = await stage.boundingBox();
      const greeting = await page.locator('#dp-greeting').boundingBox();
      expect(box?.height).toBe(230);
      expect(box && greeting && box.y < greeting.y).toBe(true);
    });

    test('@alone shell phone: the bell stays on screen beside the Test mode badge', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard');
      const nav = page.locator('.dps-nav');
      await expect(nav.getByText(/^Test mode/)).toBeVisible();
      const bell = nav.getByRole('button', { name: /^Notifications/ });
      await expect(bell).toBeVisible();
      const box = await bell.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    });

    test('@alone shell phone: no sideways scroll', async ({
      page,
    }, testInfo) => {
      await signUpRecipient(page, testInfo);
      await page.goto('/dashboard');
      await expect(page.locator('main.dps')).toBeVisible();
      expect(await fitsViewport(page)).toBe(true);
    });
  });

  test('@alone a new account sees ₦0, the first-tip sentence and Share link', async ({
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

  test('@alone the balance cannot be held with nothing to withdraw', async ({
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
        .getByRole('link', { name: 'Add a bank account to withdraw' }),
    ).toBeVisible();
    await expect(page.getByText('Hold the number to withdraw')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /Withdraw: hold/ }),
    ).toHaveCount(0);
    await page.unroute('**/v1/me/withdrawal-quote');

    await posterReady(page);
    await expect(page.getByTestId('ready')).toHaveText(
      'Ready to withdraw ₦1,900',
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

  test('@alone after a tip, holding the balance opens Withdraw', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await holdOpensWithdraw(page, browser, testInfo);
  });

  // The @mobile project skips @alone tests, so the phone run is here, at the phone project's size.
  test.describe('on a phone', () => {
    test.use({ viewport: { width: 360, height: 800 } });
    test('@alone after a tip, holding the balance opens Withdraw', async ({
      page,
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      await holdOpensWithdraw(page, browser, testInfo);
    });
  });

  test('@alone hiding the balance survives a reload', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    const balance = await posterReady(page);
    const eye = page.getByRole('button', { name: 'Hide balance' });
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(balance.getByText('Amount hidden')).toBeAttached();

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
  });

  test('@alone no sideways scroll at 390', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpRecipient(page, testInfo);
    await posterReady(page);
    expect(await fitsViewport(page)).toBe(true);
  });

  test('@alone at 320, a long one-word first name and the add-bank pill wrap, never clip', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const { handle } = await signUpRecipient(page, testInfo);
    await sql('UPDATE profiles SET display_name = $2 WHERE handle_lower = $1', [
      handle.toLowerCase(),
      'Oluwatobilobaadeyemi Okafor',
    ]);
    // A returning person with money and no bank saved: the summary as read, with a balance.
    await page.route('**/v1/me/dashboard', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: Record<string, unknown>;
      };
      body.data.availableMinor = '190000';
      await route.fulfill({ response, json: body });
    });
    await page.route('**/v1/me/withdrawal-quote', (route) =>
      route.fulfill({
        json: { data: { inReview: false, state: 'no_destination' } },
      }),
    );
    await posterReady(page);
    await expect(page.locator('.dp-hi')).toContainText('Oluwatobilobaadeyemi');
    const pill = page
      .getByRole('navigation', { name: 'Actions' })
      .getByRole('link', { name: 'Add a bank account to withdraw' });
    await expect(pill).toBeVisible();
    const clipped = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          return (
            el.scrollWidth > el.clientWidth + 1 ||
            box.left < 0 ||
            box.right > window.innerWidth
          );
        });
    expect(await clipped('.dp-hi')).toBe(false);
    expect(await clipped('.dp-acts .dp-pill-white')).toBe(false);
    expect(await fitsViewport(page)).toBe(true);
  });

  test('@alone the balance shows before the withdrawal quote answers; the pills wait for it', async ({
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

  test('@alone after a refresh fails, the balance says when it was last read', async ({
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

  test('@alone states: offline disables money actions and says so', async ({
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

  test('@alone states: a failed read shows That didn’t load.', async ({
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

  test('@alone states: no bank', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/dashboard', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: Record<string, unknown>;
      };
      body.data.availableMinor = '190000';
      await route.fulfill({ response, json: body });
    });
    await page.route('**/v1/me/withdrawal-quote', (route) =>
      route.fulfill({
        json: { data: { inReview: false, state: 'no_destination' } },
      }),
    );
    const balance = await posterReady(page);
    await expect(
      page
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('link', { name: 'Add a bank account to withdraw' }),
    ).toBeVisible();
    await expect(balance).not.toHaveAttribute('role', 'button');
  });

  test('@alone states: page offline', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo, { live: false });
    await posterReady(page);
    await expect(page.locator('.dp .dp-chip')).toHaveText(
      'Your page is offline',
    );
    await expect(
      page
        .getByRole('navigation', { name: 'Actions' })
        .getByRole('link', { name: 'Put my page back online' }),
    ).toBeVisible();
  });

  test.describe('keyboard on a desktop', () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test('@alone keyboard: every Home action is reachable', async ({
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

  test('@alone targets: every Home control is at least 44px', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    await tippedHome(page, browser, testInfo);
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await posterReady(page);
      await expect(page.locator('.dp-lower')).toBeVisible({ timeout: 20_000 });
      const small = await page.evaluate(() => {
        const out: string[] = [];
        const controls = document.querySelectorAll<HTMLElement>(
          'main.dps a, main.dps button, main.dps [role=button], main.dps [role=switch]',
        );
        for (const el of controls) {
          if (el.closest('.dp-stk, .sr-only, .dp-sr, dialog:not([open])'))
            continue;
          const box = el.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const style = getComputedStyle(el);
          if (style.visibility === 'hidden' || style.display === 'none')
            continue;
          // A switch's target is its own 44px-tall button (.dp-sw), wider than the track it draws.
          if (box.width < 43.5 || box.height < 43.5)
            out.push(
              `${el.tagName.toLowerCase()}.${el.className} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}" ${Math.round(box.width)}×${Math.round(box.height)}`,
            );
        }
        return out;
      });
      expect(small, `${viewport.width}px`).toEqual([]);
    }
  });

  test.describe('with motion reduced', () => {
    test.use({ reducedMotion: 'reduce' });
    test('@alone motion: reduced motion shows the final balance at once', async ({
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
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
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

  test('@alone numbers: Today, This week and seven bars', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    await expect(
      page.getByRole('heading', { name: 'Your numbers.' }),
    ).toBeVisible();
    await expect(page.locator('.dp-stat')).toHaveCount(2);
    const bars = page.locator('.dp-chart button');
    await expect(bars).toHaveCount(7);
    // On a phone every bar is a 44px target (review I-6).
    await page.setViewportSize({ width: 390, height: 844 });
    for (const box of await bars.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect()),
    )) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(bars.last()).toHaveAttribute('aria-label', /^Today: ₦/);
    // The chart card's own Earnings link, not the nav's (review I-3).
    await page
      .getByRole('region', { name: 'Your numbers.' })
      .getByRole('link', { name: 'Earnings', exact: true })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/earnings$/);
  });

  test('@alone numbers: a reset page with tips still shows its numbers', async ({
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

  test('@alone tips: the list, the latest note and the page card', async ({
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

  test('@alone moments: the first tip’s moment can be shared, and taken off again', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await withOneTip(page, browser, testInfo);
    const moment = page.locator('.dp-moment');
    const share = moment.getByRole('switch', {
      name: 'Share this moment on my page',
    });
    await expect(share).toHaveAttribute('aria-checked', 'false');
    await expect(moment).toContainText('Share on my page');
    await share.click();
    await expect(share).toHaveAttribute('aria-checked', 'true');
    await expect(moment.getByRole('status')).toHaveText('Shared on your page');
    await share.click();
    await expect(share).toHaveAttribute('aria-checked', 'false');
    await expect(moment.getByRole('status')).toHaveText(
      'Removed from your page',
    );
  });

  test('@alone all-time: the count is the real one', async ({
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

  test('@alone band: the business price comes from the API', async ({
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

  test('@alone band: the struck price is the stored old price, only when it is above the live price', async ({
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

  test('@alone pit: a balance draws coins, the run loads, hiding empties it; a new account has none', async ({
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
    test('@alone pit: lite and reduced motion draw a still pile', async ({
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
  test('@alone pit: full width after the poster head and tapes; the notes stay beside the sentence', async ({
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

  // PR #486 review: coins sat on the pit's very edge, and a 1440 coin hung over the tape below.
  test('@alone pit: a still pile rests inside the box, clear of its edges', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await withOneTip(page, browser, testInfo, {
      amount: '5,000 NGN',
      name: 'Ada M.',
    });
    const canvas = page.locator('.dp-pit canvas');
    await expect(canvas).toHaveAttribute('data-coins', '1');
    await canvas.scrollIntoViewIfNeeded();
    // The test browser is lite: the still pile. Its lit pixels lie inside the box with a margin.
    const lit = await canvas.evaluate((el) => {
      const cv = el as HTMLCanvasElement;
      const ctx = cv.getContext('2d');
      if (!ctx) return null;
      const { width: w, height: h } = cv;
      const px = ctx.getImageData(0, 0, w, h).data;
      let minX = w;
      let maxX = -1;
      let maxY = -1;
      for (let y = 0; y < h; y += 1)
        for (let x = 0; x < w; x += 1)
          if ((px[(y * w + x) * 4 + 3] ?? 0) > 0) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
      const k = w / cv.clientWidth;
      return {
        left: minX / k,
        right: cv.clientWidth - (maxX + 1) / k,
        bottom: cv.clientHeight - (maxY + 1) / k,
      };
    });
    expect(lit).not.toBeNull();
    expect(lit!.left).toBeGreaterThanOrEqual(16);
    expect(lit!.right).toBeGreaterThanOrEqual(16);
    expect(lit!.bottom).toBeGreaterThanOrEqual(16);
  });

  // PR #486 review: "Monthly recap · Pro" on the locked tile was grey on near-black (opacity .5).
  test('@alone all-time: the locked recap line reads at 4.5:1 or more on a phone', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await withOneTip(page, browser, testInfo);
    const line = page.locator('.dp-report.dp-locked small');
    await expect(line).toHaveText('Monthly recap · Pro', { timeout: 20_000 });
    const ratio = await line.evaluate((el) => {
      const rgba = (c: string) => {
        const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
        return [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0, m[3] ?? 1] as const;
      };
      // Each layer from the first opaque background up to the text, with every opacity on the way.
      const chain: Element[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n);
      let bg: [number, number, number] = [255, 255, 255];
      let alpha = 1;
      const over = (
        under: [number, number, number],
        top: readonly number[],
        a: number,
      ): [number, number, number] => [
        (top[0] ?? 0) * a + under[0] * (1 - a),
        (top[1] ?? 0) * a + under[1] * (1 - a),
        (top[2] ?? 0) * a + under[2] * (1 - a),
      ];
      const opacityFrom: number[] = [];
      for (const n of chain) {
        const style = getComputedStyle(n);
        alpha *= Number(style.opacity);
        opacityFrom.push(alpha);
      }
      // The text's own colour, through every opacity, over what lies under it.
      let under: [number, number, number] = bg;
      chain.forEach((n, i) => {
        const c = rgba(getComputedStyle(n).backgroundColor);
        const groupAlpha = (opacityFrom[i] ?? 1) / (opacityFrom[0] ?? 1);
        if ((c[3] ?? 0) > 0) under = over(under, c, (c[3] ?? 1) * groupAlpha);
      });
      bg = under;
      const fg = rgba(getComputedStyle(el).color);
      const text = over(bg, fg, (fg[3] ?? 1) * (opacityFrom.at(-1) ?? 1));
      const lum = ([r, g, b]: [number, number, number]) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const [a, b] = [lum(text), lum(bg)].sort((x, y) => y - x);
      return (a! + 0.05) / (b! + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  // Needs the poster frame (plan Task 1) to render PosterFooter after its children.
  test('@alone footer: the poster footer replaces the site footer', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.setViewportSize({ width: 390, height: 844 });
    await posterReady(page);
    await expect(page.locator('.site-footer')).toBeHidden();
    const foot = page.locator('.dps-foot');
    await expect(foot.getByRole('link', { name: 'Privacy' })).toBeVisible();
    await expect(foot.getByRole('link', { name: 'Terms' })).toBeVisible();
    // The landing's band (fix batch A): the whole word, no letter cut by its box.
    const word = page.locator('.dps-foot .mega .mword');
    await expect(word).toBeVisible();
    await expect(word).toHaveText('tipme');
    await word.scrollIntoViewIfNeeded();
    const cut = await word.evaluate((el) => {
      const band = el.closest('.mega');
      if (!band) return ['no band'];
      const outer = band.getBoundingClientRect();
      const out: string[] = [];
      if (band.scrollHeight > band.clientHeight + 1) out.push('band overflows');
      for (const letter of Array.from(el.children)) {
        const r = letter.getBoundingClientRect();
        if (r.top < outer.top - 0.5 || r.bottom > outer.bottom + 0.5)
          out.push(`${letter.textContent} cut top/bottom`);
        if (r.left < outer.left - 0.5 || r.right > outer.right + 0.5)
          out.push(`${letter.textContent} cut left/right`);
      }
      return out;
    });
    expect(cut).toEqual([]);
    expect(await fitsViewport(page)).toBe(true);
  });
});

// Fix batch B (owner, 14 Dec 2026): the guards-off effects not yet built (gap audit D #19, #26,
// #27, #32). The automated browser is lite and the lane reduces motion, so the effects that need
// motion open with ?lite=0 and motion allowed.
test.describe('batch B effects', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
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

  test('@alone wipe: the next scene’s colour floods on navigation, then is gone', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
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
    // The flood plays first (430ms); a first load still busy with the 3D stage can slow it.
    await expect(page).toHaveURL(/\/dashboard\/tips$/, { timeout: 15_000 });
    expect(await seen(page, '.dps-wipe')).toBe(true);
    await expect(page.locator('.dps-wipe')).toHaveCount(0);
  });

  test('@alone wipe: none with reduced motion', async ({ page }, testInfo) => {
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

  /**
   * The page sees no WebGL, so Home keeps its still poster and never mounts the 3D stage (the
   * stage's own check, hasWebGL). With ?lite=0 on Linux CI's software GL, the stage's first frames
   * hold the page's main thread for about 9 seconds, and every check made meanwhile (an
   * expect.poll of 5) waits behind them. The heart does not depend on the stage.
   */
  const withoutWebGL = (page: Page) =>
    page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        kind: string,
        ...rest: unknown[]
      ) {
        if (/^(experimental-)?webgl/.test(kind)) return null;
        return (getContext as (...a: unknown[]) => unknown).call(
          this,
          kind,
          ...rest,
        );
      } as typeof getContext;
    });

  test('@alone cursor: the heart pointer on desktop', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await withoutWebGL(page);
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    await expect.poll(() => cursorOf(page)).toContain('data:image/svg+xml');
    // Bigger and black on links and buttons.
    const pill = page.locator('.dp .dp-pill').first();
    expect(await pill.evaluate((el) => getComputedStyle(el).cursor)).toContain(
      '0b0b0b',
    );
  });

  test('@alone cursor: none with reduced motion', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    expect(await cursorOf(page)).not.toContain('data:image');
  });

  test('@alone cursor: none on touch', async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    expect(await cursorOf(page)).not.toContain('data:image');
    await context.close();
  });

  test('@alone ripple: pressing a pill ripples from the tap', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard?lite=0');
    await expect(page.locator('.dp').getByTestId('balance')).toBeVisible({
      timeout: 20_000,
    });
    await watchFor(page, '.dp-pill .dps-ripple');
    await page.locator('.dp .dp-pill').first().click();
    expect(await seen(page, '.dp-pill .dps-ripple')).toBe(true);
    // Gone after its 0.6 s.
    await expect(page.locator('.dps-ripple')).toHaveCount(0);
  });

  test('@alone tip arriving: a new tip plays "A tip is landing", then "You got tipped."', async ({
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
