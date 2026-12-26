import { expect, test, type Page, type TestInfo } from '@playwright/test';
import {
  expectAccessible,
  fitsViewport,
  identity,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { heart, joinWithEmail } from './redesign-join';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN } from './stack';

// The welcome, redesigned (batch 5, approved 25 Dec 2026): one form about them, then their page live.

test.slow();

const go = (page: Page) =>
  page.getByRole('button', { name: 'Put my page live' });
const live = (page: Page) =>
  page.getByRole('heading', { name: 'Your page is live' });

/** A new person, all the way from sign up's first step to the welcome. */
async function arrive(page: Page, testInfo: TestInfo) {
  await redesignOn(page);
  const who = identity(testInfo);
  await page.goto(`/sign-up?handle=${who.handle}`);
  await joinWithEmail(page, who.email);
  await page.getByRole('button', { name: `Claim @${who.handle}` }).click();
  await page.waitForURL(/\/dashboard\/welcome$/);
  await expect(
    page.getByRole('heading', { name: 'Who are people tipping?' }),
  ).toBeVisible({ timeout: 20_000 });
  return who;
}
const saved = async (page: Page) =>
  (
    (await (await page.request.get(`${API_ORIGIN}/v1/me/profile`)).json()) as {
      data: {
        displayName: string;
        role: string | null;
        bio: string | null;
        pageState: string;
        avatarPath: string | null;
      };
    }
  ).data;

test('a new person says who they are and their page goes live @mobile', async ({
  page,
}, testInfo) => {
  const who = await arrive(page, testInfo);
  await expect(page.locator('.dr-tabs, .dashboard-nav')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  // A page needs a name before it goes live.
  await go(page).click();
  await expect(
    page.getByText('Add the name people know you by.'),
  ).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await expectAccessible(page);

  await page.getByLabel('Name', { exact: true }).fill('Adaeze Okon');
  await page.getByLabel('What you do').fill('Braider in Yaba');
  await page.getByRole('button', { name: 'Add a line about you' }).click();
  await expect(page.getByLabel('A line about you')).toBeFocused();
  await page
    .getByLabel('A line about you')
    .fill('Braids, bridal hair and patience.');
  await expect(page.getByText('33 of 280')).toBeVisible();
  await go(page).click();

  await expect(live(page)).toBeFocused();
  await expect(page.getByText(new RegExp(`/@${who.handle}$`))).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'QR code for your page' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Share my link' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Go to my dashboard' }),
  ).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  expect(await saved(page)).toMatchObject({
    displayName: 'Adaeze Okon',
    role: 'Braider in Yaba',
    bio: 'Braids, bridal hair and patience.',
    pageState: 'live',
  });
});

test('someone adds a photo, keeps the page private, then puts it online', async ({
  page,
}, testInfo) => {
  await arrive(page, testInfo);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'me.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({
      clip: { x: 0, y: 0, width: 600, height: 600 },
    }),
  });
  await expectAccessible(page);
  await page.getByRole('button', { name: /^(Save|Use)/ }).click();
  await expect.poll(async () => (await saved(page)).avatarPath).not.toBeNull();
  await page.getByLabel('Name', { exact: true }).fill('Adaeze');
  await page.getByRole('button', { name: 'Not yet, keep it private' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your page is ready, but private' }),
  ).toBeFocused();
  // What was typed is kept, and no heart celebrates a page nobody can see.
  expect(await saved(page)).toMatchObject({ displayName: 'Adaeze' });
  expect((await saved(page)).pageState).not.toBe('live');
  await expect(heart(page)).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Put my page online' }).click();
  await expect(live(page)).toBeFocused();
});

test('saved, but not put online: it says exactly that, and trying again works', async ({
  page,
}, testInfo) => {
  await arrive(page, testInfo);
  await page.route('**/v1/me/page/state', (route) => route.abort());
  await page.getByLabel('Name', { exact: true }).fill('Adaeze');
  await go(page).click();
  await expect(
    page.getByText(/^Your details are saved, but we couldn’t/),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'oops');
  await expectAccessible(page);
  await page.unroute('**/v1/me/page/state');
  await go(page).click();
  await expect(live(page)).toBeVisible();
});

test('a page TipMe paused can’t go live from here, and no face is shown', async ({
  page,
}, testInfo) => {
  const { handle } = await signUpRecipient(page, testInfo, { live: false });
  await sql(`UPDATE profiles SET status = 'suspended' WHERE handle = $1`, [
    handle,
  ]);
  await redesignOn(page);
  await page.goto('/dashboard/welcome');
  await expect(page.getByText('Your page can’t go live right now')).toBeVisible(
    { timeout: 20_000 },
  );
  await expect(go(page)).toBeDisabled();
  await expect(heart(page)).toHaveCount(0);
  await expectAccessible(page);
});

test('with the redesign off, the welcome is today’s', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo);
  await page.goto('/dashboard/welcome');
  await expect(
    page.getByRole('heading', { name: 'Welcome to TipMe.' }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.pub')).toHaveCount(0);
});
