import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { setPosterSwitch } from './poster-switch';
import {
  atBothWidths,
  openRow,
  personAt,
  PHONE,
  setupBand,
} from './giving-poster-lists';

// The poster Profile behind the dashboard_poster switch (the Giving board's G15, approved 15 Dec
// 2026): the body of the Profile row under the Giving home's "Set up.", on the base scene. The
// uploads (their type and size checks, the logo's positioning step, the cover's frames), the save,
// who may rename and the rename lock once verified are today's (useGivingImage, useGivingProfile).
// This file also proves the switch off leaves today's Profile, Categories, Branches and Admins
// sections exactly as they are. Photos for the PR when GIVING_POSTER_SCREENS names a folder.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. Serial in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

type MakeImage = (options: {
  create: {
    width: number;
    height: number;
    channels: 3;
    background: { r: number; g: number; b: number };
  };
}) => { png(): { toBuffer(): Promise<Buffer> } };
const sharp = createRequire(resolve('apps/api/package.json'))(
  'sharp',
) as MakeImage;

/** A made-up square logo, generated (never a photo of a person). */
const logo = () =>
  sharp({
    create: {
      width: 600,
      height: 600,
      channels: 3,
      background: { r: 122, g: 50, b: 249 },
    },
  })
    .png()
    .toBuffer();

const BODY = '#profile-panel .dpglist';

test("@alone with the switch off, Profile, Categories, Branches and Admins are today's sections", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await personAt(page, testInfo, {
    status: 'pending',
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja', city: 'Lagos' }],
  });
  const region = (name: string) =>
    page.getByRole('region', { name, exact: true });
  // Today's markup, each section as it was: none of the poster's.
  await expect(
    region('Profile').locator('.business-details.giving-profile'),
  ).toBeVisible();
  await expect(region('Profile').getByLabel('Organisation name')).toHaveValue(
    'Grace Assembly',
  );
  await expect(
    region('Categories').locator(
      '.business-locations.giving-categories-section',
    ),
  ).toBeVisible();
  await expect(region('Categories').getByTestId('giving-category')).toHaveCount(
    6,
  );
  await expect(region('Branches').locator('.business-locations')).toBeVisible();
  await expect(region('Branches').getByTestId('giving-branch')).toHaveText(
    /Ikeja/,
  );
  await expect(region('Admins').locator('.business-managers')).toBeVisible();
  await expect(region('Admins').getByTestId('giving-admin')).toHaveCount(1);
  await expect(page.locator('.dpglist')).toHaveCount(0);
  await expect(setupBand(page)).toHaveCount(0);
});

test('@alone G15 owner, not verified: rename, a field marked, saved, and the logo positioned', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  const { slug } = await personAt(page, testInfo, { status: 'pending' });
  const panel = await openRow(page, 'Profile', 'profile');
  await expect(panel.locator('.dpglist.dpgprof')).toBeVisible();
  // The poster body, not today's section, in the row.
  await expect(panel.locator('.business-details')).toHaveCount(0);
  const form = panel.getByRole('form', { name: 'Profile' });
  await expect(form.getByLabel('Organisation name')).toHaveValue(
    'Grace Assembly',
  );
  await expect(form.getByLabel('Address on TipMe')).toHaveValue(slug);
  await expect(form.getByLabel('Address on TipMe')).toHaveAccessibleDescription(
    new RegExp(`/give/${slug}\\. You can change it until TipMe has verified`),
  );
  await expect(form.getByLabel('Type of organisation')).toHaveValue('church');

  // Saved: today's save and its line.
  await form.getByLabel('About (optional)').fill('A made-up line about us.');
  await form.getByRole('button', { name: 'Save profile' }).click();
  await expect(form.getByRole('status')).toHaveText('Saved.');
  await atBothWidths(page, 'g15-owner', 'profile', BODY);

  // A field marked: the API's refusal, on the field it names.
  await form.getByLabel('Address on TipMe').fill('Ex');
  await form.getByRole('button', { name: 'Save profile' }).click();
  const address = form.getByLabel('Address on TipMe');
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(
    form.getByText(
      'Use 3 to 40 lower-case letters, numbers and hyphens inside.',
    ),
  ).toBeVisible();
  await atBothWidths(page, 'g15-err', 'profile', BODY);
  await address.fill(slug);

  // Positioning the logo: today's picker, its step, Cancel leaves the logo as it was.
  const chooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Choose a logo' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: await logo(),
  });
  const crop = panel.getByRole('group', { name: 'Position your logo' });
  await expect(crop).toBeVisible();
  await expect(crop.getByLabel('Zoom', { exact: true })).toBeVisible();
  await atBothWidths(page, 'g15-crop', 'profile', BODY);
  await crop.getByRole('button', { name: 'Cancel' }).click();
  await expect(crop).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Choose a logo' }),
  ).toBeVisible();
});

test('@alone G15 verified: the name and address are locked, with today’s words why', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  const { slug } = await personAt(page, testInfo, { status: 'verified' });
  const panel = await openRow(page, 'Profile', 'profile');
  await expect(panel.getByTestId('giving-name')).toHaveText('Grace Assembly');
  await expect(panel.getByTestId('giving-slug')).toHaveText(
    new RegExp(
      `^Your organisation’s name was checked by TipMe\\. To change it, contact TipMe\\. Your address is .*/give/${slug}\\. It can’t change now that the organisation is verified, because printed codes use it\\.$`,
    ),
  );
  await expect(panel.getByLabel('Organisation name')).toHaveCount(0);
  await expect(panel.getByLabel('Address on TipMe')).toHaveCount(0);
  await expect(panel.getByLabel('Contact name')).toHaveValue('Church Office');
  await atBothWidths(page, 'g15-locked', 'profile', BODY);
});

test('@alone G15 HQ admin, not verified: only the owner renames', async ({
  page,
}, testInfo) => {
  await setPosterSwitch(true);
  await personAt(page, testInfo, { role: 'hq_admin', status: 'pending' });
  const panel = await openRow(page, 'Profile', 'profile');
  await expect(panel.getByTestId('giving-slug')).toHaveText(
    'Only the owner can change the name, address and type.',
  );
  await expect(panel.getByLabel('Organisation name')).toHaveCount(0);
  await expect(panel.getByLabel('About (optional)')).toBeVisible();
  await atBothWidths(page, 'g15-hq', 'profile', BODY);
});
