import { expect, test, type Page } from '@playwright/test';
import { atBothWidths, openRow, personAt, PHONE } from './giving-poster-lists';
import { posterOn } from './poster-preview';

// The poster Branches behind the dashboard_poster switch (the Giving board's G17, approved 15 Dec
// 2026): the body of the Branches row under the Giving home's "Set up.", on the base scene. The
// Pro-only read, turning them on or off, adding, renaming, closing after a confirm, every refusal
// and the done lines ("{name} added.", "{name} closed.", "Saved.") are today's (useGivingBranches,
// useBranchRow). The switch-off proof is in dashboard-poster-giving-profile.spec.ts. Photos for the
// PR when GIVING_POSTER_SCREENS names a folder.
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#branches-panel .dpglist';

test.beforeEach(async ({ context }) => {
  await posterOn(context);
});

/** Today's line under the Add form (the section's one line), by its words. */
const addLine = (page: Page) =>
  page.locator('#branches-panel form[aria-labelledby] .dpglist-send p');

test('G17 branches on: the list, the close confirm, a name missing, added, saved, then off', async ({
  page,
}, testInfo) => {
  const { slug } = await personAt(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [
      { slug: 'north', name: 'North branch', city: 'Lagos' },
      { slug: 'central', name: 'Central branch', city: 'Abuja' },
      { slug: 'west', name: 'West branch', city: 'Ibadan', closed: true },
    ],
  });
  const panel = await openRow(page, 'Branches', 'branches');
  await expect(panel.locator('.dpglist.dpgbr')).toBeVisible();
  await expect(panel.locator('.dpglist-p em')).toHaveText(
    'its own page and code',
  );
  await expect(
    panel.getByRole('button', { name: 'Turn branches off' }),
  ).toBeVisible();
  const rows = panel.getByTestId('giving-branch');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('small')).toHaveText(
    new RegExp(`^Lagos · .*/give/${slug}/north$`),
  );
  await expect(rows.nth(2).locator('small')).toHaveText('Ibadan · Closed');
  await expect(rows.nth(2).getByRole('button')).toHaveCount(0);
  await atBothWidths(page, 'g17-on', 'branches', BODY);

  // Close: the red slip opens on its Yes, keeps Tab inside; Escape hands focus back to Close.
  const close = panel.getByRole('button', { name: 'Close Central branch' });
  await close.click();
  const sure = panel.getByRole('group', { name: 'Close Central branch' });
  await expect(sure).toContainText(
    'Close Central branch? Its page and codes then lead to the organisation’s page. This can’t be undone.',
  );
  const yes = sure.getByRole('button', { name: 'Yes, close it' });
  await expect(yes).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sure.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(yes).toBeFocused();
  await atBothWidths(page, 'g17-close', 'branches', BODY);
  await page.keyboard.press('Escape');
  await expect(sure).toHaveCount(0);
  await expect(close).toBeFocused();
  await close.click();
  await sure.getByRole('button', { name: 'Yes, close it' }).click();
  await expect(rows.nth(1).locator('small')).toHaveText('Abuja · Closed');
  await expect(rows.nth(1).getByRole('status')).toHaveText(
    'Central branch closed.',
  );

  // Rename: today's save and its "Saved."
  await panel.getByRole('button', { name: 'Edit North branch' }).click();
  const edit = panel.getByRole('form', { name: 'Edit North branch' });
  await expect(edit.getByLabel('Address')).toHaveCount(0);
  await edit.getByLabel('City').fill('Ikeja');
  await edit.getByRole('button', { name: 'Save branch' }).click();
  await expect(edit).toHaveCount(0);
  await expect(rows.nth(0).getByRole('status')).toHaveText('Saved.');
  await expect(
    panel.getByRole('button', { name: 'Edit North branch' }),
  ).toBeFocused();

  // Add: a name missing, then added.
  const add = panel.getByRole('form', { name: 'Add a branch' });
  await add.getByRole('button', { name: 'Add branch' }).click();
  await expect(add.getByLabel('Branch name')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(
    add.getByText('Enter a name, up to 60 characters.'),
  ).toBeVisible();
  await atBothWidths(page, 'g17-adderr', 'branches', BODY);
  await add.getByLabel('Branch name').fill('South branch');
  await expect(add.getByLabel('Address')).toHaveValue('south-branch');
  await add.getByLabel('City').fill('Ibadan');
  await add.getByRole('button', { name: 'Add branch' }).click();
  await expect(addLine(page)).toHaveText('South branch added.');
  await expect(rows).toHaveCount(4);

  // Off: today's switch; branches stay.
  await panel.getByRole('button', { name: 'Turn branches off' }).click();
  await expect(
    panel.getByRole('button', { name: 'Turn branches on' }),
  ).toBeVisible();
  await expect(panel.locator('.dpglist-p em')).toHaveText('one page');
  await expect(rows).toHaveCount(4);
  await atBothWidths(page, 'g17-off', 'branches', BODY);
});

test('G17 no branches yet', async ({ page }, testInfo) => {
  await personAt(page, testInfo, { plan: 'pro' });
  const panel = await openRow(page, 'Branches', 'branches');
  await expect(panel.locator('.dpglist-empty')).toHaveText('No branches yet.');
  await expect(
    panel.getByRole('button', { name: 'Turn branches on' }),
  ).toBeVisible();
  await atBothWidths(page, 'g17-empty', 'branches', BODY);
});

test('G17 Giving Free: locked, part of Giving Pro', async ({
  page,
}, testInfo) => {
  await personAt(page, testInfo);
  const panel = await openRow(page, 'Branches', 'branches');
  await expect(panel.locator('.dpglist-p')).toHaveText(
    'Branches are part of Giving Pro. Each branch gets its own giving page, QR code and branch admins.',
  );
  await expect(panel.locator('.dpglist-p em')).toHaveText('Giving Pro');
  await expect(panel.getByRole('button')).toHaveCount(0);
  await expect(panel.getByRole('form')).toHaveCount(0);
  await atBothWidths(page, 'g17-free', 'branches', BODY);
});
