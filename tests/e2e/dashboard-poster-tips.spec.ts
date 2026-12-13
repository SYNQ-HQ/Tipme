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
    // A screen reader hears the state too, not only the tag's colour.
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
    const [{ id: profileId }] = await sql<{ id: string }>(
      `SELECT id FROM profiles WHERE handle = $1`,
      [handle],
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
