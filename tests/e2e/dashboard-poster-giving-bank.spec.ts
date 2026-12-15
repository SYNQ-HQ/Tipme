import { expect, test, type Page, type Route } from '@playwright/test';
import { standInBanks } from './bank-fixtures';
import { setPosterSwitch } from './poster-switch';
import {
  atBothWidths,
  freshLoad,
  openRow,
  personAt,
  PHONE,
} from './giving-poster-setup';

// The poster "Your organisation's bank" behind the dashboard_poster switch (the Giving board's G13,
// approved 15 Dec 2026): under the Giving home's "Set up.", the bank card and its state. Every read,
// the owner-only rule, the bank-name check, the emailed code, the save, its refusals and the 24-hour
// wait are today's (useSettlementBank). Every money request here stands in for the server in its
// shapes: nothing reaches a bank or our payment partner.
//
// @alone: the switch changes the dashboard for every account on the lane. Serial: switch off first.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: PHONE });

const BANK = {
  bankName: 'Guaranty Trust Bank',
  last4: '6789',
  nameCheck: 'matched',
  heldUntil: null,
  settingUp: false,
};
const STATES = {
  none: null,
  checking: { ...BANK, nameCheck: 'review' },
  setting: { ...BANK, settingUp: true },
  ready: BANK,
  partial: { ...BANK, nameCheck: 'approved' },
  held: { ...BANK, heldUntil: new Date(Date.now() + 86_400_000).toISOString() },
} as const;
type State = keyof typeof STATES;

const refusal = (code: string, status = 409) => ({
  status,
  json: { error: { code, message: code, reference: 'r' } },
});

/**
 * Answers the bank card's calls: the read by `state()` (held while it is 'loading'), the name check
 * (found), the code (sent) and the save (refused with `saveRefusal()`, or saved as the ready bank).
 */
async function standIn(
  page: Page,
  state: () => State | 'loading',
  saveRefusal: () => string | null = () => null,
) {
  await standInBanks(page);
  const calls: { resolve: number; code: number; save: unknown[] } = {
    resolve: 0,
    code: 0,
    save: [],
  };
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/settlement/bank**', async (route: Route) => {
    const request = route.request();
    const url = request.url();
    if (url.includes('/bank/resolve')) {
      calls.resolve += 1;
      return route.fulfill({
        json: {
          data: { resolved: true, accountName: 'GRACE ASSEMBLY TRUSTEES' },
        },
      });
    }
    if (url.includes('/bank/code')) {
      calls.code += 1;
      return route.fulfill({ json: { data: { sent: true } } });
    }
    if (request.method() === 'PUT') {
      calls.save.push(request.postDataJSON());
      const code = saveRefusal();
      return route.fulfill(code ? refusal(code) : { json: { data: BANK } });
    }
    const now = state();
    if (now === 'loading') await held;
    return route.fulfill({
      json: { data: STATES[now === 'loading' ? 'none' : now] },
    });
  });
  return { calls, release };
}

const ROW = 'Your organisation’s bank';

