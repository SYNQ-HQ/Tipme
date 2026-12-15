import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { fitsViewport, signUpRecipient, tipAsVisitor } from './helpers';
import { enrolOwner } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { WITHDRAWALS_SPREAD_MS } from '../../apps/web/src/lib/live-timing';

// The dashboard hints behind the dashboard_poster switch (owner, 15 Dec 2026; hints board H1–H16,
// S1, S2, W1): a small tip beside each hidden move, one gentle nudge, gone for good on this device
// after the move or after 3 visits (a visit is a browser session: a new tab here). "Show tips
// again" (Settings, On this device) brings them back. Behaviour only: how they look is checked by
// eye on the PR's photos. No real money: the test stack's pretend provider pays.
//
// @alone: the switch changes /dashboard and /ops for every account on the lane, so nothing may run
// beside these. Serial in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial' });

const KEY = 'tm-dp-hints';
const SESSION_KEY = 'tm-dp-hints-s';

const hint = (page: Page, id: string) => page.locator(`[data-hint="${id}"]`);

/** What the hints keep in this browser: { H1: { v, d } ... }. */
const kept = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? '{}'),
    KEY,
  ) as Promise<Record<string, { v: number; d: boolean }>>;

/** The nudges played on this page load (a tests-only count, kept only for an automated browser). */
const nudges = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __dphxNudges?: Record<string, number> })
        .__dphxNudges ?? {},
  );

/** A new recipient with one ₦2,000 tip (₦1,900 to withdraw). */
async function withOneTip(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
  amount = '2,000 NGN',
) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, {
    amount,
    name: 'Ada M.',
    message: 'Thanks',
  });
  return handle;
}

/** Home, once it has read everything and the balance can be held. */
async function homeReady(page: Page, search = '') {
  await page.goto(`/dashboard${search}`);
  await expect(page.locator('.dp .dp-say')).toBeVisible({ timeout: 20_000 });
  return page.getByRole('button', { name: /Withdraw: hold for a moment/ });
}

async function withdrawReady(page: Page, search = '') {
  await page.goto(`/dashboard/withdraw${search}`);
  const field = page.locator('.dpw').getByLabel('How much?');
  await expect(field).toBeVisible({ timeout: 20_000 });
  return field;
}

/** A new tab in the same browser: the same kept hints, a new session (a new visit). */
async function newVisit(context: BrowserContext) {
  return context.newPage();
}

