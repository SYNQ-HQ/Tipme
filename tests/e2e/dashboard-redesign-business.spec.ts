import type {
  BusinessDetail,
  BusinessPro,
  WithdrawalRow,
} from '../../packages/contracts/src';
import { expect, test, type Page } from '@playwright/test';
import {
  accountOf,
  seedBusiness,
  seedCancelledOwnerInvite,
  seedMember,
} from './business-fixtures';
import { pagelessLogin } from './business-signup-fixtures';
import {
  codeEmails,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Business (batch 4, approved 24 Dec 2026), on real businesses. What needs another
// switch (Business Pro and its limits) or a payment partner's answer is answered here.

test.slow();

type TestInfo = Parameters<typeof signUpRecipient>[1];
type Extra = Omit<Parameters<typeof seedBusiness>[0], 'owner'>;

async function running(page: Page, testInfo: TestInfo, extra: Extra = {}) {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const business = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    ...extra,
  });
  await redesignOn(page);
  return { ...who, ...business, userId, profileId };
}
const main = (page: Page) => page.locator('main.dr');
const phone = (page: Page) =>
  page.evaluate(() => matchMedia('(max-width: 860px)').matches);

test('every part opens, reads well, and has its own way back @mobile', async ({
  page,
}, testInfo) => {
  const { locations, profileId } = await running(page, testInfo);
  await seedMember({ locationId: locations[0]!.id, profileId });
  await page.goto('/dashboard/business');
  const at = main(page);
  await expect(
    at.getByRole('heading', { level: 1, name: 'Mama Put' }),
  ).toBeVisible();
  await expectAccessible(page);
  const nav = at.getByRole('navigation', { name: 'Business', exact: true });
  for (const part of [
    'This week',
    'On today',
    'Team',
    'Places and codes',
    'Share of tips',
    'Money',
    'Details',
  ]) {
    await nav.getByRole('link', { name: new RegExp(`^${part}`) }).click();
    await expect(at.getByRole('region', { name: part })).toBeVisible();
    await expect(at.locator('.dr-setpart .dr-bone')).toHaveCount(0);
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    if (await phone(page)) {
      await expect(at.getByRole('heading', { level: 1 })).toBeFocused();
      await at.getByRole('link', { name: 'Mama Put' }).click();
    }
  }
  // Business Pro is switched off here: there is no plan to show.
  await expect(nav.getByRole('link', { name: 'Plan' })).toHaveCount(0);
  // An older link still opens its part.
  await page.goto('/dashboard/business#people');
  await expect(at.getByRole('region', { name: 'Team' })).toBeVisible();
});

test('an invitation goes out and is cancelled, a link is made once, and someone is removed', async ({
  page,
}, testInfo) => {
  const { locations, profileId, businessId } = await running(page, testInfo);
  const { memberId } = await seedMember({
    locationId: locations[0]!.id,
    profileId,
    shownName: 'Tunde',
  });
  await page.goto('/dashboard/business#team');
  const at = main(page);
  await at.getByRole('button', { name: 'Invite someone' }).click();
  const sheet = page.getByRole('dialog', { name: 'Invite someone' });
  await sheet.getByLabel('Their email').fill('chidi@');
  await sheet.getByRole('button', { name: 'Send invitation' }).click();
  await expect(sheet.getByText('Enter an email address.')).toBeVisible();
  await expectAccessible(page);
  await sheet.getByLabel('Their email').fill('chidi@example.com');
  await sheet.getByRole('button', { name: 'Send invitation' }).click();
  const sent = page.getByRole('dialog', { name: 'Invitation sent' });
  await expect(sent).toContainText('chidi@example.com has 7 days to answer.');
  await sent.getByRole('button', { name: 'Invite someone else' }).click();
  await sheet.getByRole('button', { name: 'Link', exact: true }).click();
  await sheet.getByRole('button', { name: 'Make a link' }).click();
  const link = page.getByRole('dialog', { name: 'Your link is ready' });
  await expect(link).toContainText('It works once, for 7 days.');
  await page.keyboard.press('Escape');

  await at
    .getByRole('button', { name: 'Cancel the invitation: chidi@example.com' })
    .click();
  const ask = page.getByRole('dialog', { name: 'Cancel this invitation?' });
  await ask.getByRole('button', { name: 'Cancel it' }).click();
  await expect(at.getByText('Invitation cancelled')).toBeVisible();
  await expect(at.getByText('chidi@example.com')).toHaveCount(0);
  const [asked] = await sql<{ all: number; off: number }>(
    'SELECT count(*)::int AS all, count(revoked_at)::int AS off FROM business_invitations WHERE business_id = $1',
    [businessId],
  );
  expect(asked).toEqual({ all: 2, off: 1 });

  await at.getByRole('button', { name: /^Tunde/ }).click();
  const person = page.getByRole('dialog', { name: 'Tunde', exact: true });
  await expect(
    person.getByRole('img', { name: /^Tunde’s badge/ }),
  ).toBeVisible();
  const saved = page.waitForEvent('download');
  await person.getByRole('button', { name: 'Download badge' }).click();
  expect((await saved).suggestedFilename()).toMatch(/-badge\.png$/);
  await person.getByRole('button', { name: 'Remove from the team' }).click();
  const remove = page.getByRole('dialog', { name: 'Remove Tunde?' });
  await remove.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(at.getByText('Nobody has joined yet')).toBeVisible();
  const [row] = await sql<{ gone: boolean }>(
    'SELECT left_at IS NOT NULL AS gone FROM business_members WHERE id = $1',
    [memberId],
  );
  expect(row?.gone).toBe(true);
});

