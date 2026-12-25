import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Referrals, lost pages, Help and What's new (batch 4, approved 24 Dec 2026).

test.slow();

const code = () => `E${randomUUID().replace(/-/g, '').slice(0, 7)}`;
const mine = (extra: object = {}) => ({
  code: 'ADAEZE',
  codeActive: true,
  link: 'https://usetipme.xyz/r/ADAEZE',
  counts: { signedUp: 3, pageLive: 2, firstTip: 1, qualified: 0 },
  ...extra,
});
const answer = (page: Page, data: object) =>
  page.route('**/v1/referrals/me', (route) =>
    route.fulfill({ json: { data } }),
  );

test('Referrals shows the account’s own link, its code and counts, and copies the whole address @mobile', async ({
  page,
  context,
}, testInfo) => {
  if (testInfo.project.name !== 'mobile')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/referrals');
  const main = page.locator('main.dr');
  await expect(
    main.getByRole('heading', { name: 'Referrals', level: 1 }),
  ).toBeVisible();
  const invite = main.getByRole('region', { name: 'Your invite link' });
  await expect(invite).toContainText(/\/r\/\w+/);
  await expect(invite).not.toContainText('https://');
  await expect(
    invite.getByRole('img', { name: 'QR code for your invite link' }),
  ).toBeVisible();
  await expect(main.getByText('Reached the tipping milestone')).toBeVisible();
  await expect(main).not.toContainText('People you brought in');
  await expectAccessible(page);
  if (testInfo.project.name === 'mobile') return;
  await invite.getByRole('button', { name: 'Copy your invite link' }).click();
  await expect(main.getByText('Link copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^https?:\/\/.+\/r\/\w+$/,
  );
  const saved = page.waitForEvent('download');
  await invite.getByRole('button', { name: 'Download QR code' }).click();
  expect((await saved).suggestedFilename()).toMatch(
    /^tipme-referral-\w+\.png$/,
  );
});

test('a link switched off has nothing to copy, share or scan', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await answer(page, mine({ codeActive: false }));
  await page.goto('/dashboard/referrals');
  const main = page.locator('main.dr');
  await expect(main.getByText('Your link is switched off')).toBeVisible();
  await expect(main.getByRole('button', { name: /Copy|Share|QR/ })).toHaveCount(
    0,
  );
  await expect(main.getByRole('img', { name: /QR code/ })).toHaveCount(0);
  // The people already counted stay counted.
  await expect(main.locator('.dr-tile').first()).toContainText('3');
});

test('a brand rep picks people by stage, and an empty stage offers everyone', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  const at = (day: number) => `2026-12-${day}T10:00:00Z`;
  await answer(
    page,
    mine({
      people: [
        {
          name: 'ada_bakes',
          kind: 'person',
          stage: 'first_tip',
          signedUpAt: at(10),
          pageLiveAt: at(12),
          firstTipAt: at(18),
          qualifiedAt: null,
        },
        {
          name: null,
          kind: 'person',
          stage: 'signed_up',
          signedUpAt: at(11),
          pageLiveAt: null,
          firstTipAt: null,
          qualifiedAt: null,
        },
      ],
    }),
  );
  await page.goto('/dashboard/referrals');
  const people = page.getByRole('region', { name: 'People you brought in' });
  await expect(people.getByRole('listitem')).toHaveCount(2);
  await expect(people).toContainText('Got their first tip, 18 Dec 2026');
  await expect(people).toContainText('Signed up, 10 Dec 2026');
  await people.getByRole('button', { name: /^First tip 1/ }).click();
  await expect(people.getByRole('listitem')).toHaveCount(1);
  await expect(people).not.toContainText('No page yet');
  await people.getByRole('button', { name: /^Qualified 0/ }).click();
  await people.getByRole('button', { name: 'Show everyone' }).click();
  await expect(people.getByRole('listitem')).toHaveCount(2);
  await expect(people.getByRole('button', { name: /^All 2/ })).toBeFocused();
  await expectAccessible(page);
});

test('Referrals that didn’t load can be tried again', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  let broken = true;
  await page.route('**/v1/referrals/me', (route) =>
    broken
      ? route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
        })
      : route.fallback(),
  );
  await page.goto('/dashboard/referrals');
  const failed = page.locator('main.dr').getByRole('alert');
  await expect(failed).toContainText('That didn’t load.');
  broken = false;
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(
    page.getByRole('region', { name: 'Your invite link' }),
  ).toBeVisible();
});

test('an unknown address in the dashboard is the lost page, in the same frame @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto(`/dashboard/${code()}/${code()}`);
  const main = page.locator('main.dr');
  await expect(
    main.getByRole('heading', { name: 'We can’t find that page' }),
  ).toBeVisible();
  const heart = main.getByRole('button', { name: 'Squeeze the heart' });
  await heart.click();
  await expect(main.getByText('That tickles.')).toBeVisible();
  await heart.click();
  await expect(main.getByText('2 squeezes')).toBeVisible();
  await expectAccessible(page);
  await main.getByRole('link', { name: 'See my tips' }).click();
  await page.waitForURL(/\/dashboard\/tips$/);
  await expect(main.getByRole('heading', { name: 'Tips' })).toBeVisible();
});

