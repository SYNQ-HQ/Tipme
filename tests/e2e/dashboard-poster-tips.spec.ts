import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type Browser,
  type Page,
  type Route,
} from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { startTip } from '../shared/tip-flow';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN } from './stack';

// The poster Tips behind the dashboard_poster switch (plan 2026-12-13-dashboard-tips-fidelity):
// /dashboard/tips and /dashboard/tips/<id> pick it on the server while the switch is on, and
// today's pages otherwise. Behaviour only: how it looks is checked by eye on the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests (today's tips specs expect today's Tips). The file runs in order in one worker: the
// switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial' });

/**
 * A recipient with four tips: one with a note, one anonymous, one named and one still being
 * checked (set by SQL: a real one settles within seconds). Opens the poster Tips.
 */
async function withMixedTips(
  page: Page,
  browser: Browser,
  testInfo: Parameters<typeof signUpRecipient>[1],
  { more = false }: { more?: boolean } = {},
) {
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, {
    name: 'Ada M.',
    message: 'Thanks for the patience.',
  });
  await tipAsVisitor(browser, handle, {});
  await tipAsVisitor(browser, handle, { name: 'Bayo' });
  // Counts that differ per chip: 2 with a note, 3 anonymous, 1 being checked, 7 in all.
  if (more) {
    await tipAsVisitor(browser, handle, {
      name: 'Dayo',
      message: 'Lovely work.',
    });
    await tipAsVisitor(browser, handle, {});
    await tipAsVisitor(browser, handle, {});
  }
  // The last is left at the checkout (awaiting payment), then moved to being checked.
  const supporter = await browser.newContext();
  const visit = await supporter.newPage();
  await visit.goto(`/@${handle}`);
  await startTip(visit, { name: 'Chidi' });
  await visit.waitForURL(/\/mock-checkout\//);
  await supporter.close();
  await sql(
    `UPDATE tips SET status = 'PENDING_VERIFICATION'
      WHERE id = (SELECT t.id FROM tips t JOIN profiles p ON p.id = t.profile_id
                  WHERE p.handle = $1 AND t.status = 'AWAITING_PAYMENT'
                  ORDER BY t.created_at DESC LIMIT 1)`,
    [handle],
  );
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
  await page.goto('/dashboard/tips');
  await expect(page.locator('.dpt-card').first()).toBeVisible();
}