test("@alone with the switch off, the bank card is today's", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await standIn(page, () => 'ready');
  const { organisationId } = await personAt(page, testInfo);
  await page.goto(`/dashboard/giving?org=${organisationId}`);
  const card = page.locator('section.giving-section#bank');
  await expect(card.getByTestId('giving-bank')).toHaveAttribute(
    'data-state',
    'ready',
  );
  await expect(card.locator('.tm-slip')).toContainText(
    'Guaranty Trust Bank ••6789',
  );
  await expect(page.locator('.dpgu')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone owner adds a bank: the picker, the name found, the code, a refusal, then the name refused', async ({
    page,
  }, testInfo) => {
    let state: State | 'loading' = 'loading';
    let refuse: string | null = 'PAYOUT_DESTINATION_REFUSED';
    const stand = await standIn(
      page,
      () => state,
      () => refuse,
    );
    const { organisationId } = await personAt(page, testInfo);
    await page.goto(`/dashboard/giving?org=${organisationId}#bank`);
    const panel = await openRow(page, ROW, 'bank');
    // G13.12: loading.
    await expect(panel.getByText('Loading your bank account')).toBeAttached();
    await atBothWidths(page, 'g13-12-loading');
    state = 'none';
    stand.release();

    // G13.1: none yet, the form open.
    await expect(panel).toContainText(
      'The account your organisation’s gifts are paid out to.',
    );
    const slip = panel.getByTestId('giving-bank');
    await expect(slip).toHaveAttribute('data-state', 'none');
    await expect(slip).toContainText('No bank account yet');
    await expect(slip).toContainText(
      'Add an account in your registered name. Gifts are paid out to it.',
    );
    // The bank picker: on a phone, "Choose your bank" with Popular and All banks; Escape closes it.
    const trigger = panel.getByRole('button', { name: 'Bank' });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'Choose your bank' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('group', { name: 'Popular' })).toBeVisible();
    await expect(
      sheet.getByRole('group', { name: 'All banks, A to Z' }),
    ).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await sheet
      .getByRole('combobox', { name: 'Search your bank' })
      .fill('guaranty');
    await sheet.getByRole('option', { name: 'Guaranty Trust Bank' }).click();
    await expect(trigger).toContainText('Guaranty Trust Bank');
    const number = panel.getByLabel('Account number');
    await number.fill('01234');
    await expect(panel).toContainText('5 of 10');
    await atBothWidths(page, 'g13-1-none');

    // G13.2: the bank's own name for the account, read once.
    await number.fill('0123456789');
    await expect(panel.getByLabel('Name on the account')).toHaveValue(
      'GRACE ASSEMBLY TRUSTEES',
    );
    expect(stand.calls.resolve).toBe(1);
    await atBothWidths(page, 'g13-2-found');

    // G13.3: the emailed code.
    await panel.getByRole('button', { name: 'Email me a code' }).click();
    await expect(panel).toContainText(
      'We’ve sent a code to your email. Enter it to save this bank account.',
    );
    expect(stand.calls.code).toBe(1);
    await panel.getByLabel('6-digit code').fill('123456');
    await atBothWidths(page, 'g13-3-code');

    // G13.4: a refusal that spends the code: back to the account, "Not saved".
    await panel.getByRole('button', { name: 'Save bank account' }).click();
    const notSaved = panel.getByTestId('giving-bank-not-saved');
    await expect(notSaved).toContainText('Not saved');
    await expect(notSaved).toContainText(
      'We couldn’t accept this bank account. Check the details, or try another. You’ll need a new code to try again.',
    );
    expect(stand.calls.save).toEqual([
      {
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'GRACE ASSEMBLY TRUSTEES',
        emailCode: '123456',
      },
    ]);
    await atBothWidths(page, 'g13-4-error');

    // G13.6: a name that isn't the registered name: refused, the number cleared.
    refuse = 'GIVING_BANK_NAME_MISMATCH';
    await panel.getByRole('button', { name: 'Email me a code' }).click();
    await panel.getByLabel('6-digit code').fill('654321');
    await panel.getByRole('button', { name: 'Save bank account' }).click();
    await expect(slip).toHaveAttribute('data-state', 'refused');
    await expect(slip).toContainText('That bank account wasn’t added');
    await expect(number).toHaveValue('');
    await atBothWidths(page, 'g13-6-refused');
  });

  test('@alone the bank’s states: checking, being set up, ready, accepted by staff, the 24-hour wait', async ({
    page,
  }, testInfo) => {
    let state: State = 'checking';
    await standIn(
      page,
      () => state,
      () => 'GIVING_BANK_NAME_MISMATCH',
    );
    const { organisationId } = await personAt(page, testInfo);
    const show = async (next: State, photo: string, words: RegExp) => {
      state = next;
      await freshLoad(page, `/dashboard/giving?org=${organisationId}#bank`);
      const panel = await openRow(page, ROW, 'bank');
      const slip = panel.getByTestId('giving-bank');
      await expect(slip).toContainText('Guaranty Trust Bank ••6789');
      await expect(slip).toContainText(words);
      await expect(
        panel.getByRole('button', { name: 'Change bank account' }),
      ).toBeVisible();
      await atBothWidths(page, photo);
      return panel;
    };
    await show('checking', 'g13-7-checking', /We’re checking this bank’s name/);
    await show(
      'setting',
      'g13-8-setting',
      /We’re still setting up this bank account/,
    );
    const ready = await show(
      'ready',
      'g13-9-ready',
      /The name on this account matches your registered name\./,
    );
    // Change bank account opens the form; Cancel puts it away.
    await ready.getByRole('button', { name: 'Change bank account' }).click();
    await expect(ready.getByLabel('Account number')).toBeVisible();
    // A new account whose name is refused while one is on file: today's refusal still says why.
    await ready.getByRole('button', { name: 'Bank' }).click();
    const sheet = page.getByRole('dialog', { name: 'Choose your bank' });
    await sheet
      .getByRole('combobox', { name: 'Search your bank' })
      .fill('guaranty');
    await sheet.getByRole('option', { name: 'Guaranty Trust Bank' }).click();
    await ready.getByLabel('Account number').fill('0123456789');
    await expect(ready.getByLabel('Name on the account')).toHaveValue(
      'GRACE ASSEMBLY TRUSTEES',
    );
    await ready.getByRole('button', { name: 'Email me a code' }).click();
    await ready.getByLabel('6-digit code').fill('123456');
    await ready.getByRole('button', { name: 'Save bank account' }).click();
    await expect(ready.getByTestId('giving-bank-refused')).toContainText(
      'That bank account wasn’t added',
    );
    await expect(ready.getByLabel('Account number')).toHaveValue('');
    await ready.getByRole('button', { name: 'Cancel' }).click();
    await expect(ready.getByLabel('Account number')).toHaveCount(0);
    await show(
      'partial',
      'g13-10-partial',
      /We checked the name on this account against your registered name and accepted it\./,
    );
    await show(
      'held',
      'g13-11-held',
      /A new bank account waits 24 hours before withdrawals go to it/,
    );
  });

  test('@alone Finance: none yet, read only', async ({ page }, testInfo) => {
    await standIn(page, () => 'none');
    const { organisationId } = await personAt(page, testInfo, {
      role: 'finance',
    });
    await page.goto(`/dashboard/giving?org=${organisationId}#bank`);
    const panel = await openRow(page, ROW, 'bank');
    await expect(panel.getByTestId('giving-bank')).toContainText(
      'No bank account has been added yet.',
    );
    await expect(panel).toContainText(
      'Only the owner can add or change the bank account.',
    );
    await expect(panel.locator('form')).toHaveCount(0);
    await expect(panel.getByRole('button')).toHaveCount(0);
    await atBothWidths(page, 'g13-5-others');
  });
});
