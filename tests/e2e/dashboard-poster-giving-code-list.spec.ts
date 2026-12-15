import { expect, test } from '@playwright/test';
import { setPosterSwitch } from './poster-switch';
import { atBothWidths, openRow, ownerAt, PHONE } from './giving-poster-forms';

// The poster Codes behind the dashboard_poster switch (the Giving board's G19, approved 15 Dec
// 2026): the body of the Codes row under the Giving home's "Set up.", on the base scene, the first
// sign on paper beside the list. The codes (only once verified), the signs, Try again, each PNG
// download and every print link are today's (useGivingCodes). This file also proves the switch off
// leaves today's Codes section exactly as it is. Photos for the PR when GIVING_POSTER_SCREENS names
// a folder. (No organisation ever has no codes: its own code is always there, so the board's "No
// codes" state is checked in the unit tests only.)
//
// @alone: the switch changes the dashboard for every account on the lane, so nothing may run beside
// these tests. Serial in one worker: the switch-off test first, then the rest with the switch on.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const BODY = '#codes-panel .dpgqr';

test("@alone with the switch off, Codes is today's section", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await ownerAt(page, testInfo);
  const codes = page.getByRole('region', { name: 'Codes', exact: true });
  // Today's markup: its list, its labelled buttons, no poster body.
  await expect(codes.locator('.business-codes.giving-codes')).toBeVisible();
  await expect(codes.getByTestId('giving-code')).toHaveCount(7);
  await expect(
    codes.getByRole('button', { name: 'Download Grace Assembly code' }),
  ).toHaveClass(/tm-button/);
  await expect(page.locator('.dpgqr')).toHaveCount(0);
  await expect(page.getByTestId('giving-setup')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone verified: the sign on paper, every code with Download and Print, Print every code', async ({
    page,
  }, testInfo) => {
    const { organisationId, slug } = await ownerAt(page, testInfo);
    const panel = await openRow(page, 'Codes', 'codes');
    const body = panel.locator('.dpgqr');
    await expect(body.getByTestId('giving-code')).toHaveCount(7);
    // The first sign, drawn as it prints.
    await expect(
      body.getByRole('img', {
        name: new RegExp(
          `^Code for Grace Assembly: QR code for .*/give/${slug}`,
        ),
      }),
    ).toBeVisible();
    // Icon buttons named with today's words.
    const first = body.getByTestId('giving-code').first();
    await expect(first).toContainText(`/give/${slug}`);
    const download = first.getByRole('button', {
      name: 'Download Grace Assembly code',
    });
    const print = first.getByRole('link', {
      name: 'Print Grace Assembly code',
    });
    await expect(print).toHaveAttribute(
      'href',
      `/dashboard/giving/codes/print?org=${organisationId}&code=%2Fgive%2F${slug}`,
    );
    await expect(
      body.getByRole('link', { name: 'Print every code' }),
    ).toHaveAttribute(
      'href',
      `/dashboard/giving/codes/print?org=${organisationId}`,
    );
    // Today's download: a PNG named after the code.
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      download.click(),
    ]);
    expect(file.suggestedFilename()).toBe(`tipme-give-${slug}.png`);
    await atBothWidths(page, 'g19-1-loaded', BODY, {
      target: page.locator('section#codes'),
    });
  });

  test('@alone not verified yet, and paused by TipMe: today’s words, nothing drawn', async ({
    page,
  }, testInfo) => {
    await ownerAt(page, testInfo, { status: 'pending' });
    let panel = await openRow(page, 'Codes', 'codes');
    await expect(panel.locator('.dpgqr')).toHaveAttribute(
      'data-state',
      'notVerified',
    );
    await expect(panel.locator('.dpgqr-say')).toHaveText(
      'Your codes can be printed once TipMe has verified Grace Assembly, so no code goes up that leads nowhere.',
    );
    await expect(panel.locator('.dpgqr-say em')).toHaveText('no code goes up');
    // The owner's way to where they stand.
    await expect(panel.locator('a.dpgqr-link')).toHaveAttribute(
      'href',
      '#verification',
    );
    await expect(panel.getByTestId('giving-code')).toHaveCount(0);
    await atBothWidths(page, 'g19-2-unverified', BODY, {
      target: page.locator('section#codes'),
    });

    await ownerAt(page, testInfo, { status: 'suspended' });
    panel = await openRow(page, 'Codes', 'codes');
    await expect(panel.locator('.dpgqr-say')).toHaveText(
      'TipMe has paused Grace Assembly, so its codes can’t be printed right now.',
    );
    await expect(panel.getByTestId('giving-code')).toHaveCount(0);
    await atBothWidths(page, 'g19-3-paused', BODY, {
      target: page.locator('section#codes'),
    });
  });

  test('@alone loading, then a failed read with Try again', async ({
    page,
  }, testInfo) => {
    // Held: the codes' categories read answers only when the test lets it, then fails once.
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = true;
    const { organisationId } = await ownerAt(page, testInfo, {}, false);
    await page.route(
      `**/v1/me/giving/organisations/${organisationId}/categories`,
      async (route) => {
        await held;
        if (fail) return route.fulfill({ status: 500, body: '{}' });
        return route.continue();
      },
    );
    await page.goto(`/dashboard/giving?org=${organisationId}`);
    const panel = await openRow(page, 'Codes', 'codes');
    await expect(panel.locator('.dpgqr')).toHaveAttribute(
      'data-state',
      'loading',
    );
    await expect(panel.getByText('Loading your codes')).toBeAttached();
    await atBothWidths(page, 'g19-5-loading', BODY, {
      target: page.locator('section#codes'),
    });
    release();
    const slip = panel.getByRole('alert');
    await expect(slip).toContainText('Your codes didn’t load.');
    await atBothWidths(page, 'g19-6-error', BODY, {
      target: page.locator('section#codes'),
    });
    fail = false;
    await slip.getByRole('button', { name: 'Try again' }).click();
    await expect(panel.getByTestId('giving-code')).toHaveCount(7);
  });
});
