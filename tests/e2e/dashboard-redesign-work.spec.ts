import { expect, test, type Page } from '@playwright/test';
import { accountOf, seedBusiness, seedMember } from './business-fixtures';
import { expectAccessible, signUpRecipient } from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Work (batch 4, approved 24 Dec 2026), on real memberships.

test.slow();

type TestInfo = Parameters<typeof signUpRecipient>[1];

async function atWork(page: Page, testInfo: TestInfo, name = 'Mama Put') {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({ owner: userId, name });
  const { memberId } = await seedMember({
    locationId: business.locations[0]!.id,
    profileId,
  });
  await redesignOn(page);
  return {
    ...who,
    userId,
    profileId,
    memberId,
    businessId: business.businessId,
  };
}
const openShifts = async (memberId: string) =>
  (
    await sql<{ n: number }>(
      'SELECT count(*)::int AS n FROM business_shifts WHERE member_id = $1 AND ended_at IS NULL',
      [memberId],
    )
  )[0]!.n;

test('one place is the page’s title, and a shift starts and ends there @mobile', async ({
  page,
}, testInfo) => {
  const { memberId } = await atWork(page, testInfo);
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  await expect(
    main.getByRole('heading', { level: 1, name: 'Mama Put' }),
  ).toBeVisible();
  await expect(main.getByRole('img', { name: /^Your badge at/ })).toBeVisible();
  await expectAccessible(page);
  const shift = main.getByTestId('work-shift');
  await shift.getByRole('button', { name: 'Start my shift' }).click();
  await expect(shift).toContainText(/You’re on since \d{2}:\d{2}/);
  expect(await openShifts(memberId)).toBe(1);
  // Read back from the server.
  await page.reload();
  await expect(shift).toContainText(/You’re on since \d{2}:\d{2}/);
  await shift.getByRole('button', { name: 'I’m done for today' }).click();
  await expect(shift).toContainText('You’re not on right now');
  expect(await openShifts(memberId)).toBe(0);
});

test('the shown name and photo are saved, a bad name isn’t, and the badge can be downloaded', async ({
  page,
}, testInfo) => {
  const { memberId } = await atWork(page, testInfo);
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  await main.getByRole('button', { name: /^How customers see you/ }).click();
  const sheet = page.getByRole('dialog', { name: 'How customers see you' });
  const name = sheet.getByLabel('Name at Victoria Island');
  await name.fill('   ');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet.getByText('Use 1 to 30 characters.')).toBeVisible();
  await name.fill('Adaeze');
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(
    main.getByRole('button', { name: /^How customers see you/ }),
  ).toContainText('Adaeze, with your photo');
  const [row] = await sql<{ shown_name: string }>(
    'SELECT shown_name FROM business_members WHERE id = $1',
    [memberId],
  );
  expect(row?.shown_name).toBe('Adaeze');
  const saved = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Download your badge' }).click();
  expect((await saved).suggestedFilename()).toMatch(/-badge\.png$/);
});

test('showing the week’s total goes back when it can’t be saved', async ({
  page,
}, testInfo) => {
  await atWork(page, testInfo);
  await page.route('**/v1/me/work/*/share-amounts', (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
    }),
  );
  await page.goto('/dashboard/work');
  const total = page.getByRole('switch', { name: 'Show them my tip total' });
  await expect(total).toHaveAttribute('aria-checked', 'false');
  await total.click();
  await expect(
    page.getByText('We couldn’t save that. Please try again.'),
  ).toBeVisible();
  await expect(total).toHaveAttribute('aria-checked', 'false');
  await page.unroute('**/v1/me/work/*/share-amounts');
  await total.click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(total).toHaveAttribute('aria-checked', 'true');
});

