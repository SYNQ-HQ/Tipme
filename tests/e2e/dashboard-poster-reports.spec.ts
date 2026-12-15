import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Download, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Reports behind the dashboard_poster switch: /dashboard/reports/<week> (the reference's
// #/week, purple) and /dashboard/reports/month/<month> (#/month, ink) pick them on the server while
// the switch is on, and today's pages otherwise. Behaviour only: how they look is checked by eye on
// the PR's screenshots.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial' });

const WEEK = '2026-W49'; // 30 Nov to 6 Dec 2026
const MONTH = '2026-11';

const REPORT = {
  week: WEEK,
  totalNetMinor: '11441200',
  changePct: 10,
  tipCount: 11,
  notesCount: 8,
  bestDay: { date: '2026-12-04', netMinor: '4593000' },
  topSupporterLabel: 'Amaka',
  moments: [{ key: 'milestone.10', title: '10 tips!' }],
};

const RECAP = {
  month: MONTH,
  tipCount: 34,
  totalNetMinor: '27106700',
  averageMinor: '821900',
  previousNetMinor: '23537100',
  bestWeek: { from: '2026-11-16', to: '2026-11-22', tips: 9 },
  bestDay: { weekday: 4, tips: 8 },
  notes: 21,
};

/** A downloaded PNG's width and height, from its IHDR chunk. */
async function pngSize(download: Download) {
  const path = await download.path();
  if (!path) throw new Error('the download was not saved');
  const png = await readFile(path);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** The signed-in recipient's profile id (guarded: the spec typechecks under tsconfig.tools.json). */
async function profileIdOf(handle: string): Promise<string> {
  const [profile] = await sql<{ id: string }>(
    `SELECT id FROM profiles WHERE handle = $1`,
    [handle],
  );
  if (!profile) throw new Error('no profile for the handle');
  return profile.id;
}

async function seedWeek(handle: string, week = WEEK, data: object = REPORT) {
  await sql(
    `INSERT INTO weekly_reports (id, profile_id, iso_week, data) VALUES ($1, $2, $3, $4::jsonb)`,
    [randomUUID(), await profileIdOf(handle), week, JSON.stringify(data)],
  );
}

async function seedMonth(handle: string, pro = true) {
  const profileId = await profileIdOf(handle);
  if (pro)
    await sql(`UPDATE profiles SET plan = 'pro' WHERE id = $1`, [profileId]);
  await sql(
    `INSERT INTO monthly_recaps (id, profile_id, month, data) VALUES ($1, $2, $3, $4::jsonb)`,
    [randomUUID(), profileId, MONTH, JSON.stringify(RECAP)],
  );
}

/** The live stream answered at once, registered before sign-up (the stream opens on the dashboard). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

/** The ISO week (Lagos, UTC+1) a moment falls in, as "2026-W50". */
function isoWeekOf(at: Date): string {
  const lagos = new Date(at.getTime() + 3_600_000);
  const day = new Date(
    Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate()),
  );
  const weekday = day.getUTCDay() || 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

test("@alone with the switch off, the week and the month are today's pages", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await quietEvents(page);
  const { handle } = await signUpRecipient(page, testInfo);
  await seedWeek(handle);
  await seedMonth(handle);
  await page.goto(`/dashboard/reports/${WEEK}`);
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Your week, 30 Nov to 6 Dec',
    }),
  ).toBeVisible();
  await expect(page.locator('.dpr')).toHaveCount(0);
  // The moved share still falls back to a download (headless has no navigator.share).
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share my week' }).click();
  expect((await download).suggestedFilename()).toBe(`tipme-week-${WEEK}.png`);
  // Today's square card, unchanged.
  expect(await pngSize(await download)).toEqual({ width: 1080, height: 1080 });

  await page.goto(`/dashboard/reports/month/${MONTH}`);
  const total = page.getByRole('checkbox', {
    name: 'Show my total on the card',
  });
  await expect(total).toBeVisible();
  await expect(page.locator('.dpr')).toHaveCount(0);
  // Off by default, and the choice is kept for this browser (the moved localStorage key).
  await expect(total).not.toBeChecked();
  await total.check();
  await page.reload();
  await expect(
    page.getByRole('checkbox', { name: 'Show my total on the card' }),
  ).toBeChecked();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's reports again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone week: the purple poster with the report’s own numbers', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedWeek(handle);
    await page.goto(`/dashboard/reports/${WEEK}`);
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    const root = page.locator('.dpr');
    await expect(root).toHaveCSS('background-color', 'rgb(122, 50, 249)');
    const heading = root.getByRole('heading', {
      level: 1,
      name: 'You got 11 tips.',
    });
    await expect(heading).toBeVisible();
    // Not white on white: the heading's colour differs from the page's.
    const [fg, bg] = await heading.evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(el.closest('.dpr') as Element).backgroundColor,
    ]);
    expect(fg).not.toBe(bg);
    await expect(root.getByText('Your week · 30 Nov to 6 Dec')).toBeVisible();
    await expect(root.getByTestId('week-total')).toContainText('114,412');
    await expect(root.getByTestId('week-say')).toHaveText(
      '8 notes from supporters. Friday was your best day.',
    );
    const stamps = root.getByTestId('week-stamps');
    await expect(stamps).toContainText('▲ 10% kept vs the week before');
    await expect(stamps).toContainText('₦45,930');
    await expect(stamps).toContainText('Friday');
    // The Day by day bars come from the tip list; it has none of the seeded report's tips, so
    // the bars print no amounts and the Tips stamp keeps the report's own change.
    const days = root.getByTestId('week-days');
    await expect(days).toHaveAttribute('data-amounts', 'false');
    await expect(
      days.getByRole('img', { name: 'What you kept each day last week' }),
    ).toBeVisible();
    // Today's facts the reference has no place for stay on the page.
    const facts = root.getByTestId('report-facts');
    await expect(facts).toContainText('10 tips!');
    await expect(facts).toContainText('Most frequent supporter: Amaka');
    await expect(
      root.getByRole('link', { name: 'See all tips' }),
    ).toHaveAttribute('href', '/dashboard/tips');
  });

  test('@alone week: the card sheet shows the total until it is switched off; Escape gives focus back', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedWeek(handle);
    await page.goto(`/dashboard/reports/${WEEK}`);
    const open = page.getByRole('button', { name: 'Share my week' });
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Your card' });
    await expect(sheet).toBeVisible();
    const toggle = sheet.getByRole('switch', {
      name: 'Show my total on the card',
    });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    const card = sheet.getByRole('img');
    await expect(card).toHaveAttribute('aria-label', /₦114,412/);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(card).not.toHaveAttribute('aria-label', /₦/);
    await expect(sheet.getByRole('button', { name: 'Share' })).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: 'Download image' }),
    ).toBeVisible();
    // Download image saves the drawn card without the share sheet: the 4:5 poster card.
    const download = page.waitForEvent('download');
    await sheet.getByRole('button', { name: 'Download image' }).click();
    expect((await download).suggestedFilename()).toBe(`tipme-week-${WEEK}.png`);
    expect(await pngSize(await download)).toEqual({
      width: 1080,
      height: 1350,
    });
    // The preview is the same 4:5 card.
    const shape = await card.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const canvas = el as HTMLCanvasElement;
      return {
        drawn: canvas.width / canvas.height,
        shown: Math.round((box.width / box.height) * 100) / 100,
      };
    });
    expect(shape.drawn).toBe(0.8);
    expect(shape.shown).toBeCloseTo(0.8, 1);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('@alone week: a quiet week says the link is still live', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedWeek(handle, WEEK, {
      ...REPORT,
      totalNetMinor: '0',
      changePct: null,
      tipCount: 0,
      notesCount: 0,
      bestDay: null,
      topSupporterLabel: null,
      moments: [],
    });
    await page.goto(`/dashboard/reports/${WEEK}`);
    const root = page.locator('.dpr');
    await expect(
      root.getByRole('heading', { level: 1, name: 'A quiet week.' }),
    ).toBeVisible();
    await expect(root.getByTestId('week-say')).toHaveText(
      'Your link is still live. Share it and next week looks different.',
    );
    const quietStamps = root.getByTestId('week-stamps');
    await expect(quietStamps).toContainText('Nothing the week before');
    // No best day: a dash, never ₦0.
    await expect(quietStamps).not.toContainText('₦');
    await expect(root.getByTestId('report-facts')).toHaveCount(0);
  });

  test('@alone week: a week with no report says so, with a way back', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo);
    await page.goto('/dashboard/reports/2026-W01');
    const root = page.locator('.dpr');
    await expect(
      root.getByRole('heading', { name: 'We couldn’t find that week' }),
    ).toBeVisible();
    await expect(
      root.getByRole('link', { name: 'Back to your dashboard' }),
    ).toBeVisible();
  });

  test("@alone week: this week's notes run on the tape and hang on the ropes; a note opens its tip", async ({
    page,
    browser,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await tipAsVisitor(browser, handle, {
      name: 'Ada M.',
      message: 'Thanks for the patience.',
    });
    const week = isoWeekOf(new Date());
    // The report as the weekly job would store it for this one tip: its kept amount, one tip.
    const [kept] = await sql<{ net: string }>(
      `SELECT q.recipient_net_minor::text AS net
         FROM tips t JOIN payment_intents i ON i.id = t.intent_id
         JOIN tip_quotes q ON q.id = i.quote_id JOIN profiles p ON p.id = t.profile_id
        WHERE p.handle = $1 AND t.status = 'SUCCEEDED'`,
      [handle],
    );
    if (!kept) throw new Error('no paid tip for the handle');
    await seedWeek(handle, week, {
      ...REPORT,
      week,
      totalNetMinor: kept.net,
      changePct: null,
      tipCount: 1,
      notesCount: 1,
      bestDay: null,
      topSupporterLabel: null,
      moments: [],
    });
    await page.goto(`/dashboard/reports/${week}`);
    const root = page.locator('.dpr');
    await expect(
      root.getByRole('heading', { level: 2, name: 'What they said.' }),
    ).toBeVisible();
    const card = root.locator('.dpr-rope .dpt-card', {
      hasText: 'Thanks for the patience.',
    });
    await expect(card).toBeVisible();
    await expect(root.locator('.dp-tape')).toContainText(
      'Thanks for the patience.',
    );
    // The list matches the stored report: the bars say their amounts, the stamp last week's count.
    const days = root.getByTestId('week-days');
    await expect(days).toHaveAttribute('data-amounts', 'true');
    await expect(days.getByRole('button', { name: /: ₦/ })).toHaveCount(7);
    await expect(root.getByTestId('week-stamps')).toContainText(
      'Nothing the week before',
    );
    await card.click();
    await expect(page).toHaveURL(/\/dashboard\/tips\/[^/]+$/);
    // The week was kept mounted (cacheComponents) but renders nothing off its own path.
    await expect(page.locator('.dpr')).toHaveCount(0);
  });

  test('@alone week: a phone has no sideways scroll and 44px targets', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedWeek(handle);
    await page.goto(`/dashboard/reports/${WEEK}`);
    await expect(page.locator('.dpr h1')).toBeVisible();
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(sideways).toBe(false);
    for (const name of ['Share my week', 'See all tips']) {
      const box = await page
        .locator('.dpr')
        .getByRole(name === 'See all tips' ? 'link' : 'button', { name })
        .boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole('button', { name: 'Share my week' }).click();
    const sheet = page.getByRole('dialog', { name: 'Your card' });
    await expect(sheet).toBeVisible();
    for (const target of [
      sheet.getByRole('switch', { name: 'Show my total on the card' }),
      sheet.getByRole('button', { name: 'Share', exact: true }),
      sheet.getByRole('button', { name: 'Download image' }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('@alone month: a phone has no sideways scroll and 44px pills', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedMonth(handle);
    await page.goto(`/dashboard/reports/month/${MONTH}`);
    const root = page.locator('.dpr');
    await expect(root.locator('h1')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      ),
    ).toBe(false);
    for (const target of [
      root.getByRole('button', { name: 'Share my month' }),
      root.getByRole('link', { name: 'See your earnings' }),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('@alone month: the ink poster with the recap’s own numbers; the total is on the card until switched off', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedMonth(handle);
    await page.goto(`/dashboard/reports/month/${MONTH}`);
    await expect(page.locator('main.dps[data-scene="ink"]')).toBeVisible();
    const root = page.locator('.dpr');
    await expect(root).toHaveCSS('background-color', 'rgb(11, 11, 11)');
    const heading = root.getByRole('heading', {
      level: 1,
      name: 'November, all of it.',
    });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(root.getByText('Your November recap')).toBeVisible();
    await expect(root.getByTestId('month-total')).toContainText('271,067');
    await expect(root.getByTestId('month-say')).toHaveText(
      'kept from 34 tips. ₦235,371 the month before.',
    );
    const stamps = root.getByTestId('month-stamps');
    await expect(stamps).toContainText('₦8,219');
    await expect(stamps).toContainText('9 tips');
    await expect(stamps).toContainText('16–22 Nov');
    await expect(stamps).toContainText('21');
    await expect(root.getByTestId('report-facts')).toContainText(
      'Most of your tips came on Fridays',
    );
    // The purple stamps' small text is full white on #7a32f9 (about 5.7:1).
    const first = stamps.locator('.dp-stamp').first();
    await expect(first).toHaveCSS('background-color', 'rgb(122, 50, 249)');
    await expect(first.locator('small')).toHaveCSS('opacity', '1');
    await expect(first.locator('small')).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    );
    // Week by week comes from the tip list, which has none of the seeded recap's tips: no amounts.
    await expect(root.getByTestId('month-weeks')).toHaveAttribute(
      'data-amounts',
      'false',
    );

    const open = page.getByRole('button', { name: 'Share my month' });
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Your card' });
    const toggle = sheet.getByRole('switch', {
      name: 'Show my total on the card',
    });
    // On unless switched off (owner, 13 Dec; today's recap keeps off), kept for this browser.
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(sheet.getByRole('img')).toHaveAttribute(
      'aria-label',
      `Card: My November on TipMe, ₦271,067, 34 tips · 21 notes, @${handle}`,
    );
    // Download image saves the 4:5 poster card.
    const download = page.waitForEvent('download');
    await sheet.getByRole('button', { name: 'Download image' }).click();
    expect((await download).suggestedFilename()).toBe(
      `tipme-month-${MONTH}.png`,
    );
    expect(await pngSize(await download)).toEqual({
      width: 1080,
      height: 1350,
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(sheet.getByRole('img')).not.toHaveAttribute('aria-label', /₦/);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();
    await page.reload();
    await page.getByRole('button', { name: 'Share my month' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Your card' })
        .getByRole('switch', { name: 'Show my total on the card' }),
    ).toHaveAttribute('aria-checked', 'false');
  });

  test('@alone month: a recap not made yet is said neutrally; a failed read offers Try again', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await sql(`UPDATE profiles SET plan = 'pro' WHERE handle = $1`, [handle]);
    let status = 404;
    await page.route('**/v1/me/recaps/**', (route) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'X', message: 'x' } }),
      }),
    );
    await page.goto(`/dashboard/reports/month/${MONTH}`);
    const root = page.locator('.dpr');
    await expect(
      root.getByRole('heading', { name: 'This month’s recap isn’t ready yet' }),
    ).toBeVisible();
    await expect(
      root.getByText('Recaps are made on the 1st for the month before.'),
    ).toBeVisible();
    status = 500;
    await page.reload();
    await expect(
      root.getByRole('heading', { name: 'We couldn’t load your recap' }),
    ).toBeVisible();
    // Try again reads once more: answered for real now, it shows the recap.
    await seedMonth(handle);
    await page.unroute('**/v1/me/recaps/**');
    await root.getByRole('button', { name: 'Try again' }).click();
    await expect(
      root.getByRole('heading', { level: 1, name: 'November, all of it.' }),
    ).toBeVisible();
  });

  test('@alone month: on Free the recap says it is part of Pro', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    const { handle } = await signUpRecipient(page, testInfo);
    await seedMonth(handle, false);
    await page.goto(`/dashboard/reports/month/${MONTH}`);
    await expect(
      page.locator('.dpr').getByRole('heading', {
        name: 'The monthly recap is part of TipMe Pro',
      }),
    ).toBeVisible();
  });
});
