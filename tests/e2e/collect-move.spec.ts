import { expect, test, type Page } from '@playwright/test';
import type {
  CollectMoveView,
  OpsOlderAccounts,
} from '../../packages/contracts/src';
import {
  bankNameIs,
  chooseBank,
  freshNumber,
  standInBanks,
} from './bank-fixtures';
import { expectAccessible, signUpRecipient } from './helpers';
import {
  approveInApprovals,
  enrolOwner,
  secondOwner,
  sql,
} from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { photo } from './report-photos';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Moving an older account to You collect (board batch 50, approved 1 Jan 2027; ADR-0016's amendment). The
// screens are answered here in the server's shapes; the last test is the whole journey over the real API.

test.describe.configure({ timeout: 240_000 });

const LEAD = 'Let supporters pay right on your page';
const OFFER = {
  state: 'offered',
  id: '01a2d0b5-62b0-73a1-b650-412b36617268',
  lastDay: '2027-01-15',
  takingTips: true,
  blocked: null,
  limits: {
    waitHours: 24,
    allowanceMinor: '5000000',
    firstWithdrawalMinor: '5000000',
    dailyMinor: '20000000',
  },
} satisfies CollectMoveView;

/** What the next reads of the offer answer. */
async function offers(page: Page) {
  let view: CollectMoveView = OFFER;
  await page.route('**/v1/me/collect/move', (route) =>
    route.fulfill({ json: { data: view } }),
  );
  return (next: CollectMoveView) => {
    view = next;
  };
}

/** An older account nobody can tip: its setup was never finished, which Withdraw says too. */
async function restricted(page: Page) {
  await page.route('**/v1/me/withdrawal-quote*', (route) =>
    route.fulfill({
      json: {
        data: {
          state: 'setup_needed',
          requirementsDue: ['individual.id_number'],
          inReview: false,
        },
      },
    }),
  );
  await page.route('**/v1/me/payment-account', (route) =>
    route.fulfill({
      json: {
        data: {
          enabled: true,
          environment: 'sandbox',
          status: 'RESTRICTED',
          chargesEnabled: false,
          payoutsEnabled: false,
          feeCollector: null,
          requirementsDue: ['individual.id_number'],
          lastSyncedAt: null,
          collecting: false,
        },
      },
    }),
  );
}

const at = (page: Page) => page.locator('main.dr');
const heading = (page: Page, name: string) =>
  at(page).getByRole('heading', { name, exact: true });

test('Home offers the move once, and putting it away keeps it away', async ({
  page,
}, testInfo) => {
  const shots = (name: string) => photo(page, name, testInfo.project.name);
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const answer = await offers(page);

  await page.goto('/dashboard');
  const card = page.getByTestId('move-offer');
  await expect(card).toContainText(LEAD);
  await expect(card).toContainText('It’s the easier way to get tipped.');
  await expectAccessible(page);
  await shots('move-home');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('body')).not.toBeFocused();
  await page.reload();
  await expect(at(page).getByText('Your page is live')).toBeVisible();
  await expect(card).toHaveCount(0);

  // Someone nobody can tip: the offer is how they start, in place of the older account's step.
  answer({ ...OFFER, id: OFFER.id.replace('01a2', '01a3'), takingTips: false });
  await restricted(page);
  await page.reload();
  await expect(card).toContainText('Start taking tips on your page');
  await expect(at(page)).not.toContainText('Confirm who you are');
  // Never "Add your bank: Done" beside a card that asks for one.
  await expect(at(page)).not.toContainText('Add your bankDone');
  await shots('move-home-start');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(
    at(page).locator('a[href="/dashboard/collecting"]').first(),
  ).toBeVisible();
  await shots('move-home-step');
});

test('the page says what they gain, and what stops it', async ({
  page,
}, testInfo) => {
  const shots = (name: string) => photo(page, name, testInfo.project.name);
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const answer = await offers(page);
  const open = async (view: CollectMoveView, title: string, name: string) => {
    answer(view);
    await page.goto('/dashboard/collecting');
    await expect(heading(page, title)).toBeVisible();
    await expectAccessible(page);
    await shots(name);
  };

  await open(OFFER, LEAD, 'move-what');
  await expect(at(page).getByText('Recommended')).toBeVisible();
  await expect(at(page)).toContainText(
    'New tips arrive after 24 hours, and the first ₦50,000 straight away. Withdraw up to ₦50,000 the first time, then ₦200,000 a day.',
  );
  // The one-way change is said beside the button that makes it, not here.
  await expect(at(page)).not.toContainText(
    /one-way|can’t be undone|switch back/,
  );

  await restricted(page);
  await open({ ...OFFER, takingTips: false }, LEAD, 'move-what-start');
  await expect(page.getByText('Confirm who you are')).toHaveCount(0);
  await expect(at(page)).toContainText('Nobody can tip you yet.');
  await open(
    { ...OFFER, blocked: 'PAYOUT_IN_PROGRESS' },
    'Not just yet',
    'move-blocked',
  );
  await expect(
    at(page).getByRole('link', { name: 'See my withdrawals' }),
  ).toBeVisible();
  await open({ state: 'ended' }, 'This offer has ended', 'move-ended');
  await open({ state: 'none' }, 'Nothing to set up', 'move-none');
  await expect(at(page).getByRole('button', { name: 'Set it up' })).toHaveCount(
    0,
  );
});

