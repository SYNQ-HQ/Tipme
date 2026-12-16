import { expect, test, type Locator, type Page } from '@playwright/test';
import { DEFAULT_CATEGORIES } from './giving-fixtures';
import { sql } from './ops-helpers';
import { atBothWidths, openRow, personAt, PHONE } from './giving-poster-lists';
import { posterOn } from './poster-preview';

// The poster Categories behind the dashboard_poster switch (the Giving board's G16, approved 15 Dec
// 2026): the body of the Categories row under the Giving home's "Set up.", on the base scene. The
// reads, who may change which row, the row menu's five items (Up, Down, Hide/Show, Archive,
// Delete), the confirm step, where focus goes, the Free limit and every refusal are today's
// (useGivingCategories, useCategoryRow, useAddCategory). The switch-off proof is in
// dashboard-poster-giving-profile.spec.ts. Photos for the PR when GIVING_POSTER_SCREENS names one.
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#categories-panel .dpglist';
const NORTH = { slug: 'north', name: 'North branch', city: 'Lagos' };

/** Each row's name, in order. */
const names = (panel: Locator) =>
  panel.getByTestId('giving-category').locator('.dpglist-txt b');

/** A row's More menu, open. */
async function openMenu(panel: Locator, name: string) {
  const more = panel.getByRole('button', { name: `More for ${name}` });
  await more.click();
  const menu = panel.getByRole('menu', { name: `More for ${name}` });
  await expect(menu).toBeVisible();
  return { more, menu };
}

/** Focus stays inside a confirm: Tab from its last key comes back to its first. */
async function tabStaysIn(page: Page, group: Locator) {
  const yes = group.getByRole('button').first();
  await expect(yes).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(group.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(yes).toBeFocused();
}

test.beforeEach(async ({ context }) => {
  await posterOn(context);
});

test('G16 owner on Giving Pro: the list, its menu, editing, archive and delete confirms, a name missing', async ({
  page,
}, testInfo) => {
  const { organisationId } = await personAt(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [NORTH],
    categories: [
      ...DEFAULT_CATEGORIES.slice(0, 3),
      { ...DEFAULT_CATEGORIES[3], hidden: true },
      { ...DEFAULT_CATEGORIES[4], branch: 'north' },
      DEFAULT_CATEGORIES[5],
      { slug: 'harvest', name: 'Harvest', icon: 'leaf' },
    ],
  });
  await sql(
    `UPDATE giving_categories SET archived_at = now()
      WHERE organisation_id = $1 AND slug = 'harvest'`,
    [organisationId],
  );
  await page.reload();
  const panel = await openRow(page, 'Categories', 'categories');
  await expect(panel.locator('.dpglist.dpgcat')).toBeVisible();
  await expect(panel.locator('.giving-categories-section')).toHaveCount(0);
  await expect(panel.locator('.dpglist-p em')).toHaveText('Givers choose one');
  await expect(panel.getByTestId('giving-category-count')).toHaveText(
    '5 showing.',
  );
  await expect(names(panel)).toHaveText([
    'Tithe',
    'Offering',
    'Thanksgiving',
    'Building Project',
    'Welfare',
    'Other',
    'Harvest',
  ]);
  const rows = panel.getByTestId('giving-category');
  await expect(rows.nth(0).locator('small')).toHaveText('/tithe');
  await expect(rows.nth(3).locator('small')).toHaveText('Hidden');
  await expect(rows.nth(4).locator('small')).toHaveText('Only at North branch');
  // Archived: no menu, one Delete.
  await expect(
    panel.getByRole('button', { name: 'Delete Harvest' }),
  ).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'More for Harvest' }),
  ).toHaveCount(0);
  await atBothWidths(page, 'g16-pro', 'categories', BODY);

  // The menu: today's five items; Escape closes it and focus goes back to More.
  const { more, menu } = await openMenu(panel, 'Offering');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Up',
    'Down',
    'Hide',
    'Archive',
    'Delete',
  ]);
  await expect(menu.getByRole('menuitem', { name: 'Up' })).toBeFocused();
  await atBothWidths(page, 'g16-menu', 'categories', BODY);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();

  // Editing: Name and Icon; no Address, as the organisation is verified.
  await panel.getByRole('button', { name: 'Edit Tithe' }).click();
  const edit = panel.getByRole('form', { name: 'Edit Tithe' });
  await expect(edit.getByLabel('Name')).toHaveValue('Tithe');
  await expect(edit.getByLabel('Icon')).toHaveValue('coins');
  await expect(edit.getByLabel('Address')).toHaveCount(0);
  await atBothWidths(page, 'g16-edit', 'categories', BODY);
  await edit.getByLabel('Name').fill('Tithes');
  await edit.getByRole('button', { name: 'Save category' }).click();
  await expect(edit).toHaveCount(0);
  await expect(names(panel).first()).toHaveText('Tithes');
  await expect(rows.nth(0).getByRole('status')).toHaveText('Saved.');
  // Focus goes back to the row's Edit once its form has gone.
  await expect(
    panel.getByRole('button', { name: 'Edit Tithes' }),
  ).toBeFocused();

  // Archive: the unsure slip opens on Yes, keeps Tab inside, and Escape is its Cancel.
  const thanks = await openMenu(panel, 'Thanksgiving');
  await thanks.menu.getByRole('menuitem', { name: 'Archive' }).click();
  const archive = panel.getByRole('group', { name: 'Archive Thanksgiving' });
  await expect(archive).toContainText(
    'Archive Thanksgiving? Givers stop seeing it. Its gifts stay in your records, and it can’t be brought back.',
  );
  await tabStaysIn(page, archive);
  await atBothWidths(page, 'g16-archive', 'categories', BODY);
  await page.keyboard.press('Escape');
  await expect(archive).toHaveCount(0);
  await expect(thanks.more).toBeFocused();

  // Delete: the red slip; Cancel hands focus back to More.
  const other = await openMenu(panel, 'Other');
  await other.menu.getByRole('menuitem', { name: 'Delete' }).click();
  const remove = panel.getByRole('group', { name: 'Delete Other' });
  await expect(remove).toContainText(
    'Delete Other? This can’t be undone. A category with gifts can’t be deleted: archive it instead.',
  );
  await atBothWidths(page, 'g16-delete', 'categories', BODY);
  await remove.getByRole('button', { name: 'Cancel' }).click();
  await expect(remove).toHaveCount(0);
  await expect(other.more).toBeFocused();

  // Add: a name missing is today's refusal, on the field; Shows lists the open branch.
  const add = panel.getByRole('form', { name: 'Add a category' });
  await expect(add.getByLabel('Shows')).toBeVisible();
  await expect(add.getByLabel('Shows').locator('option')).toHaveText([
    'Everywhere',
    'Only at North branch',
  ]);
  await add.getByRole('button', { name: 'Add category' }).click();
  await expect(add.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await expect(
    add.getByText('Enter a name, up to 40 characters.'),
  ).toBeVisible();
  await atBothWidths(page, 'g16-adderr', 'categories', BODY);
});