test('an unknown address on the website is the lost page, and names a missing @username @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  const missing = await page.goto('/no-such-page-here');
  expect(missing?.status()).toBe(404);
  const main = page.locator('main.site-lost');
  await expect(
    main.getByRole('heading', { name: 'We can’t find that page' }),
  ).toBeVisible();
  await expect(page.locator('header.site-header')).toBeVisible();
  await main.getByRole('button', { name: 'Squeeze the heart' }).click();
  await expect(main.getByText('That tickles.')).toBeVisible();
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(main).toHaveCSS('background-color', 'rgb(11, 11, 11)');
  await expectAccessible(page);
  await page.goto('/@ada/no/such/page');
  await expect(main.getByRole('heading')).toHaveText('We can’t find @ada');
  await expect(
    main.getByRole('link', { name: 'Get your own page' }),
  ).toHaveAttribute('href', '/sign-up');
});

test('with the redesign off both lost pages stay as they are', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto(`/dashboard/${code()}`);
  await expect(page.getByText(/We can’t find that page\./)).toBeVisible();
  await expect(page.locator('main.dr, .site-lost')).toHaveCount(0);
  await page.goto('/no-such-page-here');
  await expect(
    page.getByRole('heading', { name: /We can’t find that page\./ }),
  ).toBeVisible();
  await expect(page.locator('main.dr, .site-lost')).toHaveCount(0);
});

test('Help sends a request, says so, lists it, and an empty one is refused @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/help');
  const main = page.locator('main.dr');
  await expect(main.getByText('None yet.')).toBeVisible();
  await expect(main.getByText('How much do I keep?')).toBeVisible();
  const words = main.getByLabel('Tell us what happened');
  await main.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(main.getByRole('alert')).toHaveText('Tell us what happened.');
  await expect(words).toBeFocused();
  await main.getByRole('button', { name: 'My page' }).click();
  await words.fill('My cover shows sideways.');
  await expect(main).not.toContainText('of 2,000');
  await expectAccessible(page);
  await main.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(main.getByText('We’ll reply by email.')).toBeVisible();
  await expect(words).toHaveValue('');
  const requests = main.getByRole('region', { name: 'Your requests' });
  await expect(requests.getByRole('listitem')).toHaveCount(1);
  await expect(requests).toContainText('My page');
  await expect(requests).toContainText('Waiting');
});

test('Help keeps what was written when it can’t be sent, and still sends with its list unread', async ({
  page,
  context,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  let refuse = true;
  await page.route('**/v1/me/support', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
        })
      : refuse
        ? route.fulfill({
            status: 409,
            json: { error: { code: 'SUPPORT_TOO_MANY_OPEN', message: 'No' } },
          })
        : route.fallback(),
  );
  await page.goto('/dashboard/help');
  const main = page.locator('main.dr');
  await expect(
    main.getByText('They didn’t load. You can still send a new one.'),
  ).toBeVisible();
  const words = main.getByLabel('Tell us what happened');
  await words.fill('My withdrawal has not come.');
  await main.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(main.getByText('You have 3 requests waiting.')).toBeVisible();
  await expect(words).toHaveValue('My withdrawal has not come.');
  await context.setOffline(true);
  await expect(
    main.getByRole('button', { name: 'Send when you’re back online' }),
  ).toBeDisabled();
  await context.setOffline(false);
  refuse = false;
  await main.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(main.getByText('We’ll reply by email.')).toBeVisible();
});

const entry = (number: number, liveOn: string, pro = false) => ({
  number,
  line: `Update number ${number}.`,
  pro,
  liveOn,
  liveAt: `${liveOn}T09:00:00Z`,
});

test('What’s new lists updates by day, marks them seen, and says when there are none @mobile', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  let entries = [
    entry(3, '2025-12-18', true),
    entry(2, '2025-12-18'),
    entry(1, '2025-12-04'),
  ];
  const seen: string[] = [];
  await page.route('**/v1/me/whats-new', (route) =>
    route.fulfill({ json: { data: { entries, unseen: entries.length } } }),
  );
  await page.route('**/v1/me/whats-new/seen', (route) => {
    seen.push(route.request().postData() ?? '');
    return route.fulfill({ json: { data: { unseen: 0 } } });
  });
  await page.goto('/dashboard/whats-new');
  const main = page.locator('main.dr');
  await expect(main.getByRole('article')).toHaveCount(2);
  await expect(main.getByRole('article').first()).toContainText(
    '18 December 2025',
  );
  await expect(
    main.getByRole('listitem').filter({ hasText: 'number 3' }),
  ).toContainText('Pro');
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  await expectAccessible(page);
  entries = [];
  await page.reload();
  await expect(main.getByText('Nothing new yet')).toBeVisible();
  await expectAccessible(page);
});

test('updates that didn’t load can be tried again', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await redesignOn(page);
  let broken = true;
  await page.route('**/v1/me/whats-new', (route) =>
    broken
      ? route.fulfill({
          status: 500,
          json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
        })
      : route.fulfill({ json: { data: { entries: [], unseen: 0 } } }),
  );
  await page.goto('/dashboard/whats-new');
  const main = page.locator('main.dr');
  await expect(main.getByText('Updates didn’t load.')).toBeVisible();
  broken = false;
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByText('Nothing new yet')).toBeVisible();
});