test('on a phone the chosen bank’s name stands clear of its badge @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await offers(page);
  await standInBanks(page);
  await page.goto('/dashboard/collecting');
  await at(page).getByRole('button', { name: 'Set it up' }).click();
  const form = at(page).getByRole('region', { name: 'Add bank account' });
  await form.getByRole('button', { name: /^Bank/ }).click();
  const sheet = form.getByRole('dialog', { name: 'Choose your bank' });
  await sheet
    .getByRole('combobox', { name: 'Search your bank' })
    .fill('zenith');
  await sheet.getByRole('option', { name: 'Zenith Bank', exact: true }).click();
  await expect(sheet).toBeHidden();
  const edges = await form.locator('.bank-picker__field').evaluate((field) => {
    const box = (one: string) =>
      field.querySelector(one)!.getBoundingClientRect();
    return {
      badge: box('.bank-badge').right,
      name: box('.bank-picker__value').left,
    };
  });
  expect(edges.name).toBeGreaterThan(edges.badge);
  if (process.env.REPORT_SHOTS)
    await page.screenshot({
      path: `${process.env.REPORT_SHOTS}/move-bank-phone.png`,
      fullPage: true,
    });
});

test('staff see every older account, and what they can do about each', async ({
  page,
  context,
}, testInfo) => {
  const shots = async (name: string) => {
    if (!process.env.REPORT_SHOTS) return;
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.screenshot({
        path: `${process.env.REPORT_SHOTS}/${name}-${width}.png`,
        fullPage: true,
      });
    }
  };
  await enrolOwner(page, testInfo);
  const row = (handle: string, name: string) => ({
    profileId: `01a2d0b5-62b0-73a1-b650-${handle.padEnd(12, '0').slice(0, 12)}`,
    handle,
    name,
    takingTips: true,
    blocked: null,
    offer: null,
    waiting: null,
  });
  const list: OpsOlderAccounts = {
    open: true,
    total: 5,
    rows: [
      row('ada', 'Ada Okafor'),
      { ...row('bola', 'Bola Ade'), takingTips: false },
      {
        ...row('chidi', 'Chidi Cuts'),
        waiting: { requestId: OFFER.id, askedAt: '2027-01-01T10:00:00.000Z' },
      },
      {
        ...row('dayo', 'Dayo Plays'),
        offer: {
          id: OFFER.id,
          offeredAt: '2027-01-01T10:00:00.000Z',
          lastDay: '2027-01-15',
        },
      },
      { ...row('ebun', 'Ebun Bakes'), blocked: 'COLLECT_MOVE_HAS_TIPS' },
    ],
  };
  await page.route('**/v1/ops/older-accounts', (route) =>
    route.fulfill({ json: { data: list } }),
  );
  for (const look of ['today', 'new']) {
    if (look === 'new')
      await context.addCookies([
        // OPS_REDESIGN_COOKIE in apps/web/src/lib/ops-redesign.ts.
        { name: 'tm-redesign-ops', value: '1', url: WEB_ORIGIN },
      ]);
    await page.goto('/ops/older-accounts');
    const rows = page.getByTestId('older-account');
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(0)).toContainText('Can move');
    await expect(rows.nth(1)).toContainText('Nobody can tip them yet');
    await expect(rows.nth(2)).toContainText('Waiting for a second person');
    await expect(rows.nth(3)).toContainText(
      'Offered 1 January, ends 15 January',
    );
    await expect(rows.nth(4)).toContainText(
      'Not now: they have had tips on it',
    );
    await expect(
      page.getByRole('button', { name: /^Offer a move: @\w+$/ }),
    ).toHaveCount(2);
    await expectAccessible(page);
    await shots(`ops-older-${look}`);
    await rows
      .nth(0)
      .getByRole('button', { name: 'Offer a move: @ada' })
      .click();
    await expect(page.getByTestId('older-offer')).toContainText('They decide.');
    // True of an account that has had tips as well (`collect_move_balances`).
    await expect(page.getByTestId('older-offer')).toContainText(
      'Any money on the older account goes with them, by itself.',
    );
    await expectAccessible(page);
    await shots(`ops-older-offer-${look}`);
  }
});

const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
       FROM unnest(ARRAY['you_collect', 'collect_moves']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );

