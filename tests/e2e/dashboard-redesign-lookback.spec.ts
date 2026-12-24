import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient, tipAsVisitor } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned week and month behind dashboard_redesign (approved on the review board, 24 Dec
// 2026). Behaviour only: how they look is checked by eye on the pull request's pictures.

type Info = Parameters<typeof signUpRecipient>[1];
const MONTH = '2026-11';
const NOTE = 'You saved my graduation photos. Thank you so much.';

/** Today in Lagos, and the ISO week it falls in. */
function today() {
  const lagos = new Date(Date.now() + 3_600_000);
  const date = lagos.toISOString().slice(0, 10);
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const week = Math.ceil(
    ((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) /
      7,
  );
  return {
    date,
    week: `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`,
  };
}

async function person(page: Page, testInfo: Info, plan: 'free' | 'pro') {
  const { handle } = await signUpRecipient(page, testInfo);
  const [row] = await sql<{ id: string }>(
    `UPDATE profiles SET plan = $2 WHERE handle_lower = $1 RETURNING id`,
    [handle, plan],
  );
  if (!row) throw new Error('no profile for the handle');
  await redesignOn(page);
  return { handle, id: row.id };
}

/** The week's report as the weekly job stores it. */
async function seedWeek(id: string, over: object = {}) {
  const { date, week } = today();
  const data = {
    week,
    totalNetMinor: '380000',
    changePct: null,
    tipCount: 2,
    notesCount: 1,
    bestDay: { date, netMinor: '380000' },
    topSupporterLabel: 'Bola T',
    moments: [{ key: 'milestone.1', title: 'Your first tip!' }],
    ...over,
  };
  await sql(
    `INSERT INTO weekly_reports (id, profile_id, iso_week, data) VALUES ($1, $2, $3, $4::jsonb)`,
    [randomUUID(), id, week, JSON.stringify(data)],
  );
  return week;
}

test('a week: the total, its days, the heart’s count, a note, and a square picture @mobile', async ({
  page,
  browser,
}, testInfo) => {
  // A sign-up and two whole tips before the screen itself.
  test.slow();
  const { handle, id } = await person(page, testInfo, 'free');
  await tipAsVisitor(browser, handle, { name: 'Bola T', message: NOTE });
  await tipAsVisitor(browser, handle, {});
  const week = await seedWeek(id);
  await page.goto(`/dashboard/reports/${week}`);
  await expect(page.locator('main.dr')).toBeVisible();
  await expect(page.getByTestId('week-total')).toHaveText('₦3,800');
  await expect(
    page.getByRole('img', { name: /^What you kept each day/ }),
  ).toHaveAccessibleName(/₦3,800/);
  await expect(page.getByText('Your first tip!')).toBeVisible();
  await expect(page.getByText('Bola T tips you most often')).toBeVisible();

  const card = page.getByRole('region', { name: 'Your thank-yous' });
  await expect(card.locator('b[aria-hidden]')).toHaveText(
    '2 thank-yous in one week',
  );
  await expect(card.getByRole('figure')).toContainText(NOTE);

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    card.getByRole('button', { name: 'Save picture' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(`tipme-week-${week}.png`);
  const png = await readFile(await file.path());
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1080]);
  await expect(card.getByText('Picture saved')).toBeVisible();

  await page.locator('.dr-back').click();
  await expect(page).toHaveURL(/\/dashboard\/earnings$/);
});

test('a week whose tips don’t add up shows no days; hidden amounts stay hidden', async ({
  page,
}, testInfo) => {
  const { id } = await person(page, testInfo, 'free');
  const week = await seedWeek(id);
  await page.goto('/dashboard/help');
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.goto(`/dashboard/reports/${week}`);
  await expect(
    page.getByText('We couldn’t match every tip to a day'),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'What you kept' }),
  ).not.toContainText(/₦\s?\d/);
});

test('a quiet week shares the link, not a picture; an unknown one says so', async ({
  page,
}, testInfo) => {
  const { id } = await person(page, testInfo, 'free');
  const week = await seedWeek(id, {
    totalNetMinor: '0',
    tipCount: 0,
    notesCount: 0,
    bestDay: null,
    topSupporterLabel: null,
    moments: [],
  });
  await page.goto(`/dashboard/reports/${week}`);
  await expect(page.getByText('A quiet week')).toBeVisible();
  await expect(page.getByText('No tips that week')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Share my link' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /picture/i })).toHaveCount(0);

  await page.goto('/dashboard/reports/2020-W10');
  await expect(page.getByText('We couldn’t find that week')).toBeVisible();
});

test('a month: Pro sees it, Free sees the way to Pro, a missing one says when', async ({
  page,
}, testInfo) => {
  const { id } = await person(page, testInfo, 'pro');
  await sql(
    `INSERT INTO monthly_recaps (id, profile_id, month, data) VALUES ($1, $2, $3, $4::jsonb)`,
    [
      randomUUID(),
      id,
      MONTH,
      JSON.stringify({
        month: MONTH,
        tipCount: 34,
        totalNetMinor: '27106700',
        averageMinor: '797256',
        previousNetMinor: '23537100',
        bestWeek: { from: '2026-11-16', to: '2026-11-22', tips: 9 },
        bestDay: { weekday: 4, tips: 12 },
        notes: 21,
      }),
    ],
  );
  await page.goto(`/dashboard/reports/month/${MONTH}`);
  await expect(page.getByTestId('month-total')).toHaveText('₦271,067');
  const facts = page.getByRole('region', { name: 'What you kept' });
  await expect(facts).toContainText('16 to 22 Nov, 9 tips');
  await expect(facts).toContainText('Friday, 12 of 34 tips');
  // More than five: the number climbs, and ends on the count.
  await expect(
    page
      .getByRole('region', { name: 'Your thank-yous' })
      .locator('b[aria-hidden]'),
  ).toHaveText('34 thank-yous in November');

  await page.goto('/dashboard/reports/month/2020-01');
  await expect(page.getByText('recap isn’t ready yet')).toBeVisible();

  await sql(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [id]);
  await page.goto(`/dashboard/reports/month/${MONTH}`);
  await expect(
    page.getByText('The monthly recap comes with Pro'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'See Pro' })).toHaveAttribute(
    'href',
    '/dashboard/settings#plan',
  );
});
