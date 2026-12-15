import { expect, test } from '@playwright/test';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { atBothWidths, openRow, ownerAt, PHONE } from './giving-poster-forms';

// The poster Giving page settings behind the dashboard_poster switch (the Giving board's G21,
// approved 15 Dec 2026): the body of its row under the Giving home's "Set up.", a calm form on the
// base scene. The draft, the unreadable-amount check, the minimum (the server's to refuse), the
// weekly email on Pro only and the save are today's (useGivingSettings). This file also proves the
// switch off leaves today's section as it is. Photos for the PR when GIVING_POSTER_SCREENS names a
// folder.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. Serial in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#settings-panel .dpgset';
const NAME = 'Giving page settings';

test("@alone with the switch off, Giving page settings is today's section", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await ownerAt(page, testInfo, { plan: 'pro' });
  const settings = page.getByRole('region', { name: NAME, exact: true });
  await expect(settings.locator('form.giving-settings')).toBeVisible();
  await expect(settings.getByLabel('Quick amount 2')).toHaveValue('5,000');
  await expect(page.locator('.dpgset')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone Giving Pro: change the questions and amounts, and save', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await ownerAt(page, testInfo, {
      plan: 'pro',
      asksPurpose: true,
    });
    const panel = await openRow(page, NAME, 'settings');
    const form = panel.getByRole('form', { name: NAME });
    await expect(
      form.getByRole('checkbox', { name: 'Ask givers for their name' }),
    ).not.toBeChecked();
    await expect(
      form.getByRole('checkbox', { name: 'Ask what an “Other” gift is for' }),
    ).toBeChecked();
    await expect(form.getByLabel('Quick amount 1')).toHaveValue('2,000');
    await expect(
      form.getByText(
        'The three amounts givers can tap, in naira. Each is at least ₦2,000.',
      ),
    ).toBeVisible();
    const weekly = form.getByRole('checkbox', { name: 'Weekly summary email' });
    await expect(weekly).toBeEnabled();
    await weekly.check();
    await form.getByLabel('Quick amount 3').fill('15,000');
    await form.getByRole('button', { name: 'Save settings' }).click();
    await expect(form.getByRole('status')).toHaveText('Saved.');
    const [row] = await sql<{
      quick_picks_minor: string[];
      weekly_summary: boolean;
    }>(
      `SELECT quick_picks_minor, weekly_summary FROM giving_organisations WHERE id = $1`,
      [organisationId],
    );
    expect(row?.quick_picks_minor.map(String)).toEqual([
      '200000',
      '500000',
      '1500000',
    ]);
    expect(row?.weekly_summary).toBe(true);
    await atBothWidths(page, 'g21-1-pro', BODY, {
      target: page.locator('section#settings'),
    });
  });

  test('@alone an amount that isn’t readable, then one under the minimum the server refuses', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, { plan: 'pro' });
    const panel = await openRow(page, NAME, 'settings');
    const form = panel.getByRole('form', { name: NAME });
    const second = form.getByLabel('Quick amount 2');
    await second.fill('five');
    await form.getByRole('button', { name: 'Save settings' }).click();
    await expect(second).toHaveAttribute('aria-invalid', 'true');
    await expect(
      form.getByText('Type an amount in naira, like 5,000.'),
    ).toBeVisible();
    await expect(form.locator('.dpgset-line[role="alert"]')).toHaveText(
      'Check the fields marked above.',
    );
    await atBothWidths(page, 'g21-2-err', BODY, {
      target: page.locator('section#settings'),
    });
    // Readable, but under the minimum: the server's own words.
    await second.fill('1,000');
    await form.getByRole('button', { name: 'Save settings' }).click();
    await expect(form.locator('.dpgset-line[role="alert"]')).toHaveText(
      // The server's own words, unchanged (it writes the ISO code).
      'Each quick amount must be at least NGN 2,000.',
    );
  });

  test('@alone Giving Free: the weekly email is Giving Pro’s, so it is off', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, { plan: 'free' });
    const panel = await openRow(page, NAME, 'settings');
    const weekly = panel.getByRole('checkbox', {
      name: 'Weekly summary email',
    });
    await expect(weekly).toBeDisabled();
    await expect(weekly).not.toBeChecked();
    await atBothWidths(page, 'g21-3-free', BODY, {
      target: page.locator('section#settings'),
    });
  });
});