test("@alone with the switch off, Tips is today's page", async ({
  page,
  browser,
}, testInfo) => {
  await setPosterSwitch(false);
  const { handle } = await signUpRecipient(page, testInfo);
  await tipAsVisitor(browser, handle, { name: 'Ada M.' });
  await page.goto('/dashboard/tips');
  await expect(
    page.locator('main').getByRole('heading', { level: 1, name: 'Your tips' }),
  ).toBeVisible();
  await expect(page.locator('.dpt')).toHaveCount(0);
  await page.locator('a.tip-row').first().click();
  await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
  await expect(page.getByRole('link', { name: 'Back to tips' })).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Tips again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone frame: the switch on gives the lilac Tips', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    await expect(page.locator('main.dps[data-scene="lilac"]')).toBeVisible();
    await expect(page.locator('.dpt')).toBeVisible();
    // Lilac with black text, not the purple scene's tokens on the page root.
    await expect(page.locator('.dpt')).toHaveCSS(
      'background-color',
      'rgb(233, 221, 255)',
    );
    await expect(page.locator('.dpt')).toHaveCSS('color', 'rgb(11, 11, 11)');
    const chipText = await page
      .locator('.dpt .dpt-chipbtn')
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(chipText).not.toBe('rgb(255, 255, 255)');
    const nav = page.getByRole('navigation', { name: 'Dashboard' });
    await expect(nav.getByRole('link', { name: 'Tips' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('@alone frame: loading shows the frame, never a skeleton', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    // The list is held until the test has seen the loading frame.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/tips?*', async (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
    // The frame is there and says it is still reading.
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(page.locator('.dpt .dpt-feed')).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await expect(page.getByLabel('Loading your tips')).toHaveCount(0);
  });

  test('@alone head: count, sentence and stamps from real tips', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, {
      name: 'Ada M.',
      message: 'Thanks for the patience.',
    });
    await tipAsVisitor(browser, handle, { name: 'Bayo' });
    await tipAsVisitor(browser, handle, {});
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(
      poster.getByRole('heading', { level: 1, name: 'Every tip. Every note.' }),
    ).toBeVisible();
    await expect(poster.getByTestId('tips-count')).toHaveText('3tips');
    await expect(poster.getByTestId('tips-sentence')).toContainText(
      '1 came with a note.',
    );
    const stamps = poster.getByTestId('tips-stamps');
    await expect(stamps.locator('.dp-stamp').first()).toContainText('Today');
    await expect(stamps.locator('.dp-stamp').first()).toContainText('3 tips');
    await expect(poster.locator('.dp-tape').first()).toContainText(
      '“Thanks for the patience.”',
    );
  });

  test('@alone head: a new account reads Share your link', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(poster.getByTestId('tips-sentence')).toContainText(
      'Share your link. Your first tip lands right here.',
    );
    await expect(poster.getByTestId('tips-count')).toHaveText('0tips');
    await expect(poster.getByTestId('tips-stamps')).toHaveCount(0);
    await expect(poster.locator('.dp-tape')).toHaveCount(0);
  });

  test('@alone bar: each chip lists what its count says', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo, { more: true });
    const chips = page.getByRole('group', { name: 'Filter tips' });
    const cards = page.locator('.dpt-card');
    const feed = page.locator('.dpt-feed');
    const chip = (name: string) =>
      chips.getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
    const count = async (name: string) =>
      Number(await chip(name).locator('.n').textContent());
    expect({
      All: await count('All'),
      'With a note': await count('With a note'),
      Anonymous: await count('Anonymous'),
      'Being checked': await count('Being checked'),
    }).toEqual({ All: 7, 'With a note': 2, Anonymous: 3, 'Being checked': 1 });
    await expect(cards).toHaveCount(7);
    const barTop = () =>
      chip('All').evaluate(
        (el) => el.getBoundingClientRect().top + window.scrollY,
      );
    const barBefore = await barTop();
    // After each tap wait for that filter's own answer, then count and read the cards.
    const show = async (name: string, query: RegExp) => {
      const answered = page.waitForResponse(
        (r) => r.url().includes('/v1/me/tips?') && query.test(r.url()),
      );
      await chip(name).click();
      await answered;
      await expect(chip(name)).toHaveAttribute('aria-pressed', 'true');
      await expect(feed).toHaveAttribute('aria-busy', 'false');
    };
    await show('With a note', /note=with/);
    await expect(cards).toHaveCount(2);
    await expect(page.locator('.dpt-card.dpt-note')).toHaveCount(2);
    // The tape keeps All's notes under a filter, so the bar does not move.
    await expect(page.locator('.dp-tape').first()).toContainText(
      '“Thanks for the patience.”',
    );
    expect(Math.abs((await barTop()) - barBefore)).toBeLessThan(1);
    await show('Anonymous', /who=anonymous/);
    expect(Math.abs((await barTop()) - barBefore)).toBeLessThan(1);
    await expect(cards).toHaveCount(3);
    for (const label of await cards.evaluateAll((els) =>
      els.map((el) => el.getAttribute('aria-label') ?? ''),
    ))
      expect(label).toContain('Anonymous');
    await show('Being checked', /status=confirming/);
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('Chidi');
    await expect(page.locator('.dpt-tag-warn')).toHaveText('Checking');
    await chip('All').click();
    await expect(cards).toHaveCount(7);
  });

  test('@alone bar: search finds a note’s words', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const search = page.getByLabel('Search tips');
    await search.fill('patience');
    await expect(page.locator('.dpt-card')).toHaveCount(1);
    await search.fill('zzz');
    await expect(page.getByText('Nothing matches')).toBeVisible();
    await expect(page.locator('.dpt-card')).toHaveCount(0);
  });

  test('@alone bar: CSV downloads', async ({ page, browser }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(/^tipme-tips-/);
    await expect(page.locator('.dpt').getByRole('status')).toContainText(
      'Downloaded.',
    );
  });

  test('@alone bar: the layout choice is remembered', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    await expect(page.locator('.dpt-wall')).toHaveCount(0);
    await page.getByRole('button', { name: 'No ropes' }).click();
    await expect(page.locator('.dpt-wall')).toBeVisible();
    await page.reload();
    await expect(page.locator('.dpt-wall')).toBeVisible();
    await page.getByRole('button', { name: 'On ropes' }).click();
    await expect(page.locator('.dpt-wall')).toHaveCount(0);
  });

  test('@alone feed: notes hang as paper, the rest as black pills', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    // One note among four tips: a paper, three pills; each hangs on a drawn rope.
    await expect(page.locator('.dpt-card.dpt-note')).toHaveCount(1);
    await expect(page.locator('.dpt-card.dpt-pill')).toHaveCount(3);
    await expect(page.locator('.dpt-ropesvg path').first()).toBeAttached();
    expect(await page.locator('.dpt-ropesvg path').count()).toBeGreaterThan(0);
    await expect(
      page.getByRole('button', { name: /₦2,000 tip from Ada M\./ }),
    ).toBeVisible();
    // The one still being checked says so in words.
    await expect(page.locator('.dpt-tag-warn')).toHaveText('Checking');
    // A screen reader hears the state too, not only the tag.
    await expect(
      page.getByRole('button', { name: /from Chidi, .*being checked$/ }),
    ).toBeVisible();
  });

  test('@alone feed: a hidden note becomes a pill', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    const note = page.locator('.dpt-card.dpt-note');
    await expect(note).toHaveCount(1);
    const described = await note.getAttribute('aria-describedby');
    const tipId = described?.replace('dpt-note-', '');
    expect(tipId).toBeTruthy();
    await sql(
      `INSERT INTO message_flags (tip_id, hidden_at) VALUES ($1, now())`,
      [tipId],
    );
    await page.reload();
    await expect(page.locator('.dpt-card.dpt-pill')).toHaveCount(4);
    await expect(page.locator('.dpt-card.dpt-note')).toHaveCount(0);
    await expect(page.locator('.dpt')).not.toContainText(
      'Thanks for the patience.',
    );
    await expect(page.locator('.dp-tape')).toHaveCount(0);
  });

  test('@alone feed: Load more brings the next 33', async ({
    page,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    const [profile] = await sql<{ id: string }>(
      `SELECT id FROM profiles WHERE handle = $1`,
      [handle],
    );
    if (!profile) throw new Error('no profile for the handle');
    const profileId = profile.id;
    for (let n = 0; n < 35; n += 1) {
      const quoteId = randomUUID();
      const intentId = randomUUID();
      await sql(
        `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor, provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
         VALUES ($1, $2, 'NGN', 200000, 0, 0, 200000, 200000, 'test', now())`,
        [quoteId, profileId],
      );
      await sql(
        `INSERT INTO payment_intents (id, quote_id, profile_id, idempotency_key, request_fingerprint, status, expires_at)
         VALUES ($1, $2, $3, $4, 'test', 'SUCCEEDED', now())`,
        [intentId, quoteId, profileId, randomUUID()],
      );
      await sql(
        `INSERT INTO tips (id, intent_id, profile_id, currency, gross_minor, status, completed_at)
         VALUES (gen_random_uuid(), $1, $2, 'NGN', 200000, 'SUCCEEDED', now() - ($3 || ' minutes')::interval)`,
        [intentId, profileId, String(n)],
      );
    }
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-card')).toHaveCount(33);
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.locator('.dpt-card')).toHaveCount(35);
    await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(
      0,
    );
  });

  test('@alone feed: a new tip appears live on the first page', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-card')).toHaveCount(1);
    await tipAsVisitor(browser, handle, { name: 'Bayo' });
    await expect(page.locator('.dpt-card')).toHaveCount(2, { timeout: 20_000 });
  });

  test('@alone feed: a new account shows No tips yet and Share my link', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(poster.getByText('No tips yet')).toBeVisible();
    await expect(
      poster.getByText(
        'Share your link or put your QR where people can see it.',
      ),
    ).toBeVisible();
    await expect(
      poster.getByRole('button', { name: 'Share my link' }),
    ).toBeVisible();
    // The bar shows even with no tips.
    await expect(poster.getByRole('button', { name: 'CSV' })).toBeVisible();
  });

  test('@alone head: a failed count read shows no made-up 0', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/tip-totals', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'No' } },
      }),
    );
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(
      poster.getByRole('button', { name: /Couldn’t load your tip count/ }),
    ).toBeVisible();
    await expect(poster.getByTestId('tips-count')).toHaveCount(0);
  });

  test('@alone frame: a failed read says That didn’t load.', async ({
    page,
  }, testInfo) => {
    await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route('**/v1/me/tips?*', (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'No' } },
      }),
    );
    await page.goto('/dashboard/tips');
    const poster = page.locator('.dpt');
    await expect(
      poster.getByRole('heading', { name: 'That didn’t load.' }),
    ).toBeVisible();
    await expect(
      poster.getByRole('button', { name: 'Try again' }),
    ).toBeVisible();
    await expect(poster.getByRole('link', { name: 'Tell us' })).toHaveAttribute(
      'href',
      '/dashboard/help',
    );
  });
});