const hintOf = (email: string) => {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

/** The newest bank-account code email to this address that isn't one already used. */
async function bankCode(page: Page, email: string, used: string[] = []) {
  const inbox = await page.context().newPage();
  try {
    let found = '';
    await expect(async () => {
      await inbox.goto('/dev/inbox');
      const mails = await inbox
        .getByRole('article')
        .filter({ hasText: hintOf(email) })
        .filter({ hasText: 'Confirm your TipMe bank account' })
        .allTextContents();
      found = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
      expect(found).not.toBe('');
      expect(used).not.toContain(found);
    }).toPass({ timeout: 20_000 });
    return found;
  } finally {
    await inbox.close();
  }
}

test('@alone staff offer a move, and adding their own bank finishes it', async ({
  page,
  browser,
}, testInfo) => {
  const shots = (name: string) => photo(page, name, testInfo.project.name);
  // Signed up with You collect off, as every older account was.
  const who = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  // The account of its own that an older sign-up was given; no tip ever reached it.
  await sql(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status, charges_enabled, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'mock', 'sandbox', $2, 'ACTIVE', true, now(), now()
       FROM profiles WHERE handle_lower = $1`,
    [who.handle.toLowerCase(), `acct_${who.handle}`],
  );
  const first = await secondOwner(browser, testInfo);
  const second = await secondOwner(browser, testInfo);
  await setSwitches(true);
  try {
    // The API reads its switches again within 15 seconds.
    await expect
      .poll(
        async () =>
          (
            await (
              await first.page.request.get(
                `${API_ORIGIN}/v1/ops/older-accounts`,
              )
            ).json()
          ).data?.open,
        { timeout: 30_000 },
      )
      .toBe(true);

    const staff = first.page;
    await staff.goto('/ops/older-accounts');
    const row = staff
      .getByTestId('older-account')
      .filter({ hasText: `@${who.handle}` });
    await row
      .getByRole('button', { name: `Offer a move: @${who.handle}` })
      .click();
    const box = staff.getByTestId('older-offer');
    await box
      .getByLabel(`Why offer @${who.handle} a move?`)
      .fill('Never tipped, and asked us by email');
    await box.getByRole('button', { name: 'Ask for approval' }).click();
    await expect(row).toContainText('Waiting for a second person');
    expect(
      (await approveInApprovals(second.page, second, `@${who.handle}`)).ok(),
    ).toBe(true);
    await staff.reload();
    await expect(row).toContainText(/Offered .+, ends /);

    await page.goto('/dashboard');
    await page
      .getByTestId('move-offer')
      .getByRole('link', { name: 'See how' })
      .click();
    await at(page).getByRole('button', { name: 'Set it up' }).click();
    const form = at(page).getByRole('region', { name: 'Add bank account' });
    const enter = async (bankHas: string, used: string[] = []) => {
      const number = freshNumber();
      await bankNameIs(number, bankHas);
      await form.getByLabel('First name').fill('Ada');
      await form.getByLabel('Last name').fill('Okafor');
      await chooseBank(form, 'guaranty', 'Pretend Guaranty Bank');
      await form.getByLabel('Account number').fill(number);
      await shots(used.length ? 'move-bank-again' : 'move-bank');
      await form.getByRole('button', { name: 'Continue' }).click();
      await expect(form.getByText(`Is this you? ${bankHas}`)).toBeVisible();
      await form.getByRole('button', { name: 'Confirm' }).click();
      await expect(form.getByText('It’s a one-way change.')).toBeVisible();
      const code = await bankCode(page, who.email, used);
      await form.getByLabel('6-digit code').fill(code);
      return code;
    };
    const finish = form.getByRole('button', { name: 'Add bank and finish' });
    const mode = async () =>
      (
        await sql<{ mode: string | null }>(
          'SELECT collection_mode AS mode FROM profiles WHERE handle_lower = $1',
          [who.handle.toLowerCase()],
        )
      )[0]?.mode ?? null;
    const before = await mode();
    expect(before).not.toBe('collect');

    // Somebody else's account moves nothing.
    const used = await enter('NGOZI BALOGUN');
    await expectAccessible(page);
    await shots('move-code');
    await finish.click();
    await expect(
      heading(page, 'This account is in another name'),
    ).toBeVisible();
    await expect(at(page)).toContainText('It says NGOZI BALOGUN.');
    expect(await mode()).toBe(before);
    await expectAccessible(page);
    await shots('move-another-name');
    await at(page).getByRole('button', { name: 'Try another account' }).click();

    await enter('ADA OKAFOR', [used]);
    await finish.click();
    await expect(
      at(page).getByRole('heading', {
        name: /^(You’re all set|We’re checking your details)$/,
      }),
    ).toBeVisible();
    expect(await mode()).toBe('collect');
    await expectAccessible(page);
    await shots('move-finished');

    await at(page).getByRole('link', { name: 'Go to Home' }).click();
    await expect(at(page)).toContainText('New tips are collected by TipMe');
    await expect(page.getByTestId('move-offer')).toHaveCount(0);
    await shots('move-home-finished');
    await staff.reload();
    await expect(staff.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(staff.getByText('Loading the older accounts')).toHaveCount(0);
    await expect(row).toHaveCount(0);
  } finally {
    await setSwitches(false);
    await first.context.close();
    await second.context.close();
  }
});
