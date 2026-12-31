import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { businessOnlyOwner } from './business-signup-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Settings behind dashboard_redesign (approved on the review board, 24 Dec 2026).
// Behaviour only: how it looks is checked by eye on the pull request's pictures. Name, links, the
// page switch, the thank-you and the notification choices are saved on the real server; codes, the
// plan, the PIN and devices are answered here in the server's shapes.

const PHONE = { width: 390, height: 844 };
const main = (page: Page) => page.locator('main.dr');
const sheet = (page: Page) => page.locator('.dr-setsheet');
const toast = (page: Page, words: string | RegExp) =>
  expect(page.locator('.dr-toast').filter({ hasText: words })).toBeVisible();

async function openSettings(page: Page, testInfo: TestInfo, hash = '') {
  const who = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/help');
  await page.goto(`/dashboard/settings${hash}`);
  await expect(main(page).locator('.dr-set')).toBeVisible();
  return who;
}

test('A phone opens a list that says what is set, a part, and back @mobile', async ({
  page,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  const { handle } = await openSettings(page, testInfo);
  const list = main(page).getByRole('navigation', { name: 'Settings' });
  await expect(list.getByRole('link')).toHaveCount(9);
  await expect(list.getByRole('link', { name: /^Bank account/ })).toContainText(
    'Not added yet',
  );
  await expect(list.getByRole('link', { name: /^My page/ })).toContainText(
    'Live',
  );
  await list.getByRole('link', { name: /^Notifications/ }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Notifications' }),
  ).toBeFocused();
  expect(await fitsViewport(page)).toBe(true);
  await main(page).getByRole('link', { name: 'Settings' }).click();
  await expect(main(page)).toContainText(`@${handle}`);
  await expect(list.getByRole('link')).toHaveCount(9);
  // Campaigns have a page of their own; this leads to it.
  const campaigns = list.getByRole('link', { name: /^Campaigns/ });
  await expect(campaigns).toContainText('None yet');
  await campaigns.click();
  await expect(page).toHaveURL('/dashboard/campaigns');
});

test('A computer keeps the list beside the part, and old links open the right one', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo);
  const nav = main(page).getByRole('navigation', { name: 'Settings' });
  // In the menu above on a computer, so not here too.
  await expect(nav.getByRole('link', { name: 'Campaigns' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'My page' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await nav.getByRole('link', { name: 'Plan' }).click();
  await expect(main(page)).toContainText('Side by side');
  await page.goto('/dashboard/settings#recovery');
  await expect(sheet(page)).toContainText('Recovery email');
  // Another address closes the sheet it came with.
  await page.goto('/dashboard/settings#emails');
  await expect(sheet(page)).toHaveCount(0);
  await expect(main(page)).toContainText('When a tip arrives');
});

test('Name and bio are saved, and the preview says them @mobile', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#page');
  await main(page)
    .getByRole('button', { name: /^Name and bio/ })
    .click();
  await sheet(page).getByLabel('Name', { exact: true }).fill('');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(sheet(page).getByLabel('Name', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await sheet(page).getByLabel('Name', { exact: true }).fill('Adaeze Okon');
  await sheet(page).getByLabel('What you do').fill('Hair stylist');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await toast(page, 'Saved');
  await expect(sheet(page)).toHaveCount(0);
  const says = main(page).getByRole('region', { name: 'What your page says' });
  await expect(says).toContainText('Adaeze Okon');
  await expect(says).toContainText('Hair stylist');
  await page.reload();
  await expect(says).toContainText('Hair stylist');
});

test('Links: a short one is made whole, a wrong one is explained, and one is removed @mobile', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#links');
  const field = sheet(page).getByLabel('Add a link');
  const add = sheet(page).getByRole('button', { name: 'Add link' });
  await field.fill('mysite.example');
  await add.click();
  await expect(sheet(page).getByRole('alert')).toContainText(
    'Your own website comes with Pro.',
  );
  await field.fill('instagram.com/adaeze.hair');
  await add.click();
  await toast(page, 'Instagram added');
  await expect(sheet(page)).toContainText('1 of 3');
  await expect(sheet(page)).toContainText('instagram.com/adaeze.hair');
  // A link opens by itself, where its address is put right or the link goes.
  const change = sheet(page).getByRole('button', { name: 'Change Instagram' });
  await change.click();
  await expect(
    sheet(page).getByRole('heading', { name: 'Instagram' }),
  ).toBeFocused();
  await sheet(page).getByRole('button', { name: 'Back to your links' }).click();
  await expect(change).toBeFocused();
  await change.click();
  const address = sheet(page).getByLabel('Address');
  await expect(address).toHaveValue('instagram.com/adaeze.hair');
  await address.fill('instagram');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await expect(sheet(page).getByRole('alert')).toContainText(
    'Paste the full link from the app or site.',
  );
  await expect(address).toBeFocused();
  await address.fill('instagram.com/adaeze.okon');
  await sheet(page).getByRole('button', { name: 'Save' }).click();
  await toast(page, 'Instagram saved');
  await expect(sheet(page)).toContainText('instagram.com/adaeze.okon');
  await expect(change).toBeFocused();
  await change.click();
  await sheet(page).getByRole('button', { name: 'Remove link' }).click();
  await toast(page, 'Instagram removed');
  await expect(sheet(page)).toContainText('0 of 3');
});

test('The page goes off and on, and a free page is told what Pro would change', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#page');
  const live = main(page).getByRole('switch', {
    name: 'People can open my page',
  });
  await expect(live).toBeChecked();
  await live.click();
  await toast(page, 'Your page is off');
  await expect(live).not.toBeChecked();
  await live.click();
  await toast(page, 'Your page is live');
  await main(page)
    .getByRole('button', { name: /^Tip amounts/ })
    .click();
  await expect(
    sheet(page).getByRole('link', { name: 'See Pro' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await main(page)
    .getByRole('button', { name: /^Username/ })
    .click();
  await expect(sheet(page)).toContainText('You can change it with Pro.');
});

test('The thank-you survives a look at another part, and is saved', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#yours');
  const nav = main(page).getByRole('navigation', { name: 'Settings' });
  const box = main(page).getByLabel('Message');
  await box.fill('Thank you, you made my week.');
  await nav.getByRole('link', { name: 'Plan' }).click();
  await nav.getByRole('link', { name: 'Your thank-you' }).click();
  await expect(box).toHaveValue('Thank you, you made my week.');
  await expect(main(page).locator('.dr-ty')).toContainText('you made my week');
  await main(page).getByRole('button', { name: 'Save thank-you' }).click();
  await toast(page, 'Thank-you saved');
  await page.reload();
  await expect(box).toHaveValue('Thank you, you made my week.');
});

test('Notifications save as they are tapped, two quick taps both count, and a failed one goes back @mobile', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#notifications');
  const tips = main(page).getByRole('switch', { name: 'Each tip' });
  const news = main(page).getByRole('switch', { name: 'News from TipMe' });
  await expect(tips).toBeVisible();
  // On for everyone until they turn it off (owner, 25 Dec 2026).
  await expect(
    main(page).getByRole('switch', { name: 'Greetings, tips and updates' }),
  ).toHaveAttribute('aria-checked', 'true');
  const [tipsOn, newsOn] = [
    await tips.getAttribute('aria-checked'),
    await news.getAttribute('aria-checked'),
  ];
  const other = (was: string | null) => (was === 'true' ? 'false' : 'true');
  // "Saved" shows after the first of the two saves, so a reload then would cut off the second.
  let saves = 0;
  page.on('response', (response) => {
    if (
      response.request().method() === 'PUT' &&
      response.url().endsWith('/v1/me/notification-preferences')
    )
      saves += 1;
  });
  await tips.click();
  await news.click();
  await toast(page, 'Saved');
  await expect.poll(() => saves).toBe(2);
  await expect(async () => {
    await page.reload();
    await expect(tips).toHaveAttribute('aria-checked', other(tipsOn), {
      timeout: 5_000,
    });
    await expect(news).toHaveAttribute('aria-checked', other(newsOn));
  }).toPass({ timeout: 20_000 });
  await page.route('**/v1/me/notification-preferences', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await tips.click();
  await expect(main(page).getByRole('alert')).toContainText(
    'We couldn’t save that.',
  );
  await expect(tips).toHaveAttribute('aria-checked', other(tipsOn));
});

test('Changing the email: a code from each address, a wrong one is said, the right ones finish', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#security');
  let asked = 0;
  let tried = 0;
  await page.route('**/v1/me/email/code', (route) => {
    if (route.request().method() === 'POST') asked += 1;
    return route.fulfill({ json: { data: { sent: true, signInCode: true } } });
  });
  let body: unknown = null;
  await page.route('**/v1/me/email/confirm', (route) => {
    if (route.request().method() === 'POST')
      body = route.request().postDataJSON();
    tried += 1;
    return tried === 1
      ? route.fulfill({
          status: 400,
          json: { error: { code: 'CODE_INVALID', message: 'x' } },
        })
      : route.fulfill({ json: { data: { email: 'new@example.com' } } });
  });
  await main(page)
    .getByRole('button', { name: /^Email you sign in with/ })
    .click();
  await sheet(page).getByLabel('New email').fill('new@example.com');
  await expect(sheet(page)).toContainText('For 72 hours after');
  await expect(
    sheet(page).getByRole('link', { name: 'Recover your account' }),
  ).toHaveAttribute('href', '/recover');
  await sheet(page)
    .getByRole('button', { name: /^Send a code to / })
    .click();
  const code = sheet(page).getByLabel('Code from your new email');
  await code.fill('111111');
  await sheet(page).getByLabel('Code from your current email').fill('333333');
  await sheet(page).getByRole('button', { name: 'Change email' }).click();
  // Said once, under the second code.
  await expect(sheet(page).getByRole('alert').last()).not.toBeEmpty();
  await sheet(page).getByRole('button', { name: 'New code' }).click();
  await expect.poll(() => asked).toBe(2);
  await code.fill('222222');
  await sheet(page).getByRole('button', { name: 'Change email' }).click();
  await toast(page, 'Your email was changed');
  expect(body).toEqual({
    email: 'new@example.com',
    code: '222222',
    signInCode: '333333',
  });
  await expect(sheet(page)).toHaveCount(0);
});

test('Security: a missing recovery email is pointed out, and other devices are signed out', async ({
  page,
}, testInfo) => {
  const at = new Date().toISOString();
  const device = (id: string, current: boolean, deviceLabel: string) => ({
    id,
    current,
    deviceLabel,
    createdAt: at,
    lastSeenAt: at,
  });
  let list = [
    device('0190a0a0-0000-7000-8000-000000000001', true, 'Chrome on Mac'),
    device('0190a0a0-0000-7000-8000-000000000002', false, 'Safari on iPhone'),
  ];
  await openSettings(page, testInfo, '#page');
  await page.route('**/v1/me/sessions**', (route) => {
    if (route.request().method() !== 'GET') {
      list = list.slice(0, 1);
      return route.fulfill({ json: { data: { revoked: 1 } } });
    }
    return route.fulfill({ json: { data: list } });
  });
  const nav = main(page).getByRole('navigation', { name: 'Settings' });
  await expect(
    nav.getByRole('link', { name: /Sign-in and security/ }),
  ).toContainText('Needs your attention');
  await nav.getByRole('link', { name: /Sign-in and security/ }).click();
  await expect(main(page)).toContainText('Safari on iPhone');
  await main(page)
    .getByRole('button', { name: 'Sign out everywhere else' })
    .click();
  await sheet(page)
    .getByRole('button', { name: 'Sign out the others' })
    .click();
  await toast(page, 'Signed out everywhere else');
  await expect(main(page)).not.toContainText('Safari on iPhone');
});

test('The withdrawal PIN shows only while the server asks for one', async ({
  page,
}, testInfo) => {
  let required = false;
  await page.route('**/v1/me/withdrawal-pin', (route) =>
    route.fulfill({
      json: {
        data: {
          required,
          set: false,
          locked: false,
          triesLeft: 5,
          withdrawalsFrom: null,
          resetFrom: null,
        },
      },
    }),
  );
  await openSettings(page, testInfo, '#security');
  await expect(main(page)).toContainText('Where you’re signed in');
  await expect(
    main(page).getByRole('heading', { name: 'Withdrawal PIN' }),
  ).toHaveCount(0);
  required = true;
  await page.reload();
  await main(page)
    .getByRole('button', { name: /^Set a withdrawal PIN/ })
    .click();
  await expect(sheet(page)).toContainText('PIN');
});

test('The dashboard colour is this browser’s', async ({ page }, testInfo) => {
  await openSettings(page, testInfo, '#device');
  const dark = main(page).getByRole('button', { name: 'Dark' });
  await dark.click();
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
});

test('Closing the account: money first, then only the typed word @mobile', async ({
  page,
}, testInfo) => {
  await openSettings(page, testInfo, '#data');
  let availableMinor = '1234500';
  await page.route('**/v1/me/dashboard', (route) =>
    route.fulfill({
      json: {
        data: {
          currency: 'NGN',
          availableMinor,
          confirmingMinor: '0',
          keptMinor: '0',
          onItsWayMinor: '0',
          refundHeldMinor: '0',
          today: '0',
          yesterday: '0',
          thisWeek: '0',
          lastWeek: '0',
          last7Days: [],
          withdrawalsAvailable: true,
          tipFeeWaiver: null,
        },
      },
    }),
  );
  let closed = 0;
  await page.route('**/v1/me/account**', (route) => {
    closed += 1;
    return route.fulfill({ json: { data: {} } });
  });
  const open = main(page).getByRole('button', { name: 'Close my account' });
  await open.click();
  await expect(sheet(page)).toContainText('Withdraw your money first');
  await expect(sheet(page)).toContainText('₦12,345');
  await page.keyboard.press('Escape');
  availableMinor = '0';
  await open.click();
  await sheet(page).getByLabel('Type CLOSE to confirm').fill('close it');
  await sheet(page).getByRole('button', { name: 'Close my account' }).click();
  await expect(sheet(page).getByRole('alert')).toContainText(
    'Type CLOSE to confirm.',
  );
  expect(closed).toBe(0);
  // Then the code from the account's own email, before anything closes.
  await page.unroute('**/v1/me/account**');
  const bodies: unknown[] = [];
  await page.route('**/v1/me/account**', (route) => {
    if (route.request().url().endsWith('/close-code'))
      return route.fulfill({ status: 202, json: { data: { sent: true } } });
    bodies.push(route.request().postDataJSON());
    return route.fulfill({
      status: 400,
      json: { error: { code: 'CODE_INVALID', message: 'x' } },
    });
  });
  await sheet(page).getByLabel('Type CLOSE to confirm').fill('CLOSE');
  await sheet(page).getByRole('button', { name: 'Close my account' }).click();
  const code = sheet(page).getByLabel('6-digit code');
  await expect(code).toBeFocused();
  expect(bodies).toEqual([]);
  await code.fill('123456');
  await sheet(page).getByRole('button', { name: 'Close my account' }).click();
  await expect(sheet(page).getByRole('alert')).toContainText(
    'That code isn’t right',
  );
  expect(bodies).toEqual([{ confirm: 'DELETE', emailCode: '123456' }]);
  await sheet(page).getByRole('button', { name: 'Keep my account' }).click();
  await expect(sheet(page)).toHaveCount(0);
});

// A login with a business and no page (the board's "Business only, no page", approved 25 Dec 2026).
async function openPageless(page: Page, testInfo: TestInfo, hash = '') {
  const owner = await businessOnlyOwner(page, testInfo);
  await redesignOn(page);
  // The daily referral summary is listed only while referrals are on.
  await page.route('**/v1/referrals/config', (route) =>
    route.fulfill({ json: { data: { deviceMatch: false } } }),
  );
  await page.goto('/dashboard/help');
  await page.goto(`/dashboard/settings${hash}`);
  await expect(
    main(page).getByRole('heading', { name: 'Ways in' }),
  ).toBeVisible({ timeout: 20_000 });
  return owner;
}

test('With a business and no page: only what belongs to the login, and its own menu @mobile', async ({
  page,
}, testInfo) => {
  const owner = await openPageless(page, testInfo);
  await expect(main(page)).toContainText(owner.email);
  await expect(
    main(page).getByRole('heading', { name: 'Where you’re signed in' }),
  ).toBeVisible();
  // TipMe's updates reach every account, so the way to stop them is here too.
  await expect(
    main(page).getByRole('switch', { name: 'Greetings, tips and updates' }),
  ).toBeVisible();
  // Nothing about a page, a plan or tips to take out.
  for (const name of ['Show my email on my page', 'Each tip'])
    await expect(main(page).getByRole('switch', { name })).toHaveCount(0);
  await expect(
    main(page).getByRole('navigation', { name: 'Settings', exact: true }),
  ).toHaveCount(0);
  const menu = main(page).getByRole('navigation', {
    name: testInfo.project.name === 'mobile' ? 'Main, bottom' : 'Main',
    exact: true,
  });
  await expect(menu.getByRole('link', { name: 'Business' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  for (const name of ['Home', 'Tips', 'Withdraw', 'My QR'])
    await expect(menu.getByRole('link', { name })).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
});

test('With no page: the referral summary is saved as it is tapped, and the others are kept', async ({
  page,
}, testInfo) => {
  await openPageless(page, testInfo);
  const summary = main(page).getByRole('switch', {
    name: 'Daily referral summary',
  });
  const was = await summary.getAttribute('aria-checked');
  const sent = page.waitForRequest(
    (request) =>
      request.url().endsWith('/v1/me/notification-preferences') &&
      request.method() === 'PUT',
  );
  await summary.click();
  expect((await sent).postDataJSON()).toMatchObject({
    referralSummaryEmails: was !== 'true',
    tipEmails: expect.any(Boolean),
  });
  await toast(page, 'Saved');
  await page.reload();
  await expect(summary).toHaveAttribute(
    'aria-checked',
    was === 'true' ? 'false' : 'true',
  );
});

test('With no page: old links open their sheet, with nothing about a bank', async ({
  page,
}, testInfo) => {
  await openPageless(page, testInfo, '#recovery');
  await expect(sheet(page)).toContainText('A second way in');
  await page.goto('/dashboard/settings#contact');
  await expect(sheet(page)).toContainText('Change your email');
  await expect(sheet(page)).not.toContainText('bank');
});

test('With no page: “Start my page” makes one, and Settings becomes the full one @mobile', async ({
  page,
}, testInfo) => {
  const owner = await openPageless(page, testInfo);
  await main(page).getByRole('button', { name: 'Start my page' }).click();
  const username = sheet(page).getByLabel('Username');
  await username.fill('a b');
  await expect(sheet(page).getByRole('alert')).not.toBeEmpty();
  await expect(
    sheet(page).getByRole('button', { name: 'Claim username' }),
  ).toBeDisabled();
  await username.fill(owner.handle);
  await expect(
    sheet(page).getByText(`@${owner.handle} is yours if you want it.`),
  ).toBeVisible();
  await sheet(page)
    .getByRole('button', { name: `Claim @${owner.handle}` })
    .click();
  await page.waitForURL(/\/dashboard\/welcome$/);
  await page.goto('/dashboard/settings');
  await expect(main(page).locator('.dr-set')).toBeVisible({ timeout: 20_000 });
  await expect(
    main(page).getByRole('button', { name: 'Start my page' }),
  ).toHaveCount(0);
});