// Offline, motion, lite, keyboard and targets (plan 2026-12-13-dashboard-tips-fidelity, Task 6).
// `window.__tmRopeFrames` counts the swing loop's steps in an automated browser. That browser is
// lite (so no loop) unless `?lite=0` turns lite off, which the loop tests do.
test.describe('offline, motion and keyboard', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  const frames = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { __tmRopeFrames?: number }).__tmRopeFrames ?? 0,
    );

  /** `count` more completed tips for the signed-in handle, older than the ones already there. */
  async function addTips(handle: string, count: number) {
    const [profile] = await sql<{ id: string }>(
      `SELECT id FROM profiles WHERE handle = $1`,
      [handle],
    );
    if (!profile) throw new Error('no profile for the handle');
    const profileId = profile.id;
    for (let n = 0; n < count; n += 1) {
      const quoteId = randomUUID();
      const intentId = randomUUID();
      await sql(
        `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor, provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
         VALUES ($1, $2, 'NGN', 200000, 0, 0, 200000, 200000, 'test', now())`,
        [quoteId, profileId],
      );
      await sql(
        `INSERT INTO payment_intents (id, quote_id, profile_id, idempotency_key, request_fingerprint, status, expires_at)
         VALUES ($1, $2, $3, $4, 'test', 'SUCCEEDED', now())`,
        [intentId, quoteId, profileId, randomUUID()],
      );
      await sql(
        `INSERT INTO tips (id, intent_id, profile_id, currency, gross_minor, status, completed_at, created_at)
         VALUES (gen_random_uuid(), $1, $2, 'NGN', 200000, 'SUCCEEDED', now() - ($3 || ' hours')::interval, now() - ($3 || ' hours')::interval)`,
        [intentId, profileId, String(n + 2)],
      );
    }
  }

  test('@alone offline: CSV and Load more say why', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, { name: 'Ada M.' });
    await addTips(handle, 34);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-card')).toHaveCount(33);
    await expect(page.getByTestId('offline')).toHaveCount(0);
    await page.context().setOffline(true);
    await expect(page.getByTestId('offline')).toHaveText(
      'You’re offline. Showing what we last had.',
    );
    const csv = page.locator('.dpt-csv');
    const more = page.getByRole('button', { name: /Load more/ });
    await expect(csv).toBeDisabled();
    await expect(more).toBeDisabled();
    await expect(csv).toContainText('Try again when you’re back online');
    await expect(more).toContainText('Try again when you’re back online');
    // What we last had stays.
    await expect(page.locator('.dpt-card')).toHaveCount(33);
    await page.context().setOffline(false);
    await expect(page.getByTestId('offline')).toHaveCount(0);
    await expect(csv).toBeEnabled();
    await expect(more).toBeEnabled();
  });

  test('@alone motion: reduced motion hangs the cards still', async ({
    page,
    browser,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await withMixedTips(page, browser, testInfo);
    await page.goto('/dashboard/tips?lite=0');
    await expect(page.locator('.dpt-card').first()).toBeVisible();
    await page.waitForTimeout(1000);
    expect(await frames(page)).toBe(0);
  });

  test('@alone lite: no swing', async ({ page, browser }, testInfo) => {
    // The suite runs with reduced motion on (playwright.config.ts); the loop needs it off.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await withMixedTips(page, browser, testInfo);
    await page.goto('/dashboard/tips?lite=1');
    await expect(page.locator('.dpt-card').first()).toBeVisible();
    await page.waitForTimeout(1000);
    expect(await frames(page)).toBe(0);
  });

  test('@alone motion: the loop stops off the page', async ({
    page,
    browser,
  }, testInfo) => {
    // The suite runs with reduced motion on (playwright.config.ts); the loop needs it off.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await withMixedTips(page, browser, testInfo);
    await page.goto('/dashboard/tips?lite=0');
    await expect(page.locator('.dpt-card').first()).toBeVisible();
    await expect.poll(() => frames(page), { timeout: 5000 }).toBeGreaterThan(0);
    // Away to Home inside the app: the ropes unmount and the loop ends with them.
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .first()
      .getByRole('link', { name: 'Home' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/?(\?.*)?$/);
    const before = await frames(page);
    await page.waitForTimeout(1000);
    expect(await frames(page)).toBe(before);
  });

  test('@alone keyboard: Tab reaches the controls, Enter opens a tip, Escape comes back', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    await page.locator('#dpt-hi').focus();
    const seen: string[] = [];
    let cardId: string | null = null;
    for (let i = 0; i < 40 && !cardId; i += 1) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const css = getComputedStyle(el);
        return {
          kind: el.closest('.dpt-chips')
            ? 'chip'
            : el.closest('.dpt-seg')
              ? 'seg'
              : el.matches('input[type=search]')
                ? 'search'
                : el.matches('.dpt-csv')
                  ? 'csv'
                  : el.matches('.dpt-card')
                    ? 'card'
                    : 'other',
          tip: el.getAttribute('data-tip'),
          width: css.outlineWidth,
          style: css.outlineStyle,
          color: css.outlineColor,
          offset: css.outlineOffset,
        };
      });
      if (at.kind === 'other') continue;
      if (at.kind !== 'search') {
        // A visible ring: 3px solid brand purple, 4px away.
        expect(at, `${at.kind} has the focus ring`).toMatchObject({
          width: '3px',
          style: 'solid',
          color: 'rgb(122, 50, 249)',
          offset: '4px',
        });
      }
      seen.push(at.kind);
      if (at.kind === 'card') cardId = at.tip;
    }
    expect(cardId).not.toBeNull();
    expect(seen).toContain('chip');
    expect(seen).toContain('seg');
    expect(seen).toContain('search');
    expect(seen).toContain('csv');
    expect(seen.indexOf('csv')).toBeLessThan(seen.indexOf('card'));
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator(`.dpt-card[data-tip="${cardId}"]`)).toBeFocused();
  });

  test('@alone targets: every control is 44px or more, nothing scrolls sideways, the last card clears the tab bar', async ({
    page,
    browser,
  }, testInfo) => {
    await withMixedTips(page, browser, testInfo);
    for (const [width, height] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/dashboard/tips');
      await expect(page.locator('.dpt-card').first()).toBeVisible();
      const small = await page.evaluate(() => {
        const out: string[] = [];
        const controls = document.querySelectorAll<HTMLElement>(
          '.dpt button, .dpt a[href], .dpt input, .dpt [role="button"]',
        );
        for (const el of controls) {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          if (
            box.width === 0 ||
            box.height === 0 ||
            style.visibility === 'hidden' ||
            style.display === 'none' ||
            el.closest('[aria-hidden="true"]')
          )
            continue;
          if (box.width < 44 || box.height < 44)
            out.push(
              `${el.tagName}.${el.className} ${Math.round(box.width)}x${Math.round(box.height)}`,
            );
        }
        return out;
      });
      expect(small, `controls under 44px at ${width}`).toEqual([]);
      const sideways = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      if (width === 390) expect(sideways).toBeLessThanOrEqual(0);
      // The last card is not under the phone tab bar.
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const clear = await page.evaluate(() => {
        const cards = document.querySelectorAll('.dpt-card');
        const last = cards[cards.length - 1]!.getBoundingClientRect();
        const bar = document.querySelector('.dps-tabbar');
        const barBox = bar?.getBoundingClientRect();
        const shown =
          bar && getComputedStyle(bar).display !== 'none' && barBox!.height > 0;
        return shown ? last.bottom <= barBox!.top : true;
      });
      expect(clear, `the last card clears the tab bar at ${width}`).toBe(true);
    }
    // The open sheet's controls too.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard/tips');
    await page.locator('.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    const sheetSmall = await dialog.evaluate((root) =>
      [...root.querySelectorAll<HTMLElement>('button, a[href], input')]
        // Layout size, not the drawn box: the sheet is still sliding in (a transform) when it shows.
        .filter((el) => el.offsetWidth > 0 && el.offsetHeight > 0)
        .filter((el) => el.offsetWidth < 44 || el.offsetHeight < 44)
        .map(
          (el) =>
            `${el.tagName}.${el.className} ${el.offsetWidth}x${el.offsetHeight}`,
        ),
    );
    expect(sheetSmall).toEqual([]);
  });
});

