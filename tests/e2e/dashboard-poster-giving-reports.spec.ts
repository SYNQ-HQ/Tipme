import { mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { signUpRecipient, UI_CHECKS, violationLines, withAxe } from './helpers';
import { accountOf } from './business-fixtures';
import { seedGift, seedOrganisation } from './giving-fixtures';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';

// The poster Reports behind the dashboard_poster switch (the Giving board's G5, approved 15 Dec 2026,
// on the purple scene, the same in light and dark): /dashboard/giving/reports picks it on the server
// while the switch is on, and today's page otherwise. Every period rule, role check and download is
// today's (useGivingOrganisation, useGivingReports); the files are the real API's. Behaviour only:
// how it looks is checked by eye on the PR's photos (GIVING_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest with
// the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
type Theme = 'light' | 'dark';

/**
 * The saved theme, as the frame's button sets it, without reloading the page. Reports is purple in
 * both (board Q1): the frame stays light, as on the ink Giving home, so only the choice is saved.
 */
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((value) => {
    localStorage.setItem('tm-theme', value);
    window.dispatchEvent(new StorageEvent('storage'));
  }, theme);
  await expect(page.locator('main.dps')).toHaveAttribute('data-theme', 'light');
}

/** No sideways scroll at this width. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * No axe violations (WCAG 2.2 AA, colour contrast included) in this page's own content, the root
 * .dpgr, when TIPME_UI_CHECKS=enforce. The frame around it is shared by every poster page and checked
 * with them.
 */
