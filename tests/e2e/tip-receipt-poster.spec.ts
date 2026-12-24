import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import {
  allowClipboard,
  readClipboard,
  signUpRecipient,
  UI_CHECKS,
  violationLines,
  withAxe,
} from './helpers';
import { tipFromProfile } from '../shared/tip-flow';
import { posterOn } from './poster-preview';

// The poster tip receipt behind the dashboard_poster switch (the public board's R1, owner 16 Dec
// 2026): the creator's Page Studio style (Classic when there is none), the TipMe logo only in the
// header and today's one-line footer as a plain line (Q1), one tick pop when the API says paid (Q7).
// The page picks it on the server while the switch is on, and today's page otherwise. Every read,
// word and action is today's (useTipReceipt and the hooks beside it). One tip goes through the
// pretend checkout; every other state answers the receipt's status read here, so no tip is made.
// Behaviour only: how it looks is checked by eye on the PR's photos (TIP_RECEIPT_SCREENS names a
// folder for them).
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.
test.describe.configure({ timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

const TOKEN = 'e2e-receipt-poster-token';
const receipt = (tipId: string) => `/tip/${tipId}#t=${TOKEN}`;

type View = Record<string, unknown> & { state: string };

/** A receipt as the API sends it: Ada's ₦5,000 tip, in a state, with extras. */
function view(state: string, extra: Record<string, unknown> = {}): View {
  const paid = state === 'paid';
  return {
    state,
    recipient: { handle: 'ada', displayName: 'Ada Okafor' },
    amountMinor: '500000',
    currency: 'NGN',
    completedAt: paid ? '2026-12-16T13:05:00.000Z' : null,
    reference: paid ? '7K2Q4P' : null,
    ...extra,
  };
}

const cors = (route: Route) => ({
  'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
});

/**
 * Answers the receipt's status read: each call takes the next answer (the last one repeats), a
 * view, a status code, or 'never' (the loading skeleton). The look of Ada's page is Classic unless
 * a test says otherwise.
 */
async function answer(page: Page, ...answers: (View | number | 'never')[]) {
  let call = 0;
  await page.route('**/v1/tips/*/status', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    const next = answers[Math.min(call, answers.length - 1)]!;
    call += 1;
    if (next === 'never') return;
    if (typeof next === 'number')
      return route.fulfill({
        status: next,
        headers: cors(route),
        json: { error: { code: next === 404 ? 'NOT_FOUND' : 'INTERNAL' } },
      });
    return route.fulfill({
      status: 200,
      headers: cors(route),
      json: { data: next },
    });
  });
}

/** The look of the creator's page (the receipt's own route): Classic, or the given look. */
async function lookOf(
  page: Page,
  look: { style: string; css: string; preload: null } | null = null,
) {
  await page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ status: 200, json: { data: look } }),
  );
}

/** A POST the receipt sends (the note, the stop), answered with a status: 204 is done. */
async function answerPost(page: Page, path: string, status: number) {
  await page.route(`**/v1/tips/*/${path}`, (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    if (status === 204) return route.fulfill({ status, headers: cors(route) });
    return route.fulfill({
      status,
      headers: cors(route),
      json: { error: { code: 'INTERNAL', message: 'x' } },
    });
  });
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** No sideways scroll. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations (UI checks only), and a photo when TIP_RECEIPT_SCREENS names a folder (never a
 * baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.TIP_RECEIPT_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme });
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      await withAxe(async () => {
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .include('.tpr')
          .analyze();
        expect(violationLines(violations)).toEqual([]);
      });
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        style: '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(PHONE);
}

/** The page is the poster receipt: the logo only, the plain footer, no site menu or glass. */
async function posterChrome(page: Page) {
  await expect(page.locator('.tpr main#main')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.locator('.site-footer')).toBeHidden();
  const footer = page.locator('.tpr-foot');
  for (const name of ['Create your page', 'Privacy', 'Terms'])
    await expect(footer.getByRole('link', { name })).toBeVisible();
}

/** The payment partner is never named. */
async function noPartnerName(page: Page) {
  const text = (await page.locator('body').innerText()).toLowerCase();
  for (const name of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(text).not.toContain(name);
}

const live = (page: Page) => page.locator('[data-status-live]');
const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });

