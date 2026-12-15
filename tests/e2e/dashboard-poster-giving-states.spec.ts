import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import { seedOrganisation } from './giving-fixtures';
import { setPosterSwitch } from './poster-switch';
import {
  atBothWidths,
  ownerAt,
  PHONE,
  quietEvents,
  seedInvitation,
} from './giving-poster-forms';

// The poster Giving home's empty, error and join states behind the dashboard_poster switch (the
// Giving board's G22, approved 15 Dec 2026, with the giant "Give." on the empty screen): "Give." on
// the ink for nobody's organisation; the calm base scene (light and dark) for the invitation, an
// organisation that didn't load, and the dashboard's shared 404 ("Lost."). The reads, the
// invitation's Accept and Decline, and Try again are today's (useGivingPage, useJoinInvitation).
// This file also proves the switch off leaves today's page as it is. Photos for the PR when
// GIVING_POSTER_SCREENS names a folder. No payment request is made.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. Serial in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const frame = (page: Page) => page.locator('main.dps');

/** A signed-in person who runs no organisation, with an open invitation to Grace Assembly. */
async function invitee(page: Page, testInfo: Parameters<typeof ownerAt>[1]) {
  await quietEvents(page);
  await signUpRecipient(page, testInfo, { live: false });
  const { organisationId, ownerId } = await seedOrganisation({});
  const code = await seedInvitation(organisationId, ownerId);
  return { organisationId, code };
}