async function pageAccessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .include('.dpgr')
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations in the page's content (UI checks only), and a photo when GIVING_POSTER_SCREENS names
 * a folder (never a baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.GIVING_POSTER_SCREENS;
  const themes: Theme[] =
    dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      if (viewport === PHONE) await pageAccessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        // A full-page photo draws the phone's fixed tab bar partway down, over the page, and can
        // catch the skip link mid-way: both left out of the photo, never out of the page.
        style:
          viewport === PHONE
            ? '.dps-tabbar, .skip-link { visibility: hidden; }'
            : '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await setTheme(page, 'light');
  await page.setViewportSize(PHONE);
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

/** The live-events stream answers at once (its long poll holds pages). */
async function quietEvents(page: Page) {
  await page.route('**/v1/me/events', (route) =>
    route.fulfill({ status: 204 }),
  );
}

type Role = 'owner' | 'hq_admin' | 'branch_admin' | 'viewer';

/**
 * A signed-in person with a role at a fresh organisation (Giving Pro with branches unless told
 * otherwise) and one confirmed Tithe gift of ₦5,000 at North, from a guest. Made-up names only.
 */
async function person(
  page: Page,
  testInfo: TestInfo,
  {
    role = 'owner',
    plan = 'pro',
    branchesOn = true,
  }: { role?: Role; plan?: 'free' | 'pro'; branchesOn?: boolean } = {},
) {
  await quietEvents(page);
  const who = await signUpRecipient(page, testInfo, { live: false });
  const { userId } = await accountOf(who.email);
  const seeded = await seedOrganisation({
    owner: role === 'owner' ? userId : undefined,
    plan,
    name: 'Grace Assembly',
    branchesOn,
    branches: branchesOn
      ? [{ slug: `north-${randomUUID().slice(0, 6)}`, name: 'North branch' }]
      : [],
  });
  const north = Object.values(seeded.branches)[0] ?? null;
  if (role !== 'owner')
    await sql(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
      [
        seeded.organisationId,
        userId,
        role,
        role === 'branch_admin' ? north : null,
      ],
    );
  await seedGift({
    organisationId: seeded.organisationId,
    categoryId: seeded.categories.tithe!,
    branchId: north ?? undefined,
    status: 'successful',
    amountMinor: 500_000,
    giverName: null,
    createdAt: minutesAgo(3),
  });
  return { who, ...seeded };
}

const reports = (organisationId: string) =>
  `/dashboard/giving/reports?org=${organisationId}`;

const ALL = [
  'Giving summary',
  'Category report',
  'Branch report',
  'Settlement report',
];

/** The report papers' titles, in order. */
const papers = (page: Page) => page.locator('.dpgr-docs > li h2');

/**
 * This month's period line as the page says it big (dateOf: "1 Dec – 15 Dec"): read from the page
 * once, so a run across Lagos midnight or a month's end compares the page with itself.
 */
const MONTH_WORDS = /^1 [A-Z][a-z]+ – \d{1,2} [A-Z][a-z]+$/;

test("@alone with the switch off, Reports is today's page", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { organisationId } = await person(page, testInfo);
  await page.goto(reports(organisationId));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Reports' }),
  ).toBeVisible();
  for (const title of ALL)
    await expect(
      page.getByRole('heading', { level: 2, name: title }),
    ).toBeVisible();
  await expect(
    page.locator('.giving-reports .giving-reports__list'),
  ).toBeVisible();
  await expect(page.locator('.dpgr')).toHaveCount(0);
  await expect(page.locator('main.dps')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's Reports again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner on Giving Pro: the purple poster, the period said big, four papers, a custom period over three years', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo);
    await page.goto(reports(organisationId));
    await expect(page.locator('main.dps[data-scene="purple"]')).toBeVisible();
    const head = page.getByRole('region', { name: 'Reports' });
    await expect(
      head.getByRole('link', { name: 'Back to Giving' }),
    ).toHaveAttribute('href', `/dashboard/giving?org=${organisationId}`);
    await expect(head.getByText('Grace Assembly')).toBeVisible();
    await expect(head.locator('.dpgr-word')).toHaveText(MONTH_WORDS);
    const monthWords = await head.locator('.dpgr-word').textContent();
    await expect(head.locator('.dpg-say')).toHaveText(
      'Your giving as PDF or Excel, for your records and meetings. Confirmed gifts only.',
    );
    await expect(head.locator('.dpg-say em')).toHaveText(
      'Confirmed gifts only.',
    );
    const period = head.getByRole('group', { name: 'Period' });
    await expect(
      period.getByRole('button', { name: 'This month' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(papers(page)).toHaveText(ALL);
    for (const title of ALL)
      for (const format of ['PDF', 'Excel'])
        await expect(
          page.getByRole('button', { name: `Download ${format}, ${title}` }),
        ).toBeEnabled();
    await expect(page.locator('.dpgr-branches')).toHaveCount(0);
    await atBothWidths(page, 'g5-1-owner');

    // A custom period over three years: today's refusal, and the period stays as it was.
    await period.getByRole('button', { name: 'Custom' }).click();
    await page.getByLabel('From').fill('2023-01-01');
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Choose a period of up to three years.' }),
    ).toBeVisible();
    await expect(head.locator('.dpgr-word')).toHaveText(monthWords!);
    await atBothWidths(page, 'g5-2-custom-too-long');

    // A custom period within three years is said big; a preset clears the refusal.
    // The page's own today (the To date), so a run across New Year stays in one year.
    const year = (await page.getByLabel('To').inputValue()).slice(0, 4);
    await page.getByLabel('From').fill(`${year}-01-01`);
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Choose a period of up to three years.' }),
    ).toHaveCount(0);
    await expect(head.locator('.dpgr-word')).toHaveText(/^1 Jan – /);
    await period.getByRole('button', { name: 'This week' }).click();
    await expect(page.getByLabel('From')).toHaveCount(0);
  });

  test('@alone downloads: preparing, downloaded with today’s files, and a report that couldn’t be prepared', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo);
    await page.goto(reports(organisationId));
    await expect(papers(page)).toHaveCount(4);
    const line = page.locator('.dpgr-statuscard').getByRole('status');

    // Held, to show Preparing; then let through to today's file.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    await page.route(
      '**/v1/me/giving/organisations/*/reports/**',
      async (route) => {
        if (fail) return route.fulfill({ status: 500, body: '{}' });
        await held;
        return route.continue();
      },
    );
    const downloading = page.waitForEvent('download');
    await page
      .getByRole('button', { name: 'Download Excel, Giving summary' })
      .click();
    await expect(line).toHaveText('Preparing your report…');
    await atBothWidths(page, 'g5-3-preparing');
    release();
    const xlsx = await downloading;
    expect(xlsx.suggestedFilename()).toMatch(
      /^tipme-giving-summary-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    expect(
      readFileSync(await xlsx.path())
        .subarray(0, 2)
        .toString(),
    ).toBe('PK');
    await expect(line).toHaveText(
      'Downloaded. Names appear only when the giver gave one. Emails appear only in the Excel summary, and only when the giver chose to share theirs.',
    );
    await atBothWidths(page, 'g5-4-downloaded');

    const [pdf] = await Promise.all([
      page.waitForEvent('download'),
      page
        .getByRole('button', { name: 'Download PDF, Settlement report' })
        .click(),
    ]);
    expect(
      readFileSync(await pdf.path())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');

    fail = true;
    await page
      .getByRole('button', { name: 'Download PDF, Category report' })
      .click();
    await expect(line).toHaveText(
      'We couldn’t prepare the report. Please try again.',
    );
    await atBothWidths(page, 'g5-5-failed');
  });

  test('@alone owner with branches off: no Branch report, and the way to turn branches on', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo, {
      branchesOn: false,
    });
    await page.goto(reports(organisationId));
    await expect(papers(page)).toHaveText([
      'Giving summary',
      'Category report',
      'Settlement report',
    ]);
    await expect(page.locator('.dpgr-branches')).toHaveText(
      'Turn branches on to get the branch report.',
    );
    await atBothWidths(page, 'g5-6-branches-off');
  });

  test('@alone branch admin: their branch’s reports, no Settlement report, as today', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo, {
      role: 'branch_admin',
    });
    await page.goto(reports(organisationId));
    const head = page.getByRole('region', { name: 'Reports' });
    await expect(head.locator('.dpg-say')).toHaveText(
      'Your reports cover the branch you look after.',
    );
    await expect(head.locator('.dpg-say em')).toHaveText(
      'the branch you look after',
    );
    // Today's list: the Branch report stays while branches are on; Settlement is for the owner,
    // HQ admins and Finance.
    await expect(papers(page)).toHaveText([
      'Giving summary',
      'Category report',
      'Branch report',
    ]);
    await expect(page.locator('.dpgr-branches')).toHaveCount(0);
    await atBothWidths(page, 'g5-7-branch-admin');
  });

  test('@alone viewer: no Settlement report, and a download carries no giver contact', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo, {
      role: 'viewer',
    });
    await page.goto(reports(organisationId));
    await expect(papers(page)).toHaveText([
      'Giving summary',
      'Category report',
      'Branch report',
    ]);
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page
        .getByRole('button', { name: 'Download PDF, Giving summary' })
        .click(),
    ]);
    expect(
      readFileSync(await file.path())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    await expect(
      page.locator('.dpgr-statuscard').getByRole('status'),
    ).toHaveText(
      'Downloaded. Names appear only when the giver gave one. Reports for your role carry no giver contact.',
    );
    await atBothWidths(page, 'g5-8-viewer');
  });

  test('@alone Giving Free: the papers locked with Pro, no period and no downloads; the owner sees See Giving Pro', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo, {
      plan: 'free',
      branchesOn: false,
    });
    await page.goto(reports(organisationId));
    const head = page.getByRole('region', { name: 'Reports' });
    await expect(head.locator('.dpg-say')).toHaveText(
      'PDF and Excel reports are part of Giving Pro.',
    );
    await expect(head.locator('.dpg-say em')).toHaveText('Giving Pro');
    await expect(
      head.getByRole('link', { name: 'See Giving Pro' }),
    ).toHaveAttribute('href', `/dashboard/giving?org=${organisationId}#plan`);
    await expect(head.getByRole('group', { name: 'Period' })).toHaveCount(0);
    await expect(page.locator('.dpgr-docs.dpgr-lock')).toBeVisible();
    await expect(papers(page)).toHaveText([
      'Giving summary',
      'Category report',
      'Settlement report',
    ]);
    await expect(page.locator('.dpgr-pro')).toHaveCount(3);
    const downloads = page.getByRole('button', { name: /^Download / });
    await expect(downloads).toHaveCount(6);
    for (const button of await downloads.all())
      await expect(button).toBeDisabled();
    await expect(page.locator('.dpgr-statuscard')).toHaveCount(0);
    await expect(page.locator('.dpgr-branches')).toHaveCount(0);
    await atBothWidths(page, 'g5-9-free');
  });

  test('@alone Giving Free, an HQ admin: no See Giving Pro (today’s owner-only link)', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo, {
      role: 'hq_admin',
      plan: 'free',
      branchesOn: false,
    });
    await page.goto(reports(organisationId));
    await expect(
      page.getByRole('region', { name: 'Reports' }).locator('.dpg-say'),
    ).toHaveText('PDF and Excel reports are part of Giving Pro.');
    await expect(page.locator('.dpgr-docs.dpgr-lock')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'See Giving Pro' }),
    ).toHaveCount(0);
  });

  test('@alone loading, then a failed read with Try again; another organisation is not found', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await person(page, testInfo);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = false;
    const detail = (url: URL) =>
      url.pathname.endsWith(`/v1/me/giving/organisations/${organisationId}`);
    await page.route(detail, async (route) => {
      if (fail) return route.fulfill({ status: 500, body: '{}' });
      await held;
      return route.continue();
    });
    await page.goto(reports(organisationId));
    await expect(
      page.locator('.dpgr').getByText('Loading your organisation'),
    ).toBeAttached();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Reports' }),
    ).toBeVisible();
    await atBothWidths(page, 'g5-10-loading');
    release();
    await expect(papers(page)).toHaveCount(4);

    fail = true;
    await page.goto(reports(organisationId));
    await expect(
      page.locator('.dpgr-failed').getByText('Your organisation didn’t load.'),
    ).toBeVisible();
    await atBothWidths(page, 'g5-11-error');
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(papers(page)).toHaveCount(4);

    await page.unroute(detail);
    await page.goto(reports('00000000-0000-7000-8000-000000000009'));
    await expect(
      page.getByRole('heading', { name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(page.locator('.dpgr-docs')).toHaveCount(0);
  });
});