test('G16 Giving Free, not verified: the limit on a 7th, and Address while editing', async ({
  page,
}, testInfo) => {
  await personAt(page, testInfo, { status: 'pending' });
  const panel = await openRow(page, 'Categories', 'categories');
  await expect(panel.getByTestId('giving-category-count')).toHaveText(
    '6 of 6 showing on Free.',
  );
  // Not verified yet: the address can still change.
  await panel.getByRole('button', { name: 'Edit Offering' }).click();
  const edit = panel.getByRole('form', { name: 'Edit Offering' });
  await expect(edit.getByLabel('Address')).toHaveValue('offering');
  await edit.getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Edit Offering' }),
  ).toBeFocused();

  const add = panel.getByRole('form', { name: 'Add a category' });
  await add.getByLabel('Name').fill('Youth');
  await expect(add.getByLabel('Address')).toHaveValue('youth');
  // No branches on Free: no Shows.
  await expect(add.getByLabel('Shows')).toHaveCount(0);
  await add.getByRole('button', { name: 'Add category' }).click();
  await expect(add.getByRole('alert')).toHaveText(
    'Free keeps up to 6 categories showing. Hide or archive one first, or upgrade to Giving Pro.',
  );
  await expect(panel.getByTestId('giving-category')).toHaveCount(6);
  await atBothWidths(page, 'g16-free', 'categories', BODY);
});

test('G16 branch admin: the organisation’s categories read only, their branch’s to change', async ({
  page,
}, testInfo) => {
  await personAt(page, testInfo, {
    role: 'branch_admin',
    plan: 'pro',
    branchesOn: true,
    branches: [NORTH],
    categories: [
      ...DEFAULT_CATEGORIES,
      { slug: 'youth', name: 'Youth', icon: 'users', branch: 'north' },
    ],
  });
  const panel = await openRow(page, 'Categories', 'categories');
  await expect(panel.locator('.dpglist-p')).toHaveText(
    'The organisation’s categories show at North branch too. You can add categories that show only at North branch.',
  );
  await expect(panel.getByTestId('giving-category-count')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Edit Tithe' })).toHaveCount(
    0,
  );
  await expect(panel.getByRole('button', { name: 'Edit Youth' })).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'More for Youth' }),
  ).toBeVisible();
  const add = panel.getByRole('form', { name: 'Add a category' });
  await expect(add.getByLabel('Shows')).toHaveCount(0);
  // Today's hint for a branch admin's address (useAddCategory), unchanged.
  await expect(add.getByLabel('Address')).toHaveAccessibleDescription(
    /\/give\/grace-[0-9a-f]{8}\/category$/,
  );
  await atBothWidths(page, 'g16-branch', 'categories', BODY);
});