test("@alone with the switch off, Giving's empty and join states are today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  const { code } = await invitee(page, testInfo);
  await page.goto(`/dashboard/giving#join=${code}`);
  // Today's join slip and today's empty slip under it; none of the poster's.
  const slip = page.locator('.tm-slip').filter({
    hasText: 'You’ve been invited to help run an organisation on TipMe Giving.',
  });
  await expect(slip.getByRole('button', { name: 'Accept' })).toBeVisible();
  await expect(
    page
      .locator('.tm-empty-slip')
      .getByText('You don’t run an organisation on TipMe Giving.'),
  ).toBeVisible();
  await expect(page.locator('.dpg')).toHaveCount(0);
  await slip.getByRole('button', { name: 'Decline' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Invitation declined.' }),
  ).toBeVisible();
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone nobody’s organisation: "Give." on the ink, and the way to register one', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo, { live: false });
    await page.goto('/dashboard/giving');
    const head = page.locator('.dpg-hd');
    await expect(
      head.getByRole('heading', {
        level: 1,
        name: 'You don’t run an organisation on TipMe Giving.',
      }),
    ).toBeVisible();
    await expect(head.getByTestId('giving-word')).toHaveText('Give.');
    await expect(head.locator('.dpg-say em')).toHaveText('set up here');
    await expect(
      head.getByRole('link', { name: 'Register an organisation' }),
    ).toHaveAttribute('href', '/dashboard/giving/register');
    await expect(frame(page)).toHaveAttribute('data-scene', 'ink');
    await atBothWidths(page, 'g22-1-none', '.dpg-hd');
  });

  test('@alone an invitation on the base scene: Accept joins, and the organisation opens', async ({
    page,
  }, testInfo) => {
    const { code } = await invitee(page, testInfo);
    await page.goto(`/dashboard/giving#join=${code}`);
    const join = page.getByTestId('giving-join');
    await expect(join).toContainText(
      'You’ve been invited to help run an organisation on TipMe Giving.',
    );
    // The base scene: the frame drops the ink while the slip is all there is.
    await expect(frame(page)).not.toHaveAttribute('data-scene', /.+/);
    await atBothWidths(page, 'g22-2-join', '.dpgstate', {
      themes: ['light', 'dark'],
    });
    await join.getByRole('button', { name: 'Accept' }).click();
    await expect(join.getByRole('status')).toHaveText(
      'You’ve joined. It’s now in your account menu.',
    );
    // The organisation joined opens, on the ink, the line kept above it.
    await expect(page.locator('.dpg-orgname')).toContainText('Grace Assembly');
    await expect(frame(page)).toHaveAttribute('data-scene', 'ink');
    await atBothWidths(page, 'g22-3-joined', '.dpgstate-join');
  });

  test('@alone an invitation declined, and one that was used or withdrawn', async ({
    page,
  }, testInfo) => {
    const { code } = await invitee(page, testInfo);
    await page.goto(`/dashboard/giving#join=${code}`);
    let join = page.getByTestId('giving-join');
    await join.getByRole('button', { name: 'Decline' }).click();
    await expect(join.getByRole('status')).toHaveText('Invitation declined.');
    await expect(join.getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'g22-4-declined', '.dpgstate');

    // The same code again: already answered.
    await page.goto('/dashboard');
    await page.goto(`/dashboard/giving#join=${code}`);
    join = page.getByTestId('giving-join');
    await join.getByRole('button', { name: 'Accept' }).click();
    await expect(join.getByRole('alert')).toHaveText(
      'This invitation link has been used, withdrawn or has expired. Ask for a new one.',
    );
    await atBothWidths(page, 'g22-5-invalid', '.dpgstate');
  });

  test('@alone an invitation answered offline keeps Accept and Decline to try again', async ({
    page,
  }, testInfo) => {
    const { code } = await invitee(page, testInfo);
    await page.route('**/v1/me/giving/invitations/accept', (route) =>
      route.abort('internetdisconnected'),
    );
    await page.goto(`/dashboard/giving#join=${code}`);
    const join = page.getByTestId('giving-join');
    await join.getByRole('button', { name: 'Accept' }).click();
    await expect(join.getByRole('alert')).toHaveText(
      'We couldn’t reach TipMe. Check your connection and try again.',
    );
    await expect(join.getByRole('button', { name: 'Accept' })).toBeEnabled();
    await atBothWidths(page, 'g22-6-offline', '.dpgstate');
  });

  test('@alone the organisation didn’t load, still didn’t, then did', async ({
    page,
  }, testInfo) => {
    let fail = true;
    const { organisationId } = await ownerAt(page, testInfo, {}, false);
    await page.route(
      `**/v1/me/giving/organisations/${organisationId}`,
      (route) =>
        fail ? route.fulfill({ status: 500, body: '{}' }) : route.continue(),
    );
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    const failed = page.locator('.dpgstate-failed');
    await expect(failed.getByRole('alert')).toContainText(
      'Your organisation didn’t load.',
    );
    await expect(failed).toContainText('This is usually brief.');
    await expect(
      page.getByRole('link', { name: 'Back to Giving' }),
    ).toHaveAttribute('href', '/dashboard/giving');
    await expect(frame(page)).not.toHaveAttribute('data-scene', /.+/);
    await atBothWidths(page, 'g22-7-failed', '.dpgstate', {
      themes: ['light', 'dark'],
    });
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(failed).toContainText(
      'Still not loading. Please try again in a minute.',
    );
    await atBothWidths(page, 'g22-8-still', '.dpgstate');
    fail = false;
    await failed.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.dpg-orgname')).toContainText('Grace Assembly');
    await expect(frame(page)).toHaveAttribute('data-scene', 'ink');
  });

  test('@alone another organisation’s address is the dashboard’s 404, "Lost."', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, {}, false);
    await page.goto(`/dashboard/giving?org=${randomUUID()}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'We can’t find that page.' }),
    ).toBeVisible();
    await expect(page.locator('.dpl-word')).toHaveText('Lost.');
    await expect(frame(page)).not.toHaveAttribute('data-scene', /.+/);
    await atBothWidths(page, 'g22-9-notfound', '.dpl', {
      themes: ['light', 'dark'],
    });
  });

  test('@alone loading: "Total given" and the ₦ alone on the ink', async ({
    page,
  }, testInfo) => {
    await quietEvents(page);
    await signUpRecipient(page, testInfo, { live: false });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/v1/me/giving-roles', async (route) => {
      await held;
      return route.continue();
    });
    await page.goto('/dashboard/giving');
    const head = page.locator('.dpg-hd');
    await expect(
      head.getByRole('heading', { level: 1, name: 'Total given' }),
    ).toBeVisible();
    await expect(head.getByRole('status')).toHaveText(
      'Loading your organisation',
    );
    await expect(frame(page)).toHaveAttribute('data-scene', 'ink');
    await atBothWidths(page, 'g22-10-loading', '.dpg-hd');
    release();
    await expect(head.getByTestId('giving-word')).toHaveText('Give.');
  });
});
