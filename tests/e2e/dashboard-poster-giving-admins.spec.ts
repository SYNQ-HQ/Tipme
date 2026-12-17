import { expect, test } from '@playwright/test';
import {
  atBothWidths,
  openRow,
  personAt,
  PHONE,
  seedPerson,
} from './giving-poster-lists';
import { posterOn } from './poster-preview';

// The poster Admins behind the dashboard_poster switch (the Giving board's G18, approved 15 Dec
// 2026): the body of the Admins row under the Giving home's "Set up.", on the base scene. The people
// show names only, never an email. "Can withdraw" shows only to the owner, on HQ admin rows. The
// reads, the roles the plan allows, removing after a confirm step, the invitation link, the switch
// and every refusal (the admin limit among them) are today's (useGivingAdmins, useCanWithdraw). The
// switch-off proof is in dashboard-poster-giving-profile.spec.ts. Photos for the PR when
// GIVING_POSTER_SCREENS names a folder.
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#admins-panel .dpglist';

test.beforeEach(async ({ context }) => {
  await posterOn(context);
});

test('G18 Giving Pro owner: names only, Can withdraw on HQ rows, remove after a confirm, a link made, a lapse paused', async ({
  page,
}, testInfo) => {
  const { organisationId, branches } = await personAt(page, testInfo, {
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'north', name: 'North branch', city: 'Lagos' }],
  });
  const emails = [
    await seedPerson(organisationId, { name: 'Ada Obi', role: 'hq_admin' }),
    await seedPerson(organisationId, {
      name: 'Tunde Bello',
      role: 'branch_admin',
      branchId: branches['north'],
    }),
    await seedPerson(organisationId, { name: 'Kemi Ade', role: 'finance' }),
  ];
  await page.reload();
  const panel = await openRow(page, 'Admins', 'admins');
  await expect(panel.locator('.dpglist.dpgadm')).toBeVisible();
  await expect(panel.locator('.dpglist-p em')).toHaveText(
    'Each joins with their own account.',
  );
  const people = panel.getByTestId('giving-admin');
  await expect(people).toHaveCount(4);
  await expect(people.filter({ hasText: 'Ada Obi' })).toContainText('HQ admin');
  await expect(people.filter({ hasText: 'Tunde Bello' })).toContainText(
    'at North branch',
  );
  // Names only: no one's email is on the list.
  for (const email of emails) await expect(panel).not.toContainText(email);
  // Can withdraw: the owner sees it on the HQ admin's row only.
  const can = panel.getByTestId('giving-admin-can-withdraw');
  await expect(can).toHaveCount(1);
  const ada = people.filter({ hasText: 'Ada Obi' });
  await expect(ada.getByTestId('giving-admin-can-withdraw')).toHaveCount(1);
  const toggle = ada.getByRole('switch');
  const was = await toggle.isChecked();
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: !was });
  await atBothWidths(page, 'g18-pro', 'admins', BODY);

  // Remove: the red slip opens on its Yes and keeps Tab inside; Escape hands focus back to Remove.
  const remove = panel.getByRole('button', { name: 'Remove Kemi Ade' });
  await remove.click();
  const sure = panel.getByRole('group', { name: 'Remove Kemi Ade' });
  await expect(sure).toContainText(
    'Remove Kemi Ade? They lose access to this organisation at once.',
  );
  const yes = sure.getByRole('button', { name: 'Yes, remove' });
  await expect(yes).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sure.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(yes).toBeFocused();
  await atBothWidths(page, 'g18-remove', 'admins', BODY);
  await page.keyboard.press('Escape');
  await expect(sure).toHaveCount(0);
  await expect(remove).toBeFocused();
  await remove.click();
  await sure.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(people).toHaveCount(3);

  // A one-time link: today's link box, and the open invitation "By link".
  const form = panel.getByRole('form', { name: 'Invite someone' });
  await form.getByLabel('Role').selectOption('finance');
  await expect(form).toContainText(
    'Gifts, reports and exports. Changes no setup.',
  );
  await form.getByRole('radio', { name: 'By link' }).check();
  await form.getByRole('button', { name: 'Make invitation link' }).click();
  const box = panel.getByTestId('giving-invitation-link');
  await expect(box.getByRole('textbox')).toHaveValue(
    /\/dashboard\/giving#join=[A-Z2-7]{16}$/,
  );
  await expect(
    panel.getByRole('region', { name: 'Invitations' }),
  ).toContainText('By link');
  await atBothWidths(page, 'g18-link', 'admins', BODY);

  // A lapse paused a seat: its paused line.
  await seedPerson(organisationId, {
    name: 'Bola Eze',
    role: 'hq_admin',
    paused: true,
  });
  await page.reload();
  const again = await openRow(page, 'Admins', 'admins');
  const paused = again.locator(
    '[data-testid="giving-admin"][data-paused="true"]',
  );
  await expect(paused).toContainText(
    'HQ admin · Paused: no access until Giving Pro is renewed.',
  );
  await atBothWidths(page, 'g18-paused', 'admins', BODY);
});

test('G18 Giving Free: the Free limit said, and today’s refusal once it is reached', async ({
  page,
}, testInfo) => {
  const { organisationId } = await personAt(page, testInfo);
  const email = await seedPerson(organisationId, {
    name: 'Ada Obi',
    role: 'hq_admin',
  });
  await page.reload();
  const panel = await openRow(page, 'Admins', 'admins');
  await expect(panel.locator('.dpglist-p')).toHaveText(
    'Free has the owner and 1 admin. Giving Pro adds more admins, branch admins, and Finance and Viewer roles.',
  );
  await expect(panel.locator('.dpglist-p em')).toHaveText('Giving Pro');
  await expect(panel).not.toContainText(email);
  await atBothWidths(page, 'g18-free', 'admins', BODY);

  const form = panel.getByRole('form', { name: 'Invite someone' });
  await form.getByLabel('Their email').fill('new.person@example.com');
  await form.getByRole('button', { name: 'Send invitation' }).click();
  await expect(form.getByRole('alert')).toHaveText(
    'Your organisation has all the admins its plan allows. Remove one, or withdraw an invitation, first.',
  );
  await atBothWidths(page, 'g18-limit', 'admins', BODY);
});