test("@alone with the switch off: no hints, nothing kept, and today's Withdraw field", async ({
  page,
  browser,
}, testInfo) => {
  test.skip(
    !testInfo.project.name.startsWith('desktop'),
    'One browser shows it',
  );
  await setPosterSwitch(false);
  await withOneTip(page, browser, testInfo);
  await page.goto('/dashboard');
  await expect(page.locator('.dashboard-bar')).toBeVisible();
  await expect(page.locator('[data-hint]')).toHaveCount(0);
  await page.goto('/dashboard/withdraw');
  await expect(page.getByTestId('withdraw-available')).toHaveText('₦1,900');
  await expect(page.getByLabel('Amount (NGN)')).toBeVisible();
  await expect(page.locator('.dpw')).toHaveCount(0);
  await expect(page.locator('[data-hint], .dphx-tip, .dphx-slip')).toHaveCount(
    0,
  );
  await page.goto('/dashboard/settings');
  await expect(page.getByText('Show tips again')).toHaveCount(0);
  await page.goto('/dashboard/help');
  await expect(page.getByText('Hold, drag, throw.')).toHaveCount(0);
  expect(
    await page.evaluate(
      ([k, s]) => [localStorage.getItem(k), sessionStorage.getItem(s)],
      [KEY, SESSION_KEY] as const,
    ),
  ).toEqual([null, null]);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's dashboard again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test.describe('motion on, lite off', () => {
    test.use({ reducedMotion: 'no-preference' });
    // No WebGL in these tests: the poster's 3D stage is not under test, and on CI's software
    // renderer it starves the page (late timers, slow navigation, "not stable" clicks). The stage
    // then keeps the still poster, as on a browser without WebGL; every hint behaves the same.
    test.beforeEach(async ({ context }) => {
      await context.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          kind: string,
          ...rest: unknown[]
        ) {
          if (kind === 'webgl' || kind === 'webgl2') return null;
          return (get as (...a: unknown[]) => unknown).call(
            this,
            kind,
            ...rest,
          );
        } as typeof get;
      });
    });

    test('@alone H1: beside Your balance, one nudge per visit, gone after the hold; then H2', async ({
      page,
      browser,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await withOneTip(page, browser, testInfo);
      const hold = await homeReady(page, '?lite=0');
      const h1 = hint(page, 'H1');
      await expect(h1).toHaveText('Hold the number to withdraw');
      // Beside "Your balance", never on the number; read with the number, never announced.
      await expect(
        page.locator('.dp-bal-label [data-hint="H1"]'),
      ).toBeVisible();
      await expect(hold).toHaveAttribute('aria-describedby', 'dphx-H1');
      await expect(h1).not.toHaveAttribute('aria-live');
      await expect.poll(() => nudges(page)).toMatchObject({ H1: 1 });
      expect((await kept(page)).H1).toEqual({ v: 1, d: false });
      // Today's permanent small line is the hint now: only one of it.
      await expect(page.getByText('Hold the number to withdraw')).toHaveCount(
        1,
      );

      // The same visit again: still shown, not counted again, no second nudge.
      await homeReady(page, '?lite=0');
      await expect(h1).toBeVisible();
      await page.waitForTimeout(1500);
      expect(await nudges(page)).toEqual({});
      expect((await kept(page)).H1).toEqual({ v: 1, d: false });

      // The move: Enter on the number opens Withdraw. Back on Home, H1 is gone and H2 takes its place.
      await hold.press('Enter');
      await expect(page).toHaveURL(/\/dashboard\/withdraw$/);
      expect((await kept(page)).H1?.d).toBe(true);
      await homeReady(page, '?lite=0');
      await expect(h1).toHaveCount(0);
      const h2 = hint(page, 'H2');
      await expect(h2).toHaveText('Tap the eye to hide your balance');
      await expect(
        page.getByRole('button', { name: 'Hide balance' }),
      ).toHaveAttribute('aria-describedby', 'dphx-H2');
      // The move: the hint stays until the screen is left, so nothing jumps under a hand.
      await page.getByRole('button', { name: 'Hide balance' }).click();
      await expect(h2).toBeVisible();
      expect((await kept(page)).H2?.d).toBe(true);
      await homeReady(page);
      await expect(h2).toHaveCount(0);
      await expect(page.locator('.dp-bal-label [data-hint]')).toHaveCount(0);
    });

    test('@alone H1: gone after 3 visits; Show tips again brings every tip back, and ends them', async ({
      page,
      browser,
      context,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(120_000);
      await withOneTip(page, browser, testInfo);
      for (let visit = 1; visit <= 3; visit += 1) {
        const tab = await newVisit(context);
        await homeReady(tab);
        await expect(hint(tab, 'H1')).toBeVisible();
        await expect.poll(async () => (await kept(tab)).H1?.v).toBe(visit);
        await tab.close();
      }
      const fourth = await newVisit(context);
      await homeReady(fourth);
      await expect(
        fourth.locator('.dp-bal-label [data-hint="H1"]'),
      ).toHaveCount(0);
      // H2 waits for H1 to go: now it shows.
      await expect(hint(fourth, 'H2')).toBeVisible();

      // S1: on while any tip is still to show.
      await fourth.goto('/dashboard/settings#this-device');
      const card = fourth.getByRole('region', { name: 'On this device' });
      const again = card.getByRole('checkbox', { name: 'Show tips again' });
      await expect(again).toBeChecked({ timeout: 20_000 });
      await expect(card).toContainText(
        'Small tips show beside hidden moves, like holding your balance. Each goes once you try it, or after 3 visits.',
      );
      // Off ends them all now.
      await again.uncheck();
      await expect(card).toContainText(
        'Brings back the small tips beside hidden moves, like holding your balance.',
      );
      await homeReady(fourth);
      await expect(fourth.locator('[data-hint]')).toHaveCount(0);
      // On brings every tip back from the start.
      await fourth.goto('/dashboard/settings#this-device');
      await again.check();
      await expect(again).toBeChecked();
      await homeReady(fourth);
      await expect(hint(fourth, 'H1')).toBeVisible();
      expect((await kept(fourth)).H1).toEqual({ v: 1, d: false });
      await fourth.close();
    });

    test('@alone W1 and H6: the field’s look, the caret on desktop, the hint and the black too-much slip', async ({
      page,
      browser,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await withOneTip(page, browser, testInfo);
      const field = await withdrawReady(page, '?lite=0');
      const h6 = hint(page, 'H6');
      await expect(h6).toHaveText('Type an amount, or pick one below.');
      // On the "How much?" line; read before "Available", the field's name unchanged.
      await expect(page.locator('.dphx-lrow [data-hint="H6"]')).toBeVisible();
      const described = (await field.getAttribute('aria-describedby')) ?? '';
      expect(described.split(' ')[0]).toBe('dphx-H6');
      expect(described.split(' ')).toHaveLength(2);
      await expect(field).toHaveAccessibleName('How much?');
      // Desktop: the caret is already in the field when Withdraw opens.
      await expect(field).toBeFocused();
      await expect.poll(() => nudges(page)).toMatchObject({ H6: 1 });

      const amt = page.locator('.dpw .dpw-amt');
      const line = () =>
        amt.evaluate((el) => {
          const s = getComputedStyle(el, '::after');
          return { h: s.height, bg: s.backgroundColor };
        });
      const ring = () =>
        amt.evaluate((el) => getComputedStyle(el).outlineStyle);
      // Focused: a solid white 4px underline, and no ring for a pointer or the page's own focus.
      await expect.poll(line).toEqual({ h: '4px', bg: 'rgb(255, 255, 255)' });
      expect(await ring()).toBe('none');
      // Idle: a thin 70% white underline.
      await page.locator('#dpw-hi').click();
      await expect.poll(line).toEqual({
        h: '2px',
        bg: 'rgba(255, 255, 255, 0.7)',
      });
      // Keyboard focus: the white ring, 8px out.
      await field.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(field).toBeFocused();
      expect(
        await amt.evaluate((el) => {
          const s = getComputedStyle(el);
          return [s.outlineStyle, s.outlineWidth, s.outlineOffset];
        }),
      ).toEqual(['solid', '3px', '8px']);

      // Too much: the black slip (white words) and a black underline. The amount path is today's.
      await field.fill('900000');
      const slip = page.locator('.dpw .dpw-hint[data-bad]');
      await expect(slip).toBeVisible();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(
        await slip.evaluate((el) => {
          const s = getComputedStyle(el);
          return [s.backgroundColor, s.color, s.fontSize];
        }),
      ).toEqual(['rgb(11, 11, 11)', 'rgb(255, 255, 255)', '14px']);
      await expect.poll(async () => (await line()).bg).toBe('rgb(11, 11, 11)');
      // Typing was the move: H6 is done, but stays until Withdraw is left.
      await expect(h6).toBeVisible();
      expect((await kept(page)).H6?.d).toBe(true);
      await withdrawReady(page);
      await expect(h6).toHaveCount(0);
      // The field's look stays for good.
      await page.locator('#dpw-hi').click();
      await expect.poll(async () => (await line()).h).toBe('2px');
    });

    test('@alone H7 and H8: the circle nudges once; the bar’s hint, hidden mid-hold; H12 after the moment', async ({
      page,
      browser,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(WITHDRAWALS_SPREAD_MS + 150_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await withOneTip(page, browser, testInfo);
      await withdrawReady(page, '?lite=0');
      // H7: no words of its own; its nudge plays once.
      await expect(hint(page, 'H7')).toHaveCount(0);
      await expect
        .poll(() => nudges(page), { timeout: 5000 })
        .toMatchObject({
          H7: 1,
        });
      // A hold that fills is the move.
      const circle = page.getByRole('button', {
        name: /Press and hold to choose how much to withdraw/,
      });
      await circle.focus();
      await page.keyboard.down(' ');
      await page.waitForTimeout(900);
      await page.keyboard.up(' ');
      await expect.poll(async () => (await kept(page)).H7?.d).toBe(true);

      const poster = page.locator('.dpw');
      await poster.getByRole('button', { name: 'All of it' }).click();
      await poster.getByRole('button', { name: 'Continue' }).click();
      const sheet = page.getByRole('dialog', { name: 'Check and confirm' });
      const h8 = sheet.locator('[data-hint="H8"]');
      await expect(h8).toHaveText('Keep holding until the bar fills.');
      const bar = sheet.getByRole('button', {
        name: 'Press and hold to withdraw ₦1,900',
      });
      await expect(bar).toHaveAttribute('aria-describedby', 'dphx-H8');
      // Pressed: the hint hides at once (its space kept), so nothing moves under the finger.
      await bar.focus();
      await page.keyboard.down(' ');
      await expect(h8).toHaveCSS('visibility', 'hidden');
      await page.waitForTimeout(1500);
      await page.keyboard.up(' ');
      const act = page.locator('.dpw-act');
      await expect(act.getByRole('heading', { level: 2 })).toHaveText(
        'Leaving TipMe',
      );
      expect((await kept(page)).H8?.d).toBe(true);
      // No hint over the money moment.
      await expect(page.locator('.dphx-slip')).toHaveCount(0);
      await act.getByRole('button', { name: 'Close' }).click();
      await expect(act).toHaveCount(0);
      // H12: after the moment closes, a slip with a way to Settings.
      const h12 = page.locator('[data-hint="H12"]');
      await expect(h12).toContainText(
        'Money moments can be turned off in Settings.',
      );
      await h12.getByRole('link', { name: 'Open Settings' }).click();
      await expect(page).toHaveURL(/\/dashboard\/settings#this-device$/);
      expect((await kept(page)).H12?.d).toBe(true);
    });

    test('@alone Everywhere: + Sticker, then peel; sound in the next visit; the heart cursor after', async ({
      page,
      browser,
      context,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await withOneTip(page, browser, testInfo);
      await homeReady(page);
      // H9 hangs under "+ Sticker" in the top row; one Everywhere hint per visit.
      const fab = page.locator('.dps-nav .dp-stkfab');
      await expect(hint(page, 'H9')).toHaveText(
        'Slap a sticker anywhere on the page.',
      );
      await expect(fab).toHaveAttribute('aria-describedby', 'dphx-H9');
      await expect(hint(page, 'H11')).toHaveCount(0);
      await fab.click();
      // The first sticker hands the place to H10 at once.
      await expect(hint(page, 'H9')).toHaveCount(0);
      await expect(hint(page, 'H10')).toHaveText(
        'Drag it anywhere. Double-click it, or select it and press Delete, to peel it off.',
      );
      const sticker = page.locator('.dp-sbx').first();
      await sticker.focus();
      await page.keyboard.press('Delete');
      await expect.poll(async () => (await kept(page)).H10?.d).toBe(true);
      expect((await kept(page)).H9?.d).toBe(true);

      // The next visit: the sound hint, under the speaker.
      const tab = await newVisit(context);
      await tab.setViewportSize({ width: 1440, height: 900 });
      await homeReady(tab);
      const sound = tab.getByRole('button', { name: 'Sound' });
      await expect(hint(tab, 'H11')).toHaveText('Tap for sound.');
      await expect(sound).toHaveAttribute('aria-describedby', 'dphx-H11');
      await sound.click();
      await expect.poll(async () => (await kept(tab)).H11?.d).toBe(true);
      await tab.close();

      // The visit after: the heart cursor's slip (a mouse, motion on, lite off).
      const third = await newVisit(context);
      await third.setViewportSize({ width: 1440, height: 900 });
      await homeReady(third, '?lite=0');
      const h13 = third.locator('[data-hint="H13"]');
      await expect(h13).toContainText(
        'Your cursor is a heart here. You can change it in Settings.',
      );
      await h13.getByRole('link', { name: 'Open Settings' }).click();
      await expect(third).toHaveURL(/\/dashboard\/settings#this-device$/);
      expect((await kept(third)).H13?.d).toBe(true);
      await third.close();
    });

    test('@alone H3, H4 and H5: the pit nudges, the notes’ hint is hidden from screen readers, the ropes’ hint goes after a swing', async ({
      page,
      browser,
    }, testInfo) => {
      test.skip(
        !testInfo.project.name.startsWith('desktop'),
        'One browser shows it',
      );
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      // One coin is ₦5,000 (none under ₦2,500): the pit needs a coin to nudge.
      await withOneTip(page, browser, testInfo, '5,000 NGN');
      await homeReady(page, '?lite=0');
      const h4 = hint(page, 'H4');
      await expect(h4).toHaveText('Drag a note around. Click one to read it.');
      await expect(h4).toHaveAttribute('aria-hidden', 'true');
      // A visit counts, and the nudge plays, only once the pile is on screen.
      await page.locator('.dp-pile').scrollIntoViewIfNeeded();
      await expect.poll(() => nudges(page)).toMatchObject({ H4: 1 });
      // Dragging a note is the move.
      const note = page.locator('.dp-pile .dp-note').first();
      const box = await note.boundingBox();
      if (!box) throw new Error('The note has no box');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2);
      await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2);
      await page.mouse.up();
      expect((await kept(page)).H4?.d).toBe(true);
      // A drag is not a tap, with motion on too (the screen wipe leaves it).
      await page.waitForTimeout(700);
      await expect(page).toHaveURL(/\/dashboard\?lite=0$/);
      // H3: no words; the pit's nudge plays once it is in view.
      await page.locator('.dp-pit canvas').scrollIntoViewIfNeeded();
      await expect
        .poll(() => nudges(page), { timeout: 6000 })
        .toMatchObject({ H3: 1 });

      // H5 on Tips: above the ropes, hidden from screen readers.
      await page.goto('/dashboard/tips?lite=0');
      const h5 = hint(page, 'H5');
      await expect(h5).toHaveText('Grab a note and let go. It swings.');
      await expect(h5).toHaveAttribute('aria-hidden', 'true');
      await h5.scrollIntoViewIfNeeded();
      await expect
        .poll(() => nudges(page), { timeout: 8000 })
        .toMatchObject({ H5: 1 });
      // Let the nudge's swing settle before grabbing the card.
      await page.waitForTimeout(2500);
      const card = page.locator('.dpt-rcard').first();
      const c = await card.boundingBox();
      if (!c) throw new Error('The card has no box');
      await page.mouse.move(c.x + c.width / 2, c.y + 20);
      await page.mouse.down();
      await page.mouse.move(c.x + c.width / 2 + 80, c.y + 20, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => (await kept(page)).H5?.d).toBe(true);
    });
  });

  test('@alone reduced motion and lite: the words without a nudge, no hints for the still toys', async ({
    page,
    browser,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith('desktop'),
      'One browser shows it',
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await withOneTip(page, browser, testInfo);
    await homeReady(page);
    await expect(hint(page, 'H1')).toBeVisible();
    await expect(hint(page, 'H4')).toBeVisible();
    await page.waitForTimeout(2500);
    expect(await nudges(page)).toEqual({});
    await expect(page.locator('.dphx-pop')).toHaveCount(0);
    // The pit is a still pile: nothing about it is counted.
    expect((await kept(page)).H3).toBeUndefined();
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-rcard').first()).toBeVisible();
    await expect(hint(page, 'H5')).toHaveCount(0);
  });

  test('@alone phone 390: no caret jump, nothing sideways, the hints wrap', async ({
    browser,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith('desktop'),
      'One browser shows it',
    );
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await withOneTip(page, browser, testInfo);
    await homeReady(page);
    await expect(hint(page, 'H1')).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    // + Sticker sits in the page on a phone: its hint beside it.
    await expect(hint(page, 'H9')).toBeVisible();
    expect(await fitsViewport(page)).toBe(true);
    const field = await withdrawReady(page);
    await expect(hint(page, 'H6')).toBeVisible();
    // Phones wait for a tap, so no keyboard jumps up.
    await expect(field).not.toBeFocused();
    expect(await fitsViewport(page)).toBe(true);
    await context.close();
  });

  test('@alone S2: Get help lists every move, whatever the tips switch says', async ({
    page,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith('desktop'),
      'One browser shows it',
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await signUpRecipient(page, testInfo, { live: false });
    await page.evaluate(
      (key) =>
        localStorage.setItem(
          key,
          JSON.stringify(
            Object.fromEntries(
              Array.from({ length: 13 }, (_, i) => [
                `H${i + 1}`,
                { v: 3, d: true },
              ]),
            ),
          ),
        ),
      KEY,
    );
    await page.goto('/dashboard/help');
    const card = page.getByRole('region', { name: 'Hold, drag, throw.' });
    await expect(card).toContainText(
      'Every hidden move in your dashboard, in one place.',
    );
    const moves = card.getByRole('listitem');
    await expect(moves).toHaveCount(12);
    await expect(moves.first()).toContainText('Hold your balance');
    await expect(moves.last()).toContainText('Screen wipes');
    // Two columns from 900px.
    expect(
      await card
        .getByRole('list')
        .evaluate(
          (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length,
        ),
    ).toBe(2);
  });

  test('@alone admin: H14 under the Withdrawals word, H15 under the first hold pill, H16 nudges a switch', async ({
    page,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith('desktop'),
      'One browser shows it',
    );
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops?lite=0');
    const word = page.getByTestId('withdrawals-word');
    await expect(word).toHaveText('On.', { timeout: 20_000 });
    const h14 = hint(page, 'H14');
    await expect(h14).toHaveText('Hold the word to change it.');
    await expect(word).toHaveAttribute('aria-describedby', 'dphx-H14');
    // No dashboard hints in the admin.
    await expect(hint(page, 'H9')).toHaveCount(0);
    await expect(hint(page, 'H11')).toHaveCount(0);
    await word.press('Enter');
    await expect(
      page.getByRole('dialog', { name: 'Are you sure?' }),
    ).toBeVisible();
    expect((await kept(page)).H14?.d).toBe(true);
    await page.keyboard.press('Escape');

    await page.goto('/ops/plan-fees');
    const pill = page.getByRole('button', {
      name: 'Hold to ask for this change: the plan fees',
    });
    await expect(pill).toBeVisible();
    const h15 = hint(page, 'H15');
    await expect(h15).toHaveText(
      'Hold to confirm. Letting go early does nothing.',
    );
    await expect(h15).toHaveCount(1);
    await expect(pill).toHaveAttribute('aria-describedby', 'dphx-H15');

    await page.goto('/ops/switches?lite=0');
    await expect(page.getByRole('switch').first()).toBeVisible();
    await expect
      .poll(() => nudges(page), { timeout: 5000 })
      .toMatchObject({ H16: 1 });
    expect((await kept(page)).H16).toEqual({ v: 1, d: false });
  });
});