test('another owner needs the emailed code, and one cancelled by the release is sent again @mobile', async ({
  page,
}, testInfo) => {
  const { email, businessId } = await running(page, testInfo);
  await seedCancelledOwnerInvite(businessId, 'kemi@example.com');
  await page.goto('/dashboard/business#team');
  const at = main(page);
  const cancelled = at.getByRole('region', { name: 'Owners to invite again' });
  await expect(cancelled).toContainText('kemi@example.com');
  await expectAccessible(page);
  await cancelled
    .getByRole('button', { name: 'Send again to kemi@example.com' })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Invite someone' });
  await expect(sheet.getByRole('button', { name: 'Owner' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(sheet.getByLabel('Their email')).toHaveValue('kemi@example.com');
  await expect(sheet).toContainText(
    'An owner can change the bank and withdraw.',
  );
  await sheet.getByRole('button', { name: 'Email me a code' }).click();
  const check = page.getByRole('dialog', { name: 'Check your email' });
  await expect(check).toContainText(
    'Enter it to invite kemi@example.com as an owner.',
  );
  const code = check.getByLabel('6-digit code');
  await expect(code).toBeFocused();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  let digits = '';
  await expect(async () => {
    const [mail] = await codeEmails(
      page,
      email,
      'Confirm a new owner for your business',
    );
    digits = /\b(\d{6})\b/.exec(mail ?? '')?.[1] ?? '';
    expect(digits).not.toBe('');
  }).toPass({ timeout: 30_000 });
  await code.fill(digits === '111111' ? '222222' : '111111');
  await check.getByRole('button', { name: 'Invite as an owner' }).click();
  await expect(check.getByText(/That code isn’t right/)).toBeVisible();
  // Back keeps what was typed; asking again sends a new code.
  await check.getByRole('button', { name: 'Back' }).click();
  await expect(sheet.getByLabel('Their email')).toHaveValue('kemi@example.com');
  await sheet.getByRole('button', { name: 'Email me a code' }).click();
  await expect(code).toHaveValue('');
  const first = digits;
  await expect(async () => {
    const mails = await codeEmails(
      page,
      email,
      'Confirm a new owner for your business',
    );
    expect(mails).toHaveLength(2);
    digits = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? first;
  }).toPass({ timeout: 30_000 });
  await code.fill(digits);
  await check.getByRole('button', { name: 'Invite as an owner' }).click();
  const sent = page.getByRole('dialog', { name: 'Invitation sent' });
  await expect(sent).toContainText('kemi@example.com has 7 days to answer.');
  await sent.getByRole('button', { name: 'Done' }).click();
  await expect(cancelled).toHaveCount(0);
  await expect(
    at.getByRole('region', { name: 'Waiting to join' }),
  ).toContainText('kemi@example.com');

  // Inviting the same person again says their invitation is open, and sends nothing.
  await at.getByRole('button', { name: 'Invite someone' }).click();
  await sheet.getByRole('button', { name: 'Owner' }).click();
  await sheet.getByLabel('Their email').fill('kemi@example.com');
  await sheet.getByRole('button', { name: 'Email me a code' }).click();
  await expect(
    sheet.getByText(
      /^They already have an open invitation to be an owner, until .* cancel that one first\.$/,
    ),
  ).toBeVisible();
  await expect(check).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  expect(
    await codeEmails(page, email, 'Confirm a new owner for your business'),
  ).toHaveLength(2);
});

test('a switch puts someone on and off today, and goes back when it can’t', async ({
  page,
}, testInfo) => {
  const { locations, profileId } = await running(page, testInfo);
  const { memberId } = await seedMember({
    locationId: locations[0]!.id,
    profileId,
    shownName: 'Tunde',
  });
  const open = async () =>
    (
      await sql<{ n: number }>(
        'SELECT count(*)::int AS n FROM business_shifts WHERE member_id = $1 AND ended_at IS NULL',
        [memberId],
      )
    )[0]!.n;
  await page.goto('/dashboard/business#today');
  const tunde = page.getByRole('switch', { name: 'Tunde' });
  await tunde.click();
  await expect(tunde).toHaveAttribute('aria-checked', 'true');
  await expect.poll(open).toBe(1);
  await page.reload();
  await expect(tunde).toHaveAttribute('aria-checked', 'true');
  await page.route('**/shift/*', (route) =>
    route.request().method() === 'GET'
      ? route.fallback()
      : route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
        }),
  );
  await tunde.click();
  await expect(main(page).locator('.dr-problem:not(:empty)')).toBeVisible();
  await expect(tunde).toHaveAttribute('aria-checked', 'true');
  expect(await open()).toBe(1);
});

test('a place is added, changed and closed, and its code is saved', async ({
  page,
}, testInfo) => {
  const { slug } = await running(page, testInfo, {
    locations: [{ slug: 'yaba', name: 'Yaba' }],
  });
  await page.goto('/dashboard/business#places');
  const at = main(page);
  const yaba = at.getByRole('region', { name: 'Yaba' });
  await expect(
    yaba.getByRole('img', { name: 'QR code for Yaba' }),
  ).toBeVisible();
  await expect(yaba).toContainText(`/b/${slug}/yaba`);
  const saved = page.waitForEvent('download');
  await yaba.getByRole('button', { name: /^Download/ }).click();
  expect((await saved).suggestedFilename()).toBe(`tipme-${slug}-yaba.png`);

  await at.getByRole('button', { name: 'Add a place' }).click();
  const add = page.getByRole('dialog', { name: 'Add a place' });
  await add.getByLabel('Name', { exact: true }).fill('Ikeja');
  await expect(add.getByLabel('Address on TipMe')).toHaveValue('ikeja');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(
    add.getByText('Enter the address, up to 200 characters.'),
  ).toBeVisible();
  await add.getByLabel('Street address').fill('8 Allen Avenue, Ikeja');
  await add.getByRole('button', { name: 'Add it' }).click();
  await expect(add).toBeHidden();
  const ikeja = at.getByRole('region', { name: 'Ikeja' });
  await expect(ikeja).toBeVisible();

  await ikeja.getByRole('button', { name: 'Edit Ikeja' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Ikeja' });
  // Printed codes use it, so it never changes.
  await expect(edit.getByLabel('Address on TipMe')).toBeDisabled();
  await expectAccessible(page);
  await edit.getByRole('button', { name: 'Close this place' }).click();
  const close = page.getByRole('dialog', { name: 'Close Ikeja?' });
  await close.getByRole('button', { name: 'Close it' }).click();
  await expect(at.getByRole('region', { name: 'Closed places' })).toContainText(
    'Ikeja',
  );
});

test('the owner asks for a share and it waits for the person', async ({
  page,
}, testInfo) => {
  const { locations, profileId } = await running(page, testInfo);
  await seedMember({
    locationId: locations[0]!.id,
    profileId,
    shownName: 'Tunde',
  });
  await page.goto('/dashboard/business#share');
  const at = main(page);
  await at.getByRole('button', { name: /^Tunde Keeps all their tips/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Tunde' });
  await sheet.getByLabel('80%, 20%').check();
  await expect(sheet).toContainText(/it starts on \d+ \w+ \d{4}/);
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Ask them' }).click();
  await expect(
    at.getByText('Sent. Nothing changes until they answer.'),
  ).toBeVisible();
  await expect(at.getByRole('button', { name: /^Tunde/ })).toContainText(
    /You asked them to keep 80%.*Waiting/,
  );
});

test('details are saved, and what TipMe checked is locked', async ({
  page,
}, testInfo) => {
  await running(page, testInfo);
  await page.goto('/dashboard/business#details');
  const at = main(page);
  await expect(at.getByLabel('Business name')).toBeDisabled();
  const email = at.getByLabel('Email');
  await email.fill('nope');
  await at.getByRole('button', { name: 'Save' }).click();
  await expect(at.getByText('Enter an email address.')).toBeVisible();
  await email.fill('hello@mamaput.example');
  await at.getByRole('button', { name: 'Save' }).click();
  await expect(at.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(email).toHaveValue('hello@mamaput.example');
});

const PRETEND = { bankName: 'Pretend Bank', last4: '0932' };
const out = (n: number, over: Partial<WithdrawalRow> = {}): WithdrawalRow => ({
  payoutId: `6f4be1fb-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  requestedAt: `2026-12-${String(30 - n).padStart(2, '0')}T12:05:00.000Z`,
  paidAt: null,
  currency: 'NGN',
  amountMinor: '1795000',
  state: 'sent',
  bank: PRETEND,
  parts: null,
  ...over,
});

const NO_ERROR = { code: 'WITHDRAWAL_PIN_WRONG', message: 'No', triesLeft: 3 };

test('the business’s money is withdrawn with the owner’s PIN; a wrong one is said at the PIN @mobile', async ({
  page,
}, testInfo) => {
  const { businessId } = await running(page, testInfo);
  const base = `**/v1/me/businesses/${businessId}`;
  await page.route(`${base}/balance`, (route) =>
    route.fulfill({
      json: {
        data: {
          currency: 'NGN',
          balanceMinor: '3420000',
          onTheWayMinor: '0',
          heldBackMinor: '0',
          payoutAccount: 'ready',
        },
      },
    }),
  );
  await page.route(`${base}/withdrawal-quote`, (route) =>
    route.fulfill({
      json: {
        data: {
          state: 'ready',
          ledgerMinor: '3420000',
          availableMinor: '3420000',
          withdrawableMinor: '3420000',
          feeMinor: '5000',
          feePaidBy: 'user',
          destination: { bankName: 'Pretend Bank', last4: '0932' },
          inReview: false,
        },
      },
    }),
  );
  await page.route('**/v1/me/withdrawal-pin', (route) =>
    route.fulfill({
      json: {
        data: {
          required: true,
          set: true,
          locked: false,
          withdrawalsFrom: null,
          triesLeft: 5,
          resetFrom: null,
        },
      },
    }),
  );
  const asked: { amountMinor: string; pin?: string }[] = [];
  const keys = new Set<string | undefined>();
  await page.route(`${base}/withdrawals`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          data: {
            items: asked.length > 1 ? [out(1, { state: 'requested' })] : [],
            nextCursor: null,
          },
        },
      });
    asked.push(route.request().postDataJSON());
    keys.add(route.request().headers()['idempotency-key']);
    return asked.length === 1
      ? route.fulfill({ status: 400, json: { error: NO_ERROR } })
      : route.fulfill({
          status: 201,
          json: {
            data: {
              payoutId: '6f4be1fb-0000-4000-8000-0000000000aa',
              state: 'requested',
            },
          },
        });
  });
  await page.goto('/dashboard/business#money');
  const at = main(page);
  await expect(at.getByText('Ready to withdraw')).toBeVisible();
  const list = at.getByRole('region', { name: 'Withdrawals' });
  await expect(list).toContainText(
    'The business’s withdrawals will be listed here.',
  );
  await expect(at.getByRole('region', { name: 'Balance' })).toContainText(
    '₦34,200',
  );
  await at.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw', exact: true });
  await expect(sheet.getByLabel('Amount to withdraw, in naira')).toHaveValue(
    '34,200',
  );
  await expect(sheet).toContainText('₦34,150');
  await sheet.getByRole('button', { name: /^Withdraw ₦/ }).click();
  await expect(sheet.getByText('Enter all 4 digits.')).toBeVisible();
  expect(asked).toHaveLength(0);
  const pin = sheet.getByLabel('Withdrawal PIN');
  await pin.fill('1111');
  await sheet.getByRole('button', { name: /^Withdraw ₦/ }).click();
  await expect(
    sheet.getByText('That PIN isn’t right. 3 tries left.'),
  ).toBeVisible();
  await expect(pin).toHaveValue('');
  await expect(pin).toBeFocused();
  await expectAccessible(page);
  await pin.fill('4826');
  await sheet.getByRole('button', { name: /^Withdraw ₦/ }).click();
  const sent = page.getByRole('dialog', { name: 'On its way' });
  await expect(sent).toContainText('₦34,150');
  await expect(sent).toContainText('Pretend Bank ••0932');
  expect(asked.map((body) => body.pin)).toEqual(['1111', '4826']);
  // The same request, so a second try can never withdraw twice.
  expect(keys.size).toBe(1);
  // It is in the list behind already.
  await sent.getByRole('button', { name: 'Done' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('Leaving TipMe');
});

// Board batch 30, approved 30 Dec 2026.
/** The business's week as its server would say it on Thursday 31 Dec 2026, and any week before. */
async function weekIs(page: Page, businessId: string, places: string[]) {
  await page.clock.setFixedTime(new Date('2026-12-31T09:00:00Z'));
  const base = `**/v1/me/businesses/${businessId}`;
  await page.route(`${base}/insights?*`, (route) => {
    const asked = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: {
        data: {
          week: asked.get('week'),
          locationId: asked.get('locationId'),
          tips: { n: 12 },
          people: [],
        },
      },
    });
  });
  await page.route(`${base}/week?*`, (route) => {
    const week = new URL(route.request().url()).searchParams.get('week');
    const now = week === '2026-W53';
    const day = (date: string, totalMinor: string, from = date) => ({
      from,
      date,
      totalMinor,
    });
    const total = { totalMinor: now ? '5860000' : '2600000' };
    return route.fulfill({
      json: {
        data: {
          week,
          total,
          countedTo: now
            ? '2026-12-30T23:00:00.000Z'
            : '2026-12-27T23:00:00.000Z',
          days: now
            ? [
                day('2026-12-28', '1420000'),
                day('2026-12-29', '2630000'),
                day('2026-12-30', '1810000'),
              ]
            : [day('2026-12-22', '2600000', '2026-12-21')],
          places: places.map((locationId, i) => ({
            locationId,
            amount: i === 0 ? total : { totalMinor: '0' },
          })),
        },
      },
    });
  });
}

test('a business’s week is said day by day; pressing a day shows its own amount @mobile', async ({
  page,
}, testInfo) => {
  const { businessId, locations } = await running(page, testInfo, {
    locations: [
      { slug: 'yaba', name: 'Yaba' },
      { slug: 'ikeja', name: 'Ikeja' },
    ],
  });
  await weekIs(
    page,
    businessId,
    locations.map((place) => place.id),
  );
  await page.goto('/dashboard/business#this-week');
  const all = main(page).getByRole('region', { name: 'All places' });
  const top = all.locator('.dr-days__top');
  await expect(top).toContainText('₦58,600');
  await expect(top).toContainText('24 tips this week');
  const days = all.getByRole('group', { name: 'Each day' });
  await expect(days.getByRole('button')).toHaveCount(7);
  const tuesday = days.getByRole('button', { name: 'Tue, ₦26,300' });
  await tuesday.click();
  await expect(tuesday).toHaveAttribute('aria-pressed', 'true');
  await expect(top).toHaveText('₦26,300Given on Tuesday');
  await days.getByRole('button', { name: 'Today, not counted yet' }).click();
  await expect(tuesday).toHaveAttribute('aria-pressed', 'false');
  await expect(all).toContainText('Shows after midnight');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  // Pressed again, the week is back. By keyboard too.
  await page.keyboard.press('Enter');
  await expect(top).toContainText('₦58,600');
  // A place's own card has no bars: the days are every place's together.
  await expect(main(page).getByRole('group', { name: 'Each day' })).toHaveCount(
    1,
  );
  // Hidden amounts are nowhere, and the bars don't give them away.
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await days.getByRole('button', { name: 'Tue, amount hidden' }).click();
  await expect(all).toContainText('Given on Tuesday');
  await expect(all).not.toContainText(/₦\d/);
  const tall = await days
    .locator('i')
    .evaluateAll((bars) => bars.map((bar) => bar.clientHeight));
  expect(new Set(tall).size).toBe(1);
});

test('a business with one place has its days in that place’s week, and in the weeks before', async ({
  page,
}, testInfo) => {
  const { businessId, locations } = await running(page, testInfo, {
    locations: [{ slug: 'yaba', name: 'Yaba' }],
  });
  await weekIs(page, businessId, [locations[0]!.id]);
  await page.goto('/dashboard/business#this-week');
  const yaba = main(page).getByRole('region', { name: 'Yaba, one week' });
  await expect(yaba).toContainText('₦58,600');
  const days = yaba.getByRole('group', { name: 'Each day' });
  await days.getByRole('button', { name: 'Mon, ₦14,200' }).click();
  await expect(yaba).toContainText('Given on Monday');
  await yaba.getByRole('button', { name: 'Week before' }).click();
  await expect(yaba).toContainText('₦26,000');
  // Two days too quiet to say apart are said together.
  await days
    .getByRole('button', { name: 'Tue, ₦26,000 for Monday and Tuesday' })
    .click();
  await expect(yaba).toContainText('Given on Monday and Tuesday');
});

test('the business’s past withdrawals are listed, and a failed one can be tried again @mobile', async ({
  page,
}, testInfo) => {
  const { businessId } = await running(page, testInfo);
  const base = `**/v1/me/businesses/${businessId}`;
  await page.route(`${base}/balance`, (route) =>
    route.fulfill({
      json: {
        data: {
          currency: 'NGN',
          balanceMinor: '3420000',
          onTheWayMinor: '0',
          heldBackMinor: '0',
          payoutAccount: 'ready',
        },
      },
    }),
  );
  await page.route(`${base}/withdrawal-quote`, (route) =>
    route.fulfill({
      json: {
        data: {
          state: 'ready',
          ledgerMinor: '3420000',
          availableMinor: '3420000',
          withdrawableMinor: '3420000',
          feeMinor: '5000',
          feePaidBy: 'user',
          destination: PRETEND,
          inReview: false,
        },
      },
    }),
  );
  await page.route(`${base}/payout-destination`, (route) =>
    route.fulfill({
      json: {
        data: {
          destination: { status: 'usable', ...PRETEND },
          bankChangesFrom: null,
        },
      },
    }),
  );
  let answers = false;
  await page.route(`${base}/withdrawals*`, (route) => {
    if (!answers)
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
      });
    const older = new URL(route.request().url()).searchParams.get('cursor');
    return route.fulfill({
      json: {
        data: older
          ? {
              items: [out(20, { paidAt: '2026-12-10T12:16:00.000Z' })],
              nextCursor: null,
            }
          : {
              items: [
                out(1, { state: 'failed' }),
                out(2, {
                  amountMinor: '100000000',
                  parts: [
                    { amountMinor: '100000000', state: 'sent' },
                    { amountMinor: '21795000', state: 'failed' },
                  ],
                }),
                out(3, { paidAt: '2026-12-27T12:19:00.000Z' }),
              ],
              nextCursor: 'older',
            },
      },
    });
  });
  await page.goto('/dashboard/business#money');
  const at = main(page);
  const list = at.getByRole('region', { name: 'Withdrawals' });
  await expect(list).toContainText('Withdrawals didn’t load.');
  answers = true;
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await list.getByRole('button', { name: 'Show more' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await expect(list.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  await list.getByRole('button', { name: /Sent in 14 min/ }).click();
  const paid = page.getByRole('dialog', { name: '₦17,950 reached the bank' });
  await expect(paid).toContainText('In the business’s account');
  await page.keyboard.press('Escape');
  await list.getByRole('button', { name: /Partly sent/ }).click();
  await expect(
    page.getByRole('dialog', { name: 'Part of it was sent.' }),
  ).toContainText('₦1,000,000 was sent. ₦217,950 is back in the balance.');
  await page.keyboard.press('Escape');

  await list.getByRole('button', { name: /Failed/ }).click();
  const failed = page.getByRole('dialog', { name: 'That didn’t go through.' });
  await expect(failed).toContainText(
    'The money is back in the business’s balance.',
  );
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await failed.getByRole('button', { name: 'Change bank account' }).click();
  await expect(failed).toBeHidden();
  const change = at.getByRole('button', { name: 'Change bank account' });
  await expect(change).toBeFocused();
  await expect(change).toBeInViewport();
  await list.getByRole('button', { name: /Failed/ }).click();
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(failed).toBeHidden();
  await expect(page.getByRole('dialog', { name: /^Withdraw/ })).toBeVisible();
});

// Owner, 27 Dec 2026: a changed bank waits a day, and its own row says until when.
test('over the daily limit the owner takes today’s part, and once it’s used the page says when more can go @mobile', async ({
  page,
}, testInfo) => {
  const { businessId } = await running(page, testInfo);
  const base = `**/v1/me/businesses/${businessId}`;
  let leftMinor = '200000000';
  await page.route(`${base}/balance`, (route) =>
    route.fulfill({
      json: {
        data: {
          currency: 'NGN',
          balanceMinor: '350000000',
          onTheWayMinor: '0',
          heldBackMinor: '0',
          payoutAccount: 'ready',
        },
      },
    }),
  );
  await page.route(`${base}/withdrawal-quote`, (route) =>
    route.fulfill({
      json: {
        data: {
          state: 'ready',
          ledgerMinor: '350000000',
          providerMinor: '350000000',
          withdrawableMinor: leftMinor,
          feeMinor: '5000',
          feePaidBy: 'user',
          dailyLimit: { limitMinor: '200000000', leftMinor },
          destination: { bankName: 'Pretend Bank', last4: '0932' },
          inReview: false,
        },
      },
    }),
  );
  await page.goto('/dashboard/business#money');
  const balance = main(page).getByRole('region', { name: 'Balance' });
  await expect(balance).toContainText('Ready to withdraw');
  await expect(balance).toContainText('₦2,000,000');
  await expect(balance).toContainText(
    'The business can withdraw up to ₦2,000,000 a day.',
  );
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await balance.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw', exact: true });
  await sheet.getByLabel('Amount to withdraw, in naira').fill('3000000');
  await expect(
    sheet.getByText(
      'That’s over today’s limit. You can withdraw up to ₦2,000,000 now.',
    ),
  ).toBeVisible();
  await expectAccessible(page);

  leftMinor = '0';
  await page.reload();
  await expect(balance).toContainText('₦3,500,000');
  await expect(balance).toContainText(
    'The business has reached its limit of ₦2,000,000 for today.',
  );
  await expect(balance.getByRole('button', { name: 'Withdraw' })).toHaveCount(
    0,
  );
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
});

test('a changed bank says when withdrawals to it start @mobile', async ({
  page,
}, testInfo) => {
  const { businessId } = await running(page, testInfo);
  const base = `**/v1/me/businesses/${businessId}`;
  await page.route(`${base}/balance`, (route) =>
    route.fulfill({
      json: {
        data: {
          currency: 'NGN',
          balanceMinor: '3420000',
          onTheWayMinor: '0',
          heldBackMinor: '0',
          payoutAccount: 'ready',
        },
      },
    }),
  );
  await page.route(`${base}/withdrawal-quote`, (route) =>
    route.fulfill({
      json: {
        data: {
          state: 'destination_pending',
          reason: 'new_bank',
          until: '2026-12-28T13:05:00.000Z',
          inReview: false,
        },
      },
    }),
  );
  await page.route(`${base}/payout-destination`, (route) =>
    route.fulfill({
      json: {
        data: {
          destination: {
            status: 'usable',
            bankName: 'Pretend Bank',
            last4: '0932',
          },
          bankChangesFrom: null,
        },
      },
    }),
  );
  await page.goto('/dashboard/business#business-bank');
  const at = main(page);
  await expect(at.getByRole('region', { name: 'Balance' })).toContainText(
    'You can withdraw from 28 Dec, 14:05.',
  );
  await expect(
    at.getByRole('button', { name: 'Withdraw', exact: true }),
  ).toHaveCount(0);
  const saved = at.getByRole('status').filter({ hasText: '••0932' });
  await expect(saved).toContainText('From 28 Dec, 14:05');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
});

const DAY = 86_400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

test('after Business Pro ends, the owner chooses who takes tips, and the others stay on the team', async ({
  page,
}, testInfo) => {
  const { businessId, locations } = await running(page, testInfo, {
    locations: [
      { slug: 'yaba', name: 'Yaba' },
      { slug: 'ikeja', name: 'Ikeja' },
    ],
  });
  const yaba = locations[0]!;
  const ikeja = locations[1]!;
  const person = (n: number, shownName: string, locationId: string) => ({
    memberId: `6f4be1fb-0000-4000-8000-00000000000${n}`,
    profileHandle: shownName.toLowerCase(),
    shownName,
    showPhoto: true,
    onShift: false,
    joinedAt: inDays(-90 + n),
    locationId,
  });
  const team = [
    person(1, 'Ime', yaba.id),
    person(2, 'Blessing', yaba.id),
    person(3, 'Musa', yaba.id),
    person(4, 'Chioma', yaba.id),
    person(5, 'Tunde', ikeja.id),
  ];
  const ids = team.map((entry) => entry.memberId);
  const free = {
    applies: true,
    startsAt: inDays(-1),
    overLimit: true,
    staffLimit: 3,
    locationLimit: 1,
    chosen: false,
    locationId: yaba.id,
    memberIds: ids.slice(0, 3),
    emptySeats: 0,
    pausedLocationIds: [ikeja.id],
    pausedMemberIds: ids.slice(3),
    canChange: true,
    canChangeFrom: null,
  };
  const usage: BusinessPro['usage'] = {
    plan: 'free',
    staff: { used: 5, limit: 3 },
    locations: { used: 2, limit: 1 },
  };
  let limits = free;
  let detail: BusinessDetail | null = null;
  const base = `**/v1/me/businesses/${businessId}`;
  const shown = () => ({
    json: {
      data: {
        ...detail,
        plan: 'free',
        usage,
        proLapsedAt: inDays(-8),
        freeLimits: limits,
      },
    },
  });
  await page.route(base, async (route) => {
    detail ??= (await (await route.fetch()).json()).data;
    await route.fulfill(shown());
  });
  await page.route(`${base}/members`, (route) =>
    route.fulfill({ json: { data: team } }),
  );
  await page.route(`${base}/pro`, (route) =>
    route.fulfill({
      json: {
        data: {
          plan: 'free',
          usage,
          current: null,
          next: null,
          openPurchase: null,
          paymentUnderReview: false,
          price: { amountMinor: '640000', currency: 'NGN', interval: 'month' },
          methods: ['card'],
          balanceMinor: null,
          billingOn: true,
          canBuy: true,
          autoRenew: {
            available: { card: true, balance: false },
            on: false,
            refused: false,
            source: null,
          },
          lapsedAt: inDays(-8),
          ownerName: null,
        } as BusinessPro,
      },
    }),
  );
  let asked: unknown;
  let refuse = true;
  await page.route(`${base}/free-limits`, (route) => {
    asked = route.request().postDataJSON();
    if (refuse) {
      refuse = false;
      return route.fulfill({
        status: 409,
        json: {
          error: {
            code: 'FREE_CHOICE_WAIT',
            message: 'No',
            availableFrom: '2027-01-24T09:00:00Z',
          },
        },
      });
    }
    limits = {
      ...free,
      chosen: true,
      memberIds: [ids[0]!, ids[1]!, ids[3]!],
      pausedMemberIds: [ids[2]!, ids[4]!],
    };
    return route.fulfill(shown());
  });
  await page.goto('/dashboard/business#team');
  const at = main(page);
  await expect(at.getByTestId('business-notice')).toContainText(
    'Free covers 3 staff at one place, so 2 of your 5 staff can’t take tips here now. Nobody has left your team.',
  );
  const paused = at.getByRole('region', { name: 'Tips paused' });
  await expect(paused).toContainText('Chioma');
  await expect(paused).toContainText('Tunde');
  await expectAccessible(page);
  await at.getByRole('button', { name: 'Choose who takes tips' }).click();
  const sheet = page.getByRole('dialog', { name: 'Who takes tips on Free?' });
  await expect(sheet).toContainText('3 of 3 chosen');
  await expect(sheet.getByLabel('Chioma')).toBeDisabled();
  await sheet.getByLabel('Musa').uncheck();
  await sheet.getByLabel('Chioma').check();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(
    sheet.getByText('You can change this again on 24 January 2027.'),
  ).toBeVisible();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  expect(asked).toEqual({
    locationId: yaba.id,
    memberIds: [ids[0], ids[1], ids[3]],
  });
  await expect(paused).toContainText('Musa');
  await expect(paused).not.toContainText('Chioma');

  // The plan says the same thing, and buying opens from the notice too.
  await at.getByRole('link', { name: /^Plan/ }).click();
  await expect(at.getByTestId('plan-usage')).toContainText(
    'Staff taking tips3 of 3',
  );
  await at
    .getByTestId('business-notice')
    .getByRole('button', { name: 'Renew Business Pro' })
    .click();
  const buy = page.getByRole('dialog', { name: 'Business Pro' });
  await expect(buy).toContainText('₦6,400');
  await expect(
    buy.getByRole('switch', { name: 'Renew each month' }),
  ).toHaveAttribute('aria-checked', 'false');
});

test('a business waiting for TipMe, one it paused, and none at all @mobile', async ({
  page,
}, testInfo) => {
  const { businessId, userId } = await running(page, testInfo, {
    status: 'pending',
  });
  await page.goto('/dashboard/business');
  const at = main(page);
  await expect(
    at.getByText('Waiting for TipMe', { exact: true }),
  ).toBeVisible();
  await expect(at.getByText('TipMe checks your details')).toBeVisible();
  await expectAccessible(page);
  await sql(
    "UPDATE businesses SET status = 'suspended', verified_at = now(), suspended_at = now(), suspended_reason = 'The address couldn’t be confirmed.' WHERE id = $1",
    [businessId],
  );
  await page.goto('/dashboard/business#team');
  await page.reload();
  await expect(at.getByRole('region', { name: 'Who runs it' })).toBeVisible();
  await expect(at.getByRole('button', { name: 'Invite someone' })).toHaveCount(
    0,
  );
  await sql('DELETE FROM business_managers WHERE user_id = $1', [userId]);
  await page.goto('/dashboard/business');
  await expect(at.getByText('You don’t run a business on TipMe')).toBeVisible();
});

test('a login with no page has its own few links and its account button @mobile', async ({
  page,
}, testInfo) => {
  const { userId } = await pagelessLogin(page, testInfo);
  await seedBusiness({ owner: userId, name: 'Mama Put' });
  await redesignOn(page);
  await page.goto('/dashboard/business');
  const at = main(page);
  await expect(
    at.getByRole('heading', { level: 1, name: 'Mama Put' }),
  ).toBeVisible();
  const nav = at.getByRole('navigation', {
    name: (await phone(page)) ? 'Main, bottom' : 'Main',
    exact: true,
  });
  await expect(nav.getByRole('link', { name: 'Tips' })).toHaveCount(0);
  await expect(at.getByText('Want tips yourself?')).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await at
    .getByRole('button', { name: 'Your account and more pages' })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a full free team hears of Business Pro once, and can put it away for a month @mobile', async ({
  page,
}, testInfo) => {
  const { businessId } = await running(page, testInfo);
  const usage: BusinessPro['usage'] = {
    plan: 'free',
    staff: { used: 3, limit: 3 },
    locations: { used: 1, limit: 1 },
  };
  const base = `**/v1/me/businesses/${businessId}`;
  await page.route(base, async (route) => {
    const { data } = (await (await route.fetch()).json()) as {
      data: BusinessDetail;
    };
    await route.fulfill({ json: { data: { ...data, plan: 'free', usage } } });
  });
  await page.route(`${base}/pro`, (route) =>
    route.fulfill({
      json: {
        data: {
          plan: 'free',
          usage,
          current: null,
          next: null,
          openPurchase: null,
          paymentUnderReview: false,
          price: { amountMinor: '500000', currency: 'NGN', interval: 'month' },
          methods: ['card'],
          balanceMinor: null,
          billingOn: true,
          canBuy: true,
          autoRenew: {
            available: { card: true, balance: false },
            on: false,
            refused: false,
            source: null,
          },
          lapsedAt: null,
          ownerName: null,
        } as BusinessPro,
      },
    }),
  );
  await page.route('**/v1/me/suggestions', (route) =>
    route.fulfill({
      json: { data: { home: null, priceMinor: '300000', team: true } },
    }),
  );
  const refused: unknown[] = [];
  await page.route('**/v1/me/suggestions/not-now', (route) => {
    refused.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { hidden: true } } });
  });
  await page.goto('/dashboard/business#team');
  const card = page.getByTestId('suggestion');
  await expect(card).toContainText('All 3 of your staff spots are used');
  await expect(card).toContainText(
    'Business Pro has room for 25 staff and 25 places. ₦5,000 a month.',
  );
  await expect(
    card.getByRole('link', { name: 'See Business Pro' }),
  ).toHaveAttribute('href', '#plan');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Hidden for a month')).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.getByText('3 of 3 staff on Free')).toBeFocused();
  expect(refused).toEqual([{ kind: 'team' }]);
});
