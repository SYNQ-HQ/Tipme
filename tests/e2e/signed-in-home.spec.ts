import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';

// Owner, 15 Dec 2026: "the landing page shows sign in and claim handle even when the user is
// signed in". Signed in, Home's nav offers Open dashboard and the hero's claim form becomes Go to
// your dashboard; /sign-in sends a signed-in person on. Visitors see today's page.

const homeNav = (page: Page) =>
  page.getByRole('navigation', { name: 'Main', exact: true });
const hero = (page: Page) => page.locator('section.hero');
const menu = (page: Page) => page.getByRole('dialog', { name: 'Menu' });

/** On a phone, Sign in lives in the menu. */
async function openMenu(page: Page) {
  // The menu button is a plain link until hydration; wait for the button.
  const button = homeNav(page).getByRole('button', { name: 'Menu' });
  await button.click();
  await expect(menu(page)).toBeVisible();
}

test('signed out: Home shows today’s Sign in, Claim and claim form', async ({
  page,
}) => {
  // A visitor's Home asks nothing about an account: the swap reads only the browser's hint.
  const accountReads: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/v1/me/')) accountReads.push(r.url());
  });
  await page.goto('/');
  const form = page.locator('form#claim');
  await expect(form).toHaveAttribute('data-ready', 'true');
  await expect(form).toBeVisible();
  await expect(form.getByRole('button', { name: 'Claim it' })).toBeVisible();
  const claim = homeNav(page).getByRole('link', {
    name: 'Claim your handle →',
  });
  await expect(claim).toBeVisible();
  await expect(claim).toHaveAttribute('href', '#claim');
  await expect(
    page.getByRole('link', { name: /Open dashboard|Go to your dashboard/ }),
  ).toHaveCount(0);
  await expect(
    homeNav(page).getByRole('link', { name: 'Sign in' }),
  ).toHaveAttribute('href', '/sign-in');
  expect(accountReads).toEqual([]);
});

test('signed in: Home offers the dashboard, with no Sign in and no claim form', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await page.goto('/');
  const open = homeNav(page).getByRole('link', { name: 'Open dashboard →' });
  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute('href', '/dashboard');
  const go = hero(page).getByRole('link', { name: 'Go to your dashboard →' });
  await expect(go).toBeVisible();
  await expect(go).toHaveAttribute('href', '/dashboard');
  await expect(page.locator('form#claim')).toBeHidden();
  await expect(hero(page).getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: /Claim your handle|Start free/ }),
  ).toHaveCount(0);
  await go.click();
  await page.waitForURL(/\/dashboard$/);
  await page.goto('/');
  await open.click();
  await page.waitForURL(/\/dashboard$/);
});

test('signed in on /sign-in: sent on to the dashboard, or to a safe next only', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await page.goto('/sign-in');
  await page.waitForURL(/\/dashboard$/);
  await page.goto('/sign-in?next=%2Fdashboard%2Fsettings');
  await page.waitForURL(/\/dashboard\/settings$/);
  // Never off the site: an outside next falls back to the dashboard.
  const site = new URL(page.url()).origin;
  await page.goto('/sign-in?next=%2F%2Fevil.example');
  await page.waitForURL(/\/dashboard$/);
  expect(new URL(page.url()).origin).toBe(site);
});

test('signed out on /sign-in: the email form', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

// Phones: the bar keeps the logo and the menu button; Sign in and Claim live in the menu.
test('@mobile signed out: the menu keeps Sign in and Claim', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('form#claim')).toBeVisible();
  await openMenu(page);
  await expect(
    menu(page).getByRole('link', { name: 'Sign in' }),
  ).toHaveAttribute('href', '/sign-in');
  await expect(
    menu(page).getByRole('link', { name: 'Claim your handle →' }),
  ).toBeVisible();
  await expect(
    menu(page).getByRole('link', { name: 'Open dashboard →' }),
  ).toHaveCount(0);
});

test('@mobile signed in: the menu and the hero lead to the dashboard', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await page.goto('/');
  await expect(
    hero(page).getByRole('link', { name: 'Go to your dashboard →' }),
  ).toBeVisible();
  await expect(page.locator('form#claim')).toBeHidden();
  await openMenu(page);
  await expect(menu(page).getByRole('link', { name: 'Sign in' })).toHaveCount(
    0,
  );
  await expect(
    menu(page).getByRole('link', { name: 'Claim your handle →' }),
  ).toHaveCount(0);
  const open = menu(page).getByRole('link', { name: 'Open dashboard →' });
  await expect(open).toHaveAttribute('href', '/dashboard');
  await open.click();
  await page.waitForURL(/\/dashboard$/);
});