test.describe('the poster, per browser', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  test('a real tip through the pretend checkout lands on the poster receipt, Classic', async ({
    page,
    browser,
  }, testInfo) => {
    const who = await signUpRecipient(page, testInfo);
    const supporter = await (await browser.newContext()).newPage();
    await posterOn(supporter);
    await allowClipboard(supporter);
    await supporter.goto(`/@${who.handle}`);
    await tipFromProfile(supporter);
    await posterChrome(supporter);
    // Only once the API says paid: the heading, the tick, the receipt paper.
    await expect(h1(supporter, /got your tip\.$/)).toBeVisible({
      timeout: 30_000,
    });
    const tip = supporter.locator('[data-tpr="tip"]');
    await expect(tip).toHaveAttribute('data-state', 'paid');
    // The creator has no Page Studio design: Classic, from the receipt's own look route.
    await expect(tip).toHaveAttribute('data-look', 'classic');
    await expect(supporter.locator('.tpr-av i')).toBeVisible();
    const paper = supporter.getByRole('region', { name: /^Your receipt/ });
    await expect(paper.getByText('Your tip', { exact: true })).toBeVisible();
    await expect(paper.getByText(`@${who.handle}`)).toBeVisible();
    await expect(paper.getByRole('link', { name: 'Done' })).toHaveAttribute(
      'href',
      `/@${who.handle}`,
    );
    // The token left the address bar, and the copied link carries it.
    expect(new URL(supporter.url()).hash).toBe('');
    await paper.getByRole('button', { name: 'Copy receipt link' }).click();
    await expect(
      paper.getByRole('button', { name: 'Receipt link copied' }),
    ).toBeVisible();
    expect(await readClipboard(supporter)).toMatch(/\/tip\/[^#]+#t=.+/);
    await noPartnerName(supporter);
    await supporter.context().close();
  });

  test('paid: the thank-you card in Paper, Violet and Night; the tick pops once, still with reduced motion', async ({
    page,
  }) => {
    await lookOf(page);
    for (const style of ['paper', 'violet', 'night'] as const) {
      await answer(
        page,
        view('paid', {
          thanks: {
            line: 'Thank you. You made my day.',
            style,
            ...(style === 'paper' ? {} : { signature: 'Ada' }),
          },
        }),
      );
      await page.goto(receipt(randomUUID()));
      await posterChrome(page);
      await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
      await expect(live(page)).toContainText(
        '₦5,000, confirmed by our payment partner.',
      );
      const card = page.locator(`.tpr-ty[data-style="${style}"]`);
      await expect(card).toContainText('Thank you. You made my day.');
      await expect(card.locator('figcaption')).toHaveCount(
        style === 'paper' ? 0 : 1,
      );
      const paper = page.getByRole('region', { name: /^Your receipt/ });
      await expect(paper).toContainText('16 Dec 2026');
      await expect(paper).toContainText('7K2Q4P');
      // Q7: one pop, no repeat.
      expect(
        await page
          .locator('.tpr-av i')
          .evaluate((el) => getComputedStyle(el).animationIterationCount),
      ).toBe('1');
      await atBothWidths(page, `paid-${style}`);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await lookOf(page);
    }
    // Reduced motion: no pop.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await answer(page, view('paid'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    expect(
      await page
        .locator('.tpr-av i')
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  });

  test('paid at a business: the note sends, says nothing was chosen, fails safely, and skips', async ({
    page,
  }) => {
    await lookOf(page);
    const atBusiness = view('paid', {
      businessNote: {
        open: true,
        written: false,
        person: 'Ada',
        business: 'Example Café',
      },
    });
    await answer(page, atBusiness);
    await answerPost(page, 'business-note', 500);
    await page.goto(receipt(randomUUID()));
    const note = page.getByRole('region', { name: 'Thanks for tipping Ada' });
    await expect(note).toBeVisible();
    await atBothWidths(page, 'biz-open');
    // Nothing chosen.
    await note.getByRole('button', { name: 'Send note' }).click();
    await expect(note.getByRole('alert').first()).toHaveText(
      'Choose what stood out, or write a few words.',
    );
    await atBothWidths(page, 'biz-empty');
    // A tag and a few words, and the send fails: the tip is unchanged.
    await note.getByRole('button', { name: 'Friendly' }).click();
    await expect(
      note.getByRole('button', { name: 'Friendly' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await note
      .getByLabel('A few words (optional)')
      .fill('Remembered my order from last week.');
    await expect(note).toContainText('35 of 280');
    await note.getByRole('button', { name: 'Send note' }).click();
    await expect(note).toContainText(
      'Your note wasn’t sent. Check your connection and try again. Your tip is unchanged.',
    );
    await atBothWidths(page, 'biz-failed');
    // Sent.
    await page.unroute('**/v1/tips/*/business-note');
    await answerPost(page, 'business-note', 204);
    await note.getByRole('button', { name: 'Send note' }).click();
    const sent = page.getByRole('region', { name: 'Your note' });
    await expect(sent.getByRole('status')).toHaveText('Sent. Thank you.');
    await atBothWidths(page, 'biz-sent');
    // Skip hides the note for this receipt in this tab.
    await page.goto(receipt(randomUUID()));
    await page
      .getByRole('region', { name: 'Thanks for tipping Ada' })
      .getByRole('button', { name: 'Skip' })
      .click();
    await expect(
      page.getByRole('region', { name: 'Thanks for tipping Ada' }),
    ).toHaveCount(0);
  });

  test('paid: "we see you", the choices, stopping recognition; paid to TipMe, refunded, pilot', async ({
    page,
  }) => {
    await lookOf(page);
    const tipId = randomUUID();
    // The supporter opted in on this device (the tip form's session note).
    await page.addInitScript((id) => {
      sessionStorage.setItem(
        `tipme.pending.${id}`,
        JSON.stringify({ optIn: true, handle: 'ada' }),
      );
    }, tipId);
    await answer(page, view('paid', { recognised: true }));
    await answerPost(page, 'recognition/stop', 500);
    await page.goto(receipt(tipId));
    const choices = page.getByRole('region', { name: /^Your receipt/ });
    await expect(
      page.getByRole('complementary', { name: 'Your tips' }),
    ).toBeVisible();
    const group = page.getByRole('region', { name: 'Your choices' });
    await expect(group).toContainText('Ada can recognise you next time.');
    await expect(
      group.getByRole('button', {
        name: 'Forget my tips and keys on this phone',
      }),
    ).toBeVisible();
    await atBothWidths(page, 'recog');
    await group
      .getByRole('button', { name: 'Stop Ada recognising me' })
      .click();
    await expect(group.getByRole('alert')).toHaveText(
      'We couldn’t stop it just now. Nothing changed. Please try again.',
    );
    await page.unroute('**/v1/tips/*/recognition/stop');
    await answerPost(page, 'recognition/stop', 204);
    await group
      .getByRole('button', { name: 'Stop Ada recognising me' })
      .click();
    const done = page.getByTestId('recognition-stopped');
    await expect(done).toHaveText(
      'Done. Ada won’t see your tips grouped any more.',
    );
    await expect(done).toBeFocused();
    await atBothWidths(page, 'recog-done');
    await expect(choices).toBeVisible();

    // You collect, a part refunded.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await lookOf(page);
    await answer(
      page,
      view('paid', {
        collectedByTipMe: true,
        refund: { refundedMinor: '200000' },
        thanks: { line: 'Thank you.', style: 'night', signature: 'Ada' },
      }),
    );
    await page.goto(receipt(randomUUID()));
    await expect(page.getByTestId('receipt-refund')).toHaveText(
      'Refunded ₦2,000 (TipMe’s fee is kept)',
    );
    await expect(
      page.getByRole('region', { name: /^Your receipt/ }),
    ).toContainText('TipMe');
    await atBothWidths(page, 'collect');
    await noPartnerName(page);
  });

  test('not yet paid: checking, still checking, went through, didn’t go through, expired; one live region', async ({
    page,
  }) => {
    await lookOf(page);
    const tipId = randomUUID();
    await answer(page, view('waiting'));
    await page.goto(receipt(tipId));
    await posterChrome(page);
    await expect(h1(page, 'Checking your payment')).toBeVisible();
    await expect(page.locator('[data-pulse]')).toBeVisible();
    // Waiting never looks like success: no tick, no receipt paper.
    await expect(page.locator('.tpr-av')).toHaveCount(0);
    await expect(
      page.getByRole('region', { name: /^Your receipt/ }),
    ).toHaveCount(0);
    await expect(page.locator('.tpr-big')).toHaveText('₦5,000');
    await atBothWidths(page, 'waiting');
    const region = await live(page).elementHandle();
    for (const [state, title] of [
      ['checking', 'Still checking'],
      ['collected', 'Your payment went through'],
      ['declined', 'This payment didn’t go through'],
    ] as const) {
      await page.unroute('**/v1/tips/*/status');
      await answer(page, view(state));
      // Back online: the receipt checks at once.
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(h1(page, title)).toBeVisible({ timeout: 15_000 });
      // The same live region carried every change.
      expect(await live(page).evaluate((el, old) => el === old, region)).toBe(
        true,
      );
      await expect(page.locator('.tpr-av')).toHaveCount(0);
      // Only a declined tip is stamped "Not sent", and offers to try again.
      await expect(page.locator('.tpr-not')).toHaveCount(
        state === 'declined' ? 1 : 0,
      );
      await expect(page.getByRole('link', { name: 'Try again' })).toHaveCount(
        state === 'declined' ? 1 : 0,
      );
      await atBothWidths(page, state);
    }
    await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/@ada',
    );
    // Expired: a final state of its own.
    await page.unroute('**/v1/tips/*/status');
    await answer(page, view('cancelled'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'This tip expired')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
    await expect(page.locator('.tpr-not')).toHaveCount(0);
    await atBothWidths(page, 'cancelled');
  });

  test('connection lost, offline, taking longer than usual', async ({
    page,
    context,
  }) => {
    await lookOf(page);
    // The API stops answering after the first read.
    await answer(page, view('waiting'), 503);
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Checking your payment')).toBeVisible();
    const slip = page.locator('.tpr-slip');
    await expect(slip).toContainText('Connection lost', { timeout: 15_000 });
    await expect(slip).toHaveAttribute('role', 'alert');
    await atBothWidths(page, 'conn');
    // Offline.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await lookOf(page);
    await answer(page, view('checking'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Still checking')).toBeVisible();
    await context.setOffline(true);
    await expect(slip).toContainText('Connection lost');
    await atBothWidths(page, 'offline');
    await context.setOffline(false);
    // Taking longer than usual: the checks give up after their time, then "Check again".
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await lookOf(page);
    await answer(page, view('checking'));
    await page.clock.install();
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Still checking')).toBeVisible();
    await page.clock.runFor(30 * 60_000);
    await expect(page.locator('.tpr-more')).toHaveText(
      'This is taking longer than usual. Keep your receipt link and check back later.',
    );
    await atBothWidths(page, 'slow');
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.locator('.tpr-more')).toHaveCount(0);
  });

  test('loading, can’t reach TipMe, link incomplete, tip not found', async ({
    page,
  }) => {
    await lookOf(page);
    await answer(page, 'never');
    await page.goto(receipt(randomUUID()));
    await expect(
      page.locator('[data-tpr="loading"]').getByRole('status'),
    ).toHaveText('Loading your tip');
    await atBothWidths(page, 'loading');

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await lookOf(page);
    await answer(page, 503);
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'We can’t reach TipMe right now')).toBeVisible({
      timeout: 15_000,
    });
    await atBothWidths(page, 'unreachable');
    await page.unroute('**/v1/tips/*/status');
    await answer(page, view('waiting'));
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(h1(page, 'Checking your payment')).toBeVisible();

    // A fresh tab without the token.
    await page.goto(`/tip/${randomUUID()}`);
    await expect(h1(page, 'This receipt link is incomplete')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Go to TipMe' }),
    ).toHaveAttribute('href', '/');
    await atBothWidths(page, 'incomplete');

    await page.unroute('**/v1/tips/*/status');
    await answer(page, 404);
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'We couldn’t find this tip')).toBeVisible();
    await atBothWidths(page, 'not-found');
  });

  test('a tip made at a business wears the business look (ink); a personal tip keeps the creator’s style', async ({
    page,
  }) => {
    let asked = 0;
    await page.route('**/api/receipt-look/**', (route) => {
      asked += 1;
      return route.fulfill({
        status: 200,
        json: {
          data: {
            style: 'clear',
            css: '.tpr.tpr{--bg:#ffffff;--fg:#1d1d1f;color-scheme:light;}',
            preload: null,
          },
        },
      });
    });
    // At a business: ink, the same in light and dark; the staff member's own style is not asked for.
    await answer(
      page,
      view('paid', {
        businessNote: {
          open: true,
          written: false,
          person: 'Ada',
          business: 'Example Café',
        },
      }),
    );
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    const tip = page.locator('[data-tpr="tip"]');
    await expect(tip).toHaveAttribute('data-scene', 'ink');
    await expect(page.locator('.tpr')).toHaveCSS(
      'background-color',
      'rgb(11, 11, 11)',
    );
    // The paper stays paper.
    await expect(page.locator('.tpr-rc')).toHaveCSS(
      'background-color',
      'rgb(251, 250, 246)',
    );
    expect(asked).toBe(0);
    await atBothWidths(page, 'biz-ink');
    // A personal tip: the creator's style.
    await page.unroute('**/v1/tips/*/status');
    await answer(page, view('paid'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    await expect(tip).toHaveAttribute('data-scene', 'studio');
    await expect(tip).toHaveAttribute('data-look', 'clear');
    await expect(page.locator('.tpr')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
  });

  test('a creator’s Page Studio style swaps the receipt’s tokens; a light-only one keeps cream paper', async ({
    page,
  }) => {
    await lookOf(page, {
      style: 'clear',
      css:
        // As lib/receipt-look.ts writes a light-only style: every token, so the device's dark
        // setting changes nothing.
        '.tpr.tpr{--bg:#ffffff;--card:#f5f5f7;--card2:#ececf0;--fg:#1d1d1f;--sub:#4b4b52;--mute:#5c5c63;--line:#d2d2d7;--acc:#0a5bd3;--accfg:#ffffff;--hl:#0a5bd3;--av:#1d1d1f;--avfg:#ffffff;--fld:#8a857d;--chip:#e6e4de;--pl:#efe6ff;--bad:#b3261e;--badbg:#fbe3e4;--warn:#9a4405;--warnbg:#fdf0dc;--ok:#137a3f;--rc:#fbfaf6;--rcfg:#0b0b0b;--rcsub:#45423d;--rcdash:#b9b4ab;--rcline:#e4e0d8;--rcring:rgba(0, 0, 0, 0);--rcshade:rgba(0, 0, 0, 0.45);--rcacc:#7a32f9;--rcaccfg:#ffffff;--rclink:#5a22cc;--rcwarn:#9a4405;--rcbad:#b3261e;--rcnote:#f1eee7;--rcedge:#8a857d;color-scheme:light;}',
      preload: null,
    });
    await answer(page, view('paid'));
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    await expect(page.locator('[data-tpr="tip"]')).toHaveAttribute(
      'data-look',
      'clear',
    );
    await expect(page.locator('.tpr')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(page.locator('.tpr-av i')).toHaveCSS(
      'background-color',
      'rgb(10, 91, 211)',
    );
    // The receipt is cream paper in light, whatever the style, and stays so on a light-only page
    // when the device is dark.
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('.tpr-rc')).toHaveCSS(
      'background-color',
      'rgb(251, 250, 246)',
    );
    await atBothWidths(page, 'style-clear');
  });

  // Owner, 24 Dec 2026: "Dark receipts approved".
  test('in dark mode the receipt is on dark paper; in light it is cream; a business receipt stays cream', async ({
    page,
  }) => {
    await lookOf(page);
    await answer(page, view('paid', { collectedByTipMe: true }));
    await page.goto(receipt(randomUUID()));
    const paper = page.locator('.tpr-rc');
    const cream = 'rgb(251, 250, 246)';
    await expect(paper).toHaveCSS('background-color', cream);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(paper).toHaveCSS('background-color', 'rgb(42, 38, 34)');
    await expect(paper).toHaveCSS('color', 'rgb(243, 242, 238)');
    await expect(
      paper.getByRole('button', { name: 'Copy receipt link' }),
    ).toHaveCSS('color', 'rgb(243, 242, 238)');
    await atBothWidths(page, 'paper');
    // A business receipt, on a dark device.
    await page.unroute('**/v1/tips/*/status');
    await answer(
      page,
      view('paid', {
        businessNote: {
          open: true,
          written: false,
          person: 'Ada',
          business: 'Example Café',
        },
      }),
    );
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(receipt(randomUUID()));
    await expect(page.locator('[data-tpr="tip"]')).toHaveAttribute(
      'data-scene',
      'ink',
    );
    await expect(paper).toHaveCSS('background-color', cream);
  });

  test('F7 (round 5): a tip with an app’s fee names the fee and what was paid; a tip without one doesn’t', async ({
    page,
  }) => {
    await lookOf(page);
    await answer(
      page,
      view('paid', {
        appFee: {
          appName: 'Example Books',
          feeMinor: '25000',
          paidMinor: '525000',
        },
      }),
    );
    await page.goto(receipt(randomUUID()));
    await expect(h1(page, 'Ada Okafor got your tip.')).toBeVisible();
    await expect(live(page)).toContainText(
      '₦5,250 (your ₦5,000 tip and Example Books’s ₦250 fee), confirmed by our payment partner.',
    );
    const paper = page.getByRole('region', { name: /^Your receipt/ });
    await expect(paper.getByText('Example Books’s fee')).toBeVisible();
    await expect(paper.getByText('You paid')).toBeVisible();
    await expect(paper).toContainText('₦250');
    await expect(paper).toContainText('₦5,250');
    await noPartnerName(page);
    await atBothWidths(page, 'f7-app-fee');
    // Without an app's fee: the one-line amount, no fee rows.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await lookOf(page);
    await answer(page, view('paid'));
    await page.goto(receipt(randomUUID()));
    await expect(live(page)).toContainText(
      '₦5,000, confirmed by our payment partner.',
    );
    await expect(page.getByText('You paid')).toHaveCount(0);
    await expect(page.getByText(/’s fee/)).toHaveCount(0);
  });
});
