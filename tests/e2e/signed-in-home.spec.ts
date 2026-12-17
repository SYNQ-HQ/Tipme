import { expect, test, type Page } from '@playwright/test';
import {
  signInWithEmail,
  signOutOfDashboard,
  signUpRecipient,
} from './helpers';

// Owner, 15 Dec 2026: "the landing page shows sign in and claim handle even when the user is
// signed in". Signed in, Home's nav offers Open dashboard and the hero's claim form becomes Go to
// your dashboard; /sign-in sends a signed-in person on. Visitors see today's page.

const homeNav = (page: Page) =>
  page.getByRole('navigation', { name: 'Main', exact: true });
const hero = (page: Page) => page.locator('section.hero');
const menu = (page: Page) => page.getByRole('dialog', { name: 'Menu' });
const waiting = (page: Page) =>
  page.getByRole('status').filter({ hasText: 'Opening your dashboard…' });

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
  await expect(waiting(page)).toBeHidden();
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

// Owner, 15 Dec 2026: no flash of the form for a signed-in person on a full load of /sign-in.

test('signed in on /sign-in: a waiting line, never the form, until sent on', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  // Hold the session check so the in-between state can be read.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/v1/me/profile', async (route) => {
    await held;
    await route.continue();
  });
  // Recorded from the first parse: the form is never shown while the note says signed in.
  await page.addInitScript(() => {
    const w = window as unknown as { formSeen?: boolean };
    w.formSeen = false;
    const look = () => {
      if (location.pathname !== '/sign-in') return;
      const field = document.querySelector('input[type="email"]');
      // Shown on screen: not in a streamed, still-hidden boundary, nor under visibility: hidden.
      if (field?.checkVisibility({ visibilityProperty: true }))
        w.formSeen = true;
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  });
  await page.goto('/sign-in');
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeHidden();
  release();
  await page.waitForURL(/\/dashboard$/);
  expect(
    await page.evaluate(
      () => (window as unknown as { formSeen?: boolean }).formSeen,
    ),
  ).toBe(false);
});

test('signed in on /sign-in, check never answers: the form after a few seconds', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  await page.route('**/v1/me/profile', () => {
    // Never answered.
  });
  await page.goto('/sign-in');
  await expect(waiting(page)).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeVisible({
    timeout: 6_000,
  });
  await expect(waiting(page)).toBeHidden();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('an ended session on /sign-in: the form, and the note is cleared', async ({
  page,
  context,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  // The session ends (cookies gone) but this browser's note still says signed in.
  await context.clearCookies();
  await page.goto('/sign-in');
  // Under the 3 s limit: the 401 itself shows the form.
  await expect(page.getByLabel('Email address')).toBeVisible({
    timeout: 2_000,
  });
  await expect(waiting(page)).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('tipme:signed-in')))
    .toBeNull();
});

test('signing out from the dashboard lands on the form, with no waiting line', async ({
  page,
}, testInfo) => {
  await signUpRecipient(page, testInfo, { live: false });
  const events = (status: number) =>
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/v1/me/events' &&
        response.status() === status,
    );
  const streamOpen = events(200);
  await page.goto('/sign-in');
  await page.waitForURL(/\/dashboard$/);
  await streamOpen;
  // CI, 16 Dec 2026: signing out also ends this session's live stream, whose own check (a 401)
  // sends the page to /sign-in?next=%2Fdashboard. On a Mac that check comes back first and Sign
  // out's own move to /sign-in wins; in CI it sometimes came back last and won. Held here so it
  // always comes back after Sign out has started its move, while the dashboard is still up.
  const isSignIn = (url: string) => {
    const { pathname, searchParams } = new URL(url);
    return pathname === '/sign-in' && !searchParams.has('next');
  };
  const moving = page.waitForRequest(
    (request) => isSignIn(request.url()) && Boolean(request.headers()['rsc']),
  );
  const probed = events(401);
  // Set after the stream opened: only its check after Sign out goes through here.
  await page.route('**/v1/me/events', async (route) => {
    await moving;
    await route.continue();
  });
  await page.route('**/sign-in?*', async (route) => {
    if (isSignIn(route.request().url())) await probed;
    await route.continue();
  });
  // A client navigation back to /sign-in: the head script doesn't run; the gate decides.
  await signOutOfDashboard(page);
  await page.waitForURL(/\/sign-in$/);
  // By role: during a client navigation Suspense keeps a hidden copy of the form for a moment.
  await expect(
    page.getByRole('textbox', { name: 'Email address' }),
  ).toBeVisible({
    timeout: 2_000,
  });
  await expect(waiting(page)).toBeHidden();
});

// CI, 15 Dec 2026: with nothing on /sign-in reading the address, the router rewrote it to plain
// /sign-in and `next` was lost before the form used it (staff landed on /sign-up, not /ops).
test('signing in through the form still goes to next, after a session ended', async ({
  page,
  context,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo, { live: false });
  await context.clearCookies();
  await signInWithEmail(
    page,
    who.email,
    '/sign-in?next=%2Fdashboard%2Fsettings',
  );
  await page.waitForURL(/\/dashboard\/settings$/);
});