// The tip sheet and the tip link (plan 2026-12-13-dashboard-tips-fidelity, Task 7). Its own block,
// run in order after the one above, with the switch on and put back after.
test.describe('the tip sheet', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  /** The ids of the signed-in account's tips, newest first, and the first one's detail. */
  const tipIds = (page: Page) =>
    page.evaluate(async (api) => {
      const read = await fetch(`${api}/v1/me/tips?status=all&limit=20`, {
        credentials: 'include',
      });
      const body = (await read.json()) as {
        data: { items: { tipId: string; state: string }[] };
      };
      return body.data.items.map((item) => ({
        tipId: item.tipId,
        state: item.state,
      }));
    }, API_ORIGIN);

  /** A recipient with tips from the named supporters; the first named tip carries a note. */
  async function withTips(
    page: Page,
    browser: Browser,
    testInfo: Parameters<typeof signUpRecipient>[1],
    supporters: { name: string; message?: string }[],
  ) {
    const { handle } = await signUpRecipient(page, testInfo);
    for (const supporter of supporters)
      await tipAsVisitor(browser, handle, supporter);
    // The note and its controls belong to a paid tip: wait until every tip is paid, then read.
    await expect
      .poll(
        async () =>
          (await tipIds(page)).filter((tip) => tip.state === 'paid').length,
      )
      .toBe(supporters.length);
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt')).toBeVisible();
    return (await tipIds(page)).map((tip) => tip.tipId);
  }

  test('@alone sheet: tapping a card opens the tip', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 7;
    });
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    await expect(dialog.getByText('₦2,000').first()).toBeVisible();
    await expect(dialog.getByText('You keep')).toBeVisible();
    await expect(dialog.locator('.dp-paper q')).toHaveText(
      'Thanks for the lovely evening',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await expect(
      page.locator('.dpt-feed button.dpt-card').first(),
    ).toBeVisible();
    // No navigation happened: what the page set before the tap is still there.
    expect(
      await page.evaluate(
        () => (window as unknown as { __mark: number }).__mark,
      ),
    ).toBe(7);
  });

  test('@alone sheet: Back closes it and closing leaves no duplicate entry', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    // Back from the sheet: the list, no reload.
    await page.evaluate(() => {
      (window as unknown as { __mark: number }).__mark = 3;
    });
    const card = page.locator('.dpt-feed button.dpt-card').first();
    await card.click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    expect(
      await page.evaluate(
        () => (window as unknown as { __mark: number }).__mark,
      ),
    ).toBe(3);
    // Closing with Escape leaves one entry for the list: Back goes to the page before it.
    await page.goto('/dashboard');
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await card.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('@alone sheet: a tip link opens the feed with the sheet', async ({
    page,
    browser,
  }, testInfo) => {
    const [id] = await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    await page.goto(`/dashboard/tips/${id}`);
    await expect(page.locator('.dpt')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Tip' }).getByText('Ada M. tipped you'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
  });

  test('@alone sheet: tapping another card after a tip link shows that tip', async ({
    page,
    browser,
  }, testInfo) => {
    const ids = await withTips(page, browser, testInfo, [
      { name: 'Ada M.' },
      { name: 'Kemi O.' },
    ]);
    const ada = ids[1]; // newest first: Kemi, then Ada
    await page.goto(`/dashboard/tips/${ada}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    // Close Ada's sheet, then tap Kemi's card: the page was opened on Ada's link, and still shows
    // Kemi's tip, as the URL says.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.locator('.dpt-feed button.dpt-card').first().click();
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
    await expect(dialog.getByText('Ada M. tipped you')).toHaveCount(0);
    // Back closes it, Forward brings Kemi's back.
    await page.goBack();
    await expect(dialog).toBeHidden();
    await page.goForward();
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
  });

  test('@alone sheet: the URL moving to another tip while a sheet is open swaps the tip', async ({
    page,
    browser,
  }, testInfo) => {
    const ids = await withTips(page, browser, testInfo, [
      { name: 'Ada M.' },
      { name: 'Kemi O.' },
    ]);
    const [kemi, ada] = ids;
    await page.goto(`/dashboard/tips/${ada}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('Ada M. tipped you')).toBeVisible();
    // Ada's sheet stays open while the address changes to Kemi's link (what a link in the app, or
    // Back and Forward between two tip entries, does): the sheet shows Kemi's tip.
    await page.evaluate(
      (id) => history.pushState(null, '', `/dashboard/tips/${id}`),
      kemi,
    );
    await expect(dialog.getByText('Kemi O. tipped you')).toBeVisible();
    await expect(dialog.getByText('Ada M. tipped you')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/dashboard/tips/${kemi}$`));
  });

  test('@alone sheet: Back then Forward then Escape leaves no duplicate entry', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    await page.goto('/dashboard');
    await page
      .getByRole('navigation', { name: 'Dashboard' })
      .getByRole('link', { name: 'Tips' })
      .click();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await page.goForward();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // The dialog closes at once; the Back that leaves its entry lands a moment later. Wait for it,
    // or this Back races it and one of the two is lost.
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('@alone sheet: closing by Close or Back puts focus back on the card', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [{ name: 'Ada M.' }]);
    const card = page.locator('.dpt-feed button.dpt-card').first();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(card).toBeFocused();
  });

  test('@alone sheet: an unknown tip says so', async ({ page }, testInfo) => {
    await signUpRecipient(page, testInfo);
    // The read is held until the sheet has been seen waiting, so the toast (gone after 2.4 s) is
    // asserted right after it appears.
    const held: Route[] = [];
    let release = false;
    await page.route('**/v1/me/tips/00000000-*', (route) => {
      if (release) return route.continue();
      held.push(route);
    });
    await page.goto('/dashboard/tips/00000000-0000-0000-0000-000000000000');
    await expect(page.locator('.dpt')).toBeVisible();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeVisible();
    release = true;
    for (const route of held.splice(0)) await route.continue();
    await expect(
      page.locator('.dpt').getByRole('status').filter({
        hasText: 'We couldn’t find that tip',
      }),
    ).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Tip' })).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/tips$/);
  });

  test('@alone sheet: hide the note from the sheet', async ({
    page,
    browser,
  }, testInfo) => {
    // No live stream: only the page's own read after Hide can take the note off its card.
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    await page.locator('.dpt-feed button.dpt-card').first().click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    const reread = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        new URL(res.url()).pathname === '/v1/me/tips',
    );
    await dialog.getByRole('button', { name: 'Hide this note' }).click();
    await expect(dialog.getByText('You hid this note.')).toBeVisible();
    // The page read its list again because of the Hide.
    await reread;
    // Focus stays in the sheet, on the line that says so.
    await expect(dialog.getByText('You hid this note.')).toBeFocused();
    await expect(dialog.locator('.dp-paper')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // The card has gone from paper to a black pill, and its words are nowhere on the page.
    await expect(page.locator('.dpt-feed .dpt-note')).toHaveCount(0);
    await expect(page.locator('.dpt-feed .dpt-pill')).toHaveCount(1);
    await expect(page.getByText('Thanks for the lovely evening')).toHaveCount(
      0,
    );
  });

  test('@alone sheet: hiding a note on a Load more page clears its card and the tape', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(page, testInfo);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    // The oldest tip has a note; 35 more sit between it and a newest tip that has a note too, so
    // the oldest is on the second page and the newest on the first (and so on the tape).
    await tipAsVisitor(browser, handle, {
      name: 'Ada M.',
      message: 'Old note words.',
    });
    const [profile] = await sql<{ id: string }>(
      `SELECT id FROM profiles WHERE handle = $1`,
      [handle],
    );
    if (!profile) throw new Error('no profile for the handle');
    const profileId = profile.id;
    // The oldest by an hour, the 35 just before now, the newest made after them.
    await sql(
      `UPDATE tips SET created_at = now() - interval '1 hour',
                       completed_at = now() - interval '1 hour'
        WHERE profile_id = $1`,
      [profileId],
    );
    for (let n = 0; n < 35; n += 1) {
      const quoteId = randomUUID();
      const intentId = randomUUID();
      await sql(
        `INSERT INTO tip_quotes (id, profile_id, currency, tip_minor, platform_fee_minor, provider_fee_minor, payer_total_minor, recipient_net_minor, fee_policy_version, expires_at)
         VALUES ($1, $2, 'NGN', 200000, 0, 0, 200000, 200000, 'test', now())`,
        [quoteId, profileId],
      );
      await sql(
        `INSERT INTO payment_intents (id, quote_id, profile_id, idempotency_key, request_fingerprint, status, expires_at)
         VALUES ($1, $2, $3, $4, 'test', 'SUCCEEDED', now())`,
        [intentId, quoteId, profileId, randomUUID()],
      );
      await sql(
        `INSERT INTO tips (id, intent_id, profile_id, currency, gross_minor, status, completed_at, created_at)
         VALUES (gen_random_uuid(), $1, $2, 'NGN', 200000, 'SUCCEEDED', now() - ($3 || ' seconds')::interval, now() - ($3 || ' seconds')::interval)`,
        [intentId, profileId, String(n + 5)],
      );
    }
    await tipAsVisitor(browser, handle, {
      name: 'Bayo',
      message: 'Fresh note words.',
    });
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-card')).toHaveCount(33);
    await expect(page.locator('.dp-tape').first()).toContainText(
      'Fresh note words.',
    );
    await expect(page.locator('.dp-tape').first()).not.toContainText(
      'Old note words.',
    );
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.locator('.dpt-card')).toHaveCount(37);
    const old = page.locator('.dpt-card.dpt-note', {
      hasText: 'Old note words.',
    });
    await expect(old).toHaveCount(1);
    await old.click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    // The page reads every loaded page again: the second page's read has a cursor.
    const secondPage = page.waitForResponse(
      (res) =>
        res.request().method() === 'GET' &&
        new URL(res.url()).pathname === '/v1/me/tips' &&
        new URL(res.url()).searchParams.has('cursor'),
    );
    await dialog.getByRole('button', { name: 'Hide this note' }).click();
    await expect(dialog.getByText('You hid this note.')).toBeVisible();
    await secondPage;
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Old note words.')).toHaveCount(0);
    await expect(page.locator('.dpt-card.dpt-note')).toHaveCount(1);
    await expect(page.locator('.dpt-card')).toHaveCount(37);
    // Hiding the first page's note takes it off the tape too.
    await page
      .locator('.dpt-card.dpt-note', { hasText: 'Fresh note words.' })
      .click();
    await dialog.getByRole('button', { name: 'Hide this note' }).click();
    await expect(dialog.getByText('You hid this note.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText('Fresh note words.')).toHaveCount(0);
    await expect(page.locator('.dp-tape')).toHaveCount(0);
  });

  test('@alone sheet: a hidden note is gone at once even when the re-read fails', async ({
    page,
    browser,
  }, testInfo) => {
    await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Gone note words.' },
      { name: 'Bayo', message: 'Kept note words.' },
    ]);
    await page.route('**/v1/me/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.goto('/dashboard/tips');
    await expect(page.locator('.dpt-card')).toHaveCount(2);
    await expect(page.locator('.dp-tape').first()).toContainText(
      'Gone note words.',
    );
    // From now on every list read fails; the tip itself and the hide still work.
    let failed = 0;
    await page.route('**/v1/me/tips?*', (route) => {
      failed += 1;
      return route.fulfill({ status: 500, body: '{}' });
    });
    await page
      .locator('.dpt-card.dpt-note', { hasText: 'Gone note words.' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await dialog.getByRole('button', { name: 'Hide this note' }).click();
    await expect(dialog.getByText('You hid this note.')).toBeVisible();
    await expect.poll(() => failed).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Gone note words.')).toHaveCount(0);
    await expect(page.getByText('Kept note words.').first()).toBeVisible();
  });

  test('@alone sheet: it never names the payment provider', async ({
    page,
    browser,
  }, testInfo) => {
    const [id] = await withTips(page, browser, testInfo, [
      { name: 'Ada M.', message: 'Thanks for the lovely evening' },
    ]);
    const provider = await page.evaluate(
      async ([api, tipId]) => {
        const read = await fetch(`${api}/v1/me/tips/${tipId}`, {
          credentials: 'include',
        });
        const body = (await read.json()) as {
          data: { proof: { provider: string | null } };
        };
        return body.data.proof.provider;
      },
      [API_ORIGIN, id!],
    );
    // The API does carry it; the sheet must not show it anywhere.
    expect(provider).toBeTruthy();
    await page.goto(`/dashboard/tips/${id}`);
    const dialog = page.getByRole('dialog', { name: 'Tip' });
    await expect(dialog.getByText('You keep')).toBeVisible();
    const everything = await dialog.evaluate((el) =>
      [
        el.outerHTML,
        ...Array.from(el.querySelectorAll('*')).flatMap((node) => [
          node.getAttribute('aria-label') ?? '',
          node.getAttribute('title') ?? '',
        ]),
      ].join('\n'),
    );
    expect(everything.toLowerCase()).not.toContain(provider!.toLowerCase());
  });

  test.describe('in the dark theme', () => {
    test.use({ colorScheme: 'dark' });
    test('@alone sheet: dark sheet', async ({ page, browser }, testInfo) => {
      const [id] = await withTips(page, browser, testInfo, [
        { name: 'Ada M.' },
      ]);
      await page.goto(`/dashboard/tips/${id}`);
      const dialog = page.getByRole('dialog', { name: 'Tip' });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS('background-color', 'rgb(11, 11, 11)');
      await expect(page.locator('main.dps')).toHaveAttribute(
        'data-scene',
        'lilac',
      );
    });
  });
});

// Fix batch B (owner, 14 Dec 2026; gap audit D #25): a hanging card can be grabbed with a mouse,
// flung, and it swings on (reference 1890–1897).
test.describe('grab and fling', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone ropes: a card dragged and let go swings, and does not open', async ({
    page,
    browser,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await withMixedTips(page, browser, testInfo);
    await page.goto('/dashboard/tips?lite=0');
    const card = page.locator('.dpt-rcard').first();
    await expect(card).toBeVisible();
    await card.scrollIntoViewIfNeeded();
    const angle = () =>
      card.evaluate((el) =>
        parseFloat((el as HTMLElement).style.getPropertyValue('--a') || '0'),
      );
    const box = (await card.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 6 });
    await page.mouse.move(x + 120, y, { steps: 6 });
    // Held: it follows the pointer (120px × 0.3 = 36°, from where it was).
    await expect.poll(angle).toBeGreaterThan(25);
    await page.mouse.up();
    const at = await angle();
    await page.waitForTimeout(300);
    expect(Math.abs((await angle()) - at)).toBeGreaterThan(2);
    // A fling is not a tap: the tip sheet stays shut.
    await expect(page.getByRole('dialog', { name: 'Tip' })).toHaveCount(0);
  });
});