test('leaving asks first, then the place is gone', async ({
  page,
}, testInfo) => {
  await atWork(page, testInfo);
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  await main.getByRole('button', { name: /^Leave Victoria Island/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Leave Victoria Island?' });
  await sheet.getByRole('button', { name: 'Stay' }).click();
  await expect(sheet).toBeHidden();
  await main.getByRole('button', { name: /^Leave Victoria Island/ }).click();
  await sheet.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect(main.getByText('You left Mama Put')).toBeVisible();
  await expect(
    main.getByText('You don’t work anywhere on TipMe yet'),
  ).toBeVisible();
});

const invitation = {
  id: '6f0d6a52-0f7e-4d0c-8f1e-0c6a5d0c7a11',
  businessId: '6f0d6a52-0f7e-4d0c-8f1e-0c6a5d0c7a12',
  businessName: 'Kufre Grill House',
  locationName: 'Surulere',
  kind: 'staff',
  verified: false,
  expiresAt: '2030-01-01T00:00:00Z',
};

test('an invitation is above everything; a refusal is said, and their invitations can be stopped and allowed @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  let mine: object = { invitations: [invitation], blocked: [] };
  await page.route('**/v1/me/work/invitations', (route) =>
    route.fulfill({ json: { data: mine } }),
  );
  await page.route('**/v1/me/work/invitations/accept', (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'MEMBER_NOT_TIPPABLE', message: 'No' } },
    }),
  );
  await page.route('**/v1/me/work/invitation-blocks/*', (route) => {
    const { blocked } = route.request().postDataJSON() as { blocked: boolean };
    mine = {
      invitations: [],
      blocked: blocked
        ? [{ businessId: invitation.businessId, name: 'Kufre Grill House' }]
        : [],
    };
    return route.fulfill({ json: { data: null } });
  });
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  const card = main.getByRole('region', {
    name: 'Invitation: Kufre Grill House, Surulere',
  });
  await expect(card).toContainText('TipMe hasn’t checked this business yet.');
  await expect(main).not.toContainText('You don’t work anywhere');
  await expectAccessible(page);
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(card.getByRole('alert')).toContainText(
    'Your TipMe page needs to be live first.',
  );
  await card
    .getByRole('button', { name: 'Stop invitations from Kufre Grill House' })
    .click();
  await page
    .getByRole('dialog', { name: 'Stop their invitations?' })
    .getByRole('button', { name: 'Stop invitations' })
    .click();
  await expect(card).toHaveCount(0);
  await main
    .getByRole('button', { name: 'Allow again: Kufre Grill House' })
    .click();
  await expect(
    main.getByRole('heading', { name: 'Invitations you stopped' }),
  ).toHaveCount(0);
});

test('tips paused at a place are said without a reason, with no shift or code there', async ({
  page,
}, testInfo) => {
  await atWork(page, testInfo);
  await page.route('**/v1/me/work', async (route) => {
    const answer = await (await route.fetch()).json();
    return route.fulfill({
      json: {
        data: answer.data.map((place: object) => ({
          ...place,
          tipsPaused: true,
        })),
      },
    });
  });
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  await expect(main.getByText('Your tips are paused here')).toBeVisible();
  await expect(
    main.getByText('It works again when your tips are back on.'),
  ).toBeVisible();
  await expect(
    main.getByRole('button', { name: 'Start my shift' }),
  ).toHaveCount(0);
  await expect(main.getByRole('button', { name: /^Download/ })).toHaveCount(0);
  await expect(main).not.toContainText(/plan|Pro\b/);
});

test('a share asked for is answered or countered, and a note is reported', async ({
  page,
}, testInfo) => {
  const { memberId } = await atWork(page, testInfo);
  let state: 'asked' | 'countered' = 'asked';
  const sent: unknown[] = [];
  const view = () => ({
    agreementId: '6f0d6a52-0f7e-4d0c-8f1e-0c6a5d0c7a13',
    memberId,
    businessName: 'Mama Put',
    youKeepPercent: state === 'asked' ? 80 : 90,
    startsOn: '2030-01-01',
    state: 'proposed',
    proposedBy: state === 'asked' ? 'business' : 'member',
  });
  await page.route('**/v1/me/work/shares', (route) =>
    route.fulfill({ json: { data: [view()] } }),
  );
  await page.route('**/v1/me/work/shares/*/counter', (route) => {
    sent.push(route.request().postDataJSON());
    state = 'countered';
    return route.fulfill({ json: { data: view() } });
  });
  let reported = false;
  await page.route('**/v1/me/work/notes', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            tipId: 'n1',
            memberId,
            shownName: 'Tobi',
            business: 'Mama Put',
            location: 'Victoria Island',
            date: '2026-12-23',
            tags: [],
            body: 'She remembered my order.',
            reported,
            canReport: !reported,
            left: false,
          },
        ],
      },
    }),
  );
  await page.route('**/v1/me/work/notes/**', (route) => {
    reported = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/dashboard/work');
  const main = page.locator('main.dr');
  await expect(
    main.getByText('Mama Put asks to keep 20% of your tips there'),
  ).toBeVisible();
  await expectAccessible(page);
  await main.getByRole('button', { name: 'Suggest another split' }).click();
  const split = page.getByRole('dialog', { name: 'Suggest another split' });
  // The one they asked for isn't another.
  await expect(split.getByLabel('80%, 20%')).toHaveCount(0);
  await split.getByLabel('90%, 10%').check();
  await split.getByRole('button', { name: 'Send to Mama Put' }).click();
  await expect(main.getByText('You suggested keeping 90%')).toBeVisible();
  expect(sent).toEqual([{ businessBps: 1000 }]);

  await main.getByRole('button', { name: /^Report the note from/ }).click();
  await page
    .getByRole('dialog', { name: 'What’s wrong with it?' })
    .getByRole('button', { name: 'Send report' })
    .click();
  await expect(
    main.getByText(
      'You reported this. Mama Put can’t see it while TipMe looks.',
    ),
  ).toBeVisible();
});
