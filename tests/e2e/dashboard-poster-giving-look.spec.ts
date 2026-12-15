import { expect, test } from '@playwright/test';
import { sql } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { atBothWidths, openRow, ownerAt, PHONE } from './giving-poster-forms';

// The poster Look behind the dashboard_poster switch (the Giving board's G20, approved 15 Dec 2026):
// the body of the Look row under the Giving home's "Set up.", on the base scene: the styles as
// cards, the accent, Save look, and the live preview of the giving page in a phone frame. The
// stored look, the plan lock (Classic only on Free) and the save are today's (useGivingLook,
// LookPreview). This file also proves the switch off leaves today's Look section as it is. Photos
// for the PR when GIVING_POSTER_SCREENS names a folder.
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. Serial in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#look-panel .dpglook';

test("@alone with the switch off, Look is today's section", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await ownerAt(page, testInfo, { plan: 'pro' });
  const look = page.getByRole('region', { name: 'Look', exact: true });
  await expect(look.locator('.giving-look')).toBeVisible();
  await expect(look.getByTestId('giving-look-preview')).toHaveAttribute(
    'data-look',
    'classic',
  );
  await expect(look.getByLabel('Accent colour')).toBeEnabled();
  await expect(page.locator('.dpglook')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone Giving Pro: pick a style, the preview follows, Save look stores it', async ({
    page,
  }, testInfo) => {
    const { organisationId } = await ownerAt(page, testInfo, { plan: 'pro' });
    const panel = await openRow(page, 'Look', 'look');
    const body = panel.locator('.dpglook');
    const preview = body.getByTestId('giving-look-preview');
    await expect(preview).toHaveAttribute('data-look', 'classic');
    // The preview is the giving page itself, in the phone frame: hidden from screen readers.
    await expect(preview).toHaveAttribute('aria-hidden', 'true');
    await expect(preview.locator('.giving-header__name')).toHaveText(
      'Grace Assembly',
    );
    const save = body.getByRole('button', { name: 'Save look' });
    // Nothing to save until the choice changes (today's).
    await expect(save).toBeDisabled();
    await atBothWidths(page, 'g20-1-pro', BODY, {
      target: page.locator('section#look'),
    });
    await body.getByRole('radio', { name: 'Journal' }).check();
    await expect(preview).toHaveAttribute('data-look', 'journal');
    await body.getByLabel('Accent colour').selectOption({ label: 'Violet' });
    await save.click();
    await expect(body.getByRole('status')).toHaveText('Saved.');
    const [row] = await sql<{ studio_style: string; studio_accent: string }>(
      `SELECT studio_style, studio_accent FROM giving_organisations WHERE id = $1`,
      [organisationId],
    );
    expect(row?.studio_style).toBe('journal');
    expect(row?.studio_accent).toBe('violet');
  });

  test('@alone Giving Free: Classic only, the other styles and the accent locked', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, { plan: 'free' });
    const panel = await openRow(page, 'Look', 'look');
    const body = panel.locator('.dpglook');
    await expect(
      body.getByText('The other styles and accents are part of Giving Pro.'),
    ).toBeVisible();
    await expect(body.getByRole('radio', { name: 'Classic' })).toBeChecked();
    await expect(body.getByRole('radio', { name: 'Journal' })).toBeDisabled();
    await expect(body.getByLabel('Accent colour')).toBeDisabled();
    await expect(
      body.getByRole('button', { name: 'Save look' }),
    ).toBeDisabled();
    await atBothWidths(page, 'g20-2-free', BODY, {
      target: page.locator('section#look'),
    });
  });

  test('@alone not verified yet: today’s line, with the way to where the owner stands', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, { status: 'pending', plan: 'pro' });
    const panel = await openRow(page, 'Look', 'look');
    const waits = panel.getByTestId('giving-waits');
    await expect(waits).toContainText(
      'Grace Assembly isn’t taking gifts yet. Your giving page opens to givers once TipMe has verified it.',
    );
    await expect(waits.getByRole('link')).toHaveAttribute(
      'href',
      '#verification',
    );
    await atBothWidths(page, 'g20-3-pending', BODY, {
      target: page.locator('section#look'),
    });
  });
});
