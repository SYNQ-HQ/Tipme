import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import {
  identity,
  passClaimMoment,
  signInWithEmail,
  UI_CHECKS,
  violationLines,
  withAxe,
} from './helpers';
import { sql, withDatabase } from './ops-helpers';
import { setPosterSwitch } from './poster-switch';
import { WEB_ORIGIN } from './stack';

// The poster account pages behind the dashboard_poster switch (the account board's A8–A12, approved
// with its board-question defaults on 15 Dec 2026): the claim link, the email confirmation, account
// recovery, the page reset and the referral link. Each page picks the poster on the server while the
// switch is on, and today's page otherwise. Every token read, request and word is today's (the hooks
// both views share), so most board states are reached by answering the API here; a few run for real.
// How it looks is checked by eye on the PR's photos (ACCOUNT_POSTER_SCREENS names a folder for them).
//
// @alone: the switch changes these pages for every visitor on the lane, so nothing may run beside
// these tests. The file runs in order in one worker: the switch-off test first, then the rest on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** A well-formed claim code and reset token (never a real one): the API is answered here. */
const CLAIM = 'ABCDEFGHIJKLMNOPQRSTUVWX';
const TOKEN = 'e2eposterresettokenAAAAAAAAAAAAAAAAAAAAAAAA'.slice(0, 43);

const poster = (page: Page) => page.locator('main.ap');
const card = (page: Page) => poster(page).locator('.ap-card');
const posterBlock = (page: Page) => poster(page).locator('.ap-poster');
const title = (page: Page) =>
  posterBlock(page).getByRole('heading', { level: 1 });

/** No sideways scroll. */
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** No axe violations (WCAG 2.2 AA, contrast included) in the page, under UI checks. */
async function accessible(page: Page) {
  await withAxe(async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violationLines(violations)).toEqual([]);
  });
}

/**
 * At each width, in light and (while photos or UI checks are wanted) dark: no sideways scroll, no
 * axe violations (UI checks only), and a photo when ACCOUNT_POSTER_SCREENS names a folder (never a
 * baseline, never in CI). Ends on the phone, light.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.ACCOUNT_POSTER_SCREENS;
  const themes = dir || UI_CHECKS === 'enforce' ? ['light', 'dark'] : ['light'];
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
    await expect(poster(page)).toHaveCSS(
      'background-color',
      theme === 'dark' ? 'rgb(11, 11, 11)' : 'rgb(244, 242, 238)',
    );
    for (const viewport of [PHONE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => fits(page)).toBe(true);
      await accessible(page);
      if (!dir) continue;
      mkdirSync(dir, { recursive: true });
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(0, 0);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.screenshot({
        style: '.skip-link { visibility: hidden; }',
        path: `${dir}/${name}-${theme}-${viewport.width}.png`,
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
      });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize(PHONE);
}

/** The logo-only header: the site's header and footer step aside. */
async function logoOnly(page: Page) {
  await expect(page.locator('.ap-top').getByRole('link')).toHaveCount(1);
  await expect(
    page.locator('.ap-top').getByRole('link', { name: 'TipMe home' }),
  ).toBeVisible();
  await expect(page.locator('header.site-header')).toBeHidden();
  await expect(page.locator('.site-footer')).toBeHidden();
}

/**
 * Opens an address as a new page load: going from /verify-email to /verify-email#v=… would only
 * move the fragment, and the page reads it once, on load.
 */
async function fresh(page: Page, path: string) {
  await page.goto('about:blank');
  await page.goto(path);
}

/** Every request the page sends, to prove a token never rides in an address. */
function addressesOf(page: Page) {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  return urls;
}

/** An answer given in place of the API, with the CORS a cross-origin credentialed call needs. */
const cors = {
  'access-control-allow-origin': WEB_ORIGIN,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
};
type Answer = { status?: number; data?: unknown; error?: string };
async function answer(route: Route, reply: Answer) {
  const status = reply.status ?? 200;
  await route.fulfill({
    status,
    headers: cors,
    contentType: 'application/json',
    body: JSON.stringify(
      status < 300
        ? { data: reply.data ?? {} }
        : { error: { code: reply.error ?? 'INTERNAL_ERROR' } },
    ),
  });
}

/**
 * Answers one API path with the replies given, in order (the last one repeats). A reply may be a
 * promise, so the test can hold the page in a waiting state. Records each POST body.
 */
async function api(
  page: Page,
  path: string,
  ...replies: Array<Answer | Promise<Answer>>
) {
  const bodies: unknown[] = [];
  let at = 0;
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors });
      const body = route.request().postData();
      if (body) bodies.push(JSON.parse(body));
      const reply = replies[Math.min(at, replies.length - 1)]!;
      at += 1;
      await answer(route, await reply);
    },
  );
  return bodies;
}

/** A reply the test lets go of when it is ready. */
function held(reply: Answer) {
  let release = () => {};
  const promise = new Promise<Answer>((resolve) => {
    release = () => resolve(reply);
  });
  return { promise, release };
}

/** Waits until a page shows the poster (or today's): the web keeps the switch 15 seconds. */
async function posterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto('/recover');
        return poster(page).count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
}

/** A claim link made on the server, as staff would, for a name it reserves (username-handover). */
async function claimLinkFor(prefix: string, digits: string) {
  const name = `${prefix}${digits}${randomUUID().slice(0, 4)}`;
  const path = await withDatabase(async (db, ops) => {
    const [staff] = await sql<{ id: string }>(
      `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
      [`staff.${name}@example.com`],
    );
    await sql(
      `INSERT INTO roles (id, name) VALUES ('e2e_usernames', 'e2e_usernames') ON CONFLICT DO NOTHING`,
    );
    await sql(
      `INSERT INTO role_permissions (role_id, permission) VALUES ('e2e_usernames', 'usernames.manage') ON CONFLICT DO NOTHING`,
    );
    await sql(
      `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'e2e_usernames', now(), now())`,
      [staff!.id],
    );
    await ops.reserveUsername(db, {
      staffId: staff!.id,
      name,
      reason: 'The brand proved it owns this name',
    });
    const made = await ops.createHandoverLink(db, {
      staffId: staff!.id,
      name,
      reason: 'The brand proved it owns this name',
    });
    return made.path as string;
  });
  return { name, path };
}

test("@alone with the switch off, every page is today's", async ({ page }) => {
  await setPosterSwitch(false);
  await posterShows(page, false);

  // A9: today's lone card, its words, and the token out of the address bar.
  await fresh(page, '/verify-email#v=not-a-real-token');
  const verify = page.locator('main.auth-page .verify-card');
  await expect(
    verify.getByRole('heading', { level: 1, name: 'This link doesn’t work' }),
  ).toBeVisible();
  await expect(verify.getByRole('link', { name: 'Open settings' })).toHaveClass(
    /tm-button--continue/,
  );
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(page.locator('header.site-header')).toBeVisible();
  await expect(poster(page)).toHaveCount(0);

  // A10: today's stage and form.
  await page.goto('/recover');
  await expect(page.locator('main.auth-page .auth-title')).toHaveText(
    'Can’t get into your email?',
  );
  await expect(
    page.locator('.auth-card form.auth-form').getByLabel('Your sign-in email'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Send recovery code' }),
  ).toHaveClass(/tm-button--continue/);
  await expect(poster(page)).toHaveCount(0);

  // A8: a link that isn't one, on today's stage.
  await page.goto('/sign-up/claim#claim=NOTACODE');
  await expect(
    page
      .locator('.auth-card')
      .getByRole('heading', { name: 'We don’t recognise this link' }),
  ).toBeVisible();
  await expect(page.locator('main.auth-page .auth-title')).toHaveText(
    'Claim your username',
  );
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(poster(page)).toHaveCount(0);

  // A11: signed out, today's sign-in beside "Reset your page?".
  await page.goto(`/account/reset#r=${TOKEN}`);
  await expect(page.locator('main.auth-page .auth-title')).toHaveText(
    'Reset your page?',
  );
  await expect(
    page.locator('.auth-card').getByLabel('Email address'),
  ).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(poster(page)).toHaveCount(0);

  // A12: today's line, then on to where the link points.
  await page.route('**/v1/referrals/config', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue().catch(() => {});
  });
  await page.goto('/r/NOSUCHCODE?next=/pro');
  await expect(page.locator('main.referral-visit')).toContainText(
    'Taking you to TipMe…',
  );
  await expect(poster(page)).toHaveCount(0);
  await page.waitForURL(`${WEB_ORIGIN}/pro`);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's pages again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  test('@alone A8 claim link: every state, on purple or (closed) on ink', async ({
    page,
  }) => {
    await posterShows(page, true);
    await page.setViewportSize(PHONE);
    const urls = addressesOf(page);
    const expiresAt = '2026-12-29T12:00:00.000Z';
    const name = 'examplebrand';

    // Checking, then signed out: the email form, the waiting poster and its three promises.
    const checking = held({ data: { state: 'open', name, expiresAt } });
    const previews = await api(
      page,
      '/v1/handles/claim-link/preview',
      checking.promise,
    );
    await api(page, '/v1/me/profile', {
      status: 401,
      error: 'UNAUTHENTICATED',
    });
    await page.goto(`/sign-up/claim#claim=${CLAIM.toLowerCase()}`);
    await expect(poster(page)).toHaveAttribute('data-account-poster', 'claim');
    await expect(title(page)).toHaveText('Claim your username');
    await expect(card(page).getByRole('status')).toHaveAccessibleName(
      'Checking your link',
    );
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await logoOnly(page);
    await atBothWidths(page, 'a8-checking');
    checking.release();
    await expect(title(page)).toHaveText(`@${name} is waiting for you.`);
    await expect(title(page).locator('em')).toHaveText(`@${name}`);
    await expect(posterBlock(page)).not.toHaveClass(/ap-poster--ink/);
    await expect(posterBlock(page).locator('.dp-stk')).toBeVisible();
    await expect(
      poster(page).getByRole('list', { name: 'What to expect' }).locator('li'),
    ).toHaveText([
      'This link works once',
      'It works until 29 December 2026',
      'Your email stays private',
    ]);
    await expect(card(page).getByLabel('Email address')).toBeVisible();
    await expect(card(page)).toContainText(
      'New or already on TipMe, use your email: we’ll sign you in or make your account.',
    );
    // The code went to the API in a POST body only, upper-cased, and never into an address.
    expect(previews).toEqual([{ code: CLAIM }]);
    expect(urls.filter((url) => url.toUpperCase().includes(CLAIM))).toEqual([]);
    await expect(poster(page)).not.toContainText(CLAIM);
    await atBothWidths(page, 'a8-signin');

    // Confirm, a new page: today's words.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await api(page, '/v1/handles/claim-link/preview', {
      data: { state: 'open', name, expiresAt },
    });
    await api(page, '/v1/me/profile', { status: 404, error: 'NOT_FOUND' });
    await page.goto(`/sign-up/claim#claim=${CLAIM}`);
    await expect(card(page).getByRole('heading', { level: 2 })).toHaveText(
      `Claim @${name}`,
    );
    await expect(card(page)).toContainText(
      `Your page will be at /@${name}. You can set it up next; it isn’t public until you choose.`,
    );

    // Confirm, a rename; then claiming (held), refused for a staff account, and claimed.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await api(page, '/v1/handles/claim-link/preview', {
      data: { state: 'open', name, expiresAt },
    });
    await api(page, '/v1/me/profile', { data: { handle: 'ada' } });
    const claiming = held({ status: 403, error: 'HANDOVER_STAFF_ACCOUNT' });
    const claims = await api(
      page,
      '/v1/me/username-claim',
      claiming.promise,
      { status: 409, error: 'HANDOVER_ACCOUNT_CHANGED' },
      { data: { handle: name, previous: 'ada', created: false } },
    );
    await page.goto(`/sign-up/claim#claim=${CLAIM}`);
    await expect(card(page)).toContainText(
      `Your username changes from @ada to @${name}. Links and QR codes with @ada keep leading to your page. Your tips, balance and plan stay as they are.`,
    );
    await atBothWidths(page, 'a8-rename');
    const claim = card(page).getByRole('button', { name: `Claim @${name}` });
    await claim.click();
    await expect(claim).toHaveAttribute('aria-busy', 'true');
    await expect(claim).toBeDisabled();
    await expect(claim.locator('.ap-dots')).toBeVisible();
    claiming.release();
    const refused = card(page).locator('.ap-slip--error');
    await expect(refused).toHaveAttribute('role', 'alert');
    await expect(refused).toContainText('Not claimed');
    await expect(refused).toContainText(
      'You’re signed in with a TipMe staff account, and staff accounts can’t receive a username this way. Sign in with the account that should have it.',
    );
    await atBothWidths(page, 'a8-refused');
    await claim.click();
    await expect(refused).toContainText(
      'Your account changed while this was happening. Nothing was claimed; try again.',
    );
    await claim.click();
    await expect(title(page)).toHaveText(`@${name} is yours.`);
    await expect(posterBlock(page).locator('.ap-done')).toBeVisible();
    await expect(card(page)).toContainText(
      `Your page is now at /@${name}. Links and QR codes with @ada keep leading to it.`,
    );
    expect(claims).toEqual([{ code: CLAIM }, { code: CLAIM }, { code: CLAIM }]);
    await atBothWidths(page, 'a8-claimed');
    await card(page)
      .getByRole('button', { name: 'Go to your dashboard' })
      .click();
    await page.waitForURL(/\/(dashboard|sign-in)/);

    // Links that can't be used: ink, today's words, and the way to a page of their own.
    const closed: Array<[string, Answer, string]> = [
      ['used', { data: { state: 'used' } }, 'This link has been used'],
      ['expired', { data: { state: 'expired' } }, 'This link has expired'],
      [
        'cancelled',
        { data: { state: 'cancelled' } },
        'This link no longer works',
      ],
      [
        'invalid',
        { status: 400, error: 'VALIDATION_FAILED' },
        'We don’t recognise this link',
      ],
      [
        'limited',
        { status: 429, error: 'RATE_LIMITED' },
        'Too many tries from here',
      ],
    ];
    for (const [state, reply, words] of closed) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await api(page, '/v1/handles/claim-link/preview', reply);
      await page.goto(`/sign-up/claim#claim=${CLAIM}`);
      await expect(card(page).getByRole('heading', { level: 2 })).toHaveText(
        words,
      );
      await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
      await expect(posterBlock(page).locator('.dp-stk')).toHaveCount(0);
      await expect(title(page)).toHaveText('Claim your username');
      await expect(
        card(page).getByRole('link', { name: 'Sign in' }),
      ).toHaveAttribute('href', '/sign-in');
      await expect(
        card(page).getByRole('link', { name: 'create a page' }),
      ).toHaveAttribute('href', '/sign-up');
      if (state === 'used') await atBothWidths(page, 'a8-used');
    }
  });

  test('@alone A8 for real: a new person claims a kept name through the poster', async ({
    page,
  }, testInfo) => {
    await posterShows(page, true);
    const digits = identity(testInfo).handle.slice(4);
    const { name, path } = await claimLinkFor('pst', digits);
    await page.goto(path);
    await expect(title(page)).toHaveText(`@${name} is waiting for you.`);
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    const { email } = identity({ ...testInfo, workerIndex: 5 });
    await signInWithEmail(page, `poster.claim.${email}`, null);
    await expect(card(page).getByRole('heading', { level: 2 })).toHaveText(
      `Claim @${name}`,
    );
    await card(page)
      .getByRole('button', { name: `Claim @${name}` })
      .click();
    await page.waitForURL(/\/dashboard\/welcome$/);
    await passClaimMoment(page, name);
    // Used now: the poster says so on ink.
    await page.goto(path);
    await expect(card(page).getByRole('heading', { level: 2 })).toHaveText(
      'This link has been used',
    );
    await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
  });

  test('@alone A9 confirm your email: confirming, verified with the tick, and a link that fails', async ({
    page,
  }) => {
    await posterShows(page, true);
    const urls = addressesOf(page);
    const confirming = held({ data: {} });
    const bodies = await api(
      page,
      '/v1/auth/email/confirm',
      confirming.promise,
    );
    await fresh(page, '/verify-email#v=e2e-verify-token');
    await expect(poster(page)).toHaveAttribute(
      'data-account-poster',
      'verify-email',
    );
    await expect(title(page)).toHaveText('Confirm your email');
    await expect(posterBlock(page).locator('.dp-stk')).toHaveCount(0);
    await expect(card(page).getByRole('status')).toHaveAccessibleName(
      'Confirming your email',
    );
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await logoOnly(page);
    confirming.release();
    await expect(title(page)).toHaveText('Your email is verified.');
    await expect(title(page).locator('em')).toHaveText('verified.');
    await expect(posterBlock(page).locator('.ap-done')).toBeVisible();
    await expect(card(page)).toContainText(
      'We’ll email you when a tip is confirmed. You can also use this address to recover your account.',
    );
    await expect(
      card(page).getByRole('link', { name: 'Go to your dashboard' }),
    ).toHaveAttribute('href', '/dashboard');
    expect(bodies).toEqual([{ token: 'e2e-verify-token' }]);
    expect(urls.filter((url) => url.includes('e2e-verify-token'))).toEqual([]);
    await atBothWidths(page, 'a9-verified');

    // The tick pops once; under reduced motion (this suite's default) it is shown still.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await fresh(page, '/verify-email#v=e2e-verify-token');
    await expect(posterBlock(page).locator('.ap-done')).toHaveCSS(
      'animation-name',
      'ap-pop',
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fresh(page, '/verify-email#v=e2e-verify-token');
    await expect(posterBlock(page).locator('.ap-done')).toHaveCSS(
      'animation-name',
      'none',
    );

    // A link the real API refuses: ink, today's words, to settings.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await fresh(page, '/verify-email#v=not-a-real-token');
    await expect(title(page)).toHaveText('This link doesn’t work');
    await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
    await expect(card(page)).toContainText(
      'It may have expired or already been used. Ask for a new one in your settings.',
    );
    await expect(
      card(page).getByRole('link', { name: 'Open settings' }),
    ).toHaveAttribute('href', '/dashboard/settings');
    await atBothWidths(page, 'a9-broken');
  });

  test('@alone A10 recovery: every step on ink, today’s words', async ({
    page,
  }) => {
    await posterShows(page, true);
    await page.goto('/recover');
    await expect(poster(page)).toHaveAttribute(
      'data-account-poster',
      'recover',
    );
    await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
    await expect(title(page)).toHaveText('Can’t get into your email?');
    await expect(title(page).locator('em')).toHaveText('email?');
    await expect(posterBlock(page).locator('.ap-chip')).toHaveCount(0);
    await logoOnly(page);
    await expect(
      card(page).getByRole('link', { name: 'support@usetipme.xyz' }),
    ).toHaveAttribute('href', 'mailto:support@usetipme.xyz');
    await expect(
      card(page).getByRole('link', { name: 'Back to sign in' }),
    ).toHaveAttribute('href', '/sign-in');
    await atBothWidths(page, 'a10-email');

    // For real: the first answer never says whether the email has an account.
    await card(page)
      .getByLabel('Your sign-in email')
      .fill(`nobody.${randomUUID().slice(0, 8)}@example.com`);
    await card(page)
      .getByRole('button', { name: 'Send recovery code' })
      .click();
    await expect(card(page).getByRole('status')).toContainText(
      'If that email matches an account, the next step is on its way.',
    );
    await expect(
      card(page).getByLabel('Code sent to your recovery email'),
    ).toBeVisible();

    // Answered here from now on: a refused send, each refusal of the next steps, and the move.
    await api(page, '/v1/auth/email-recovery/start', { status: 500 });
    await page.goto('/recover');
    await card(page).getByLabel('Your sign-in email').fill('ada@example.com');
    await card(page)
      .getByRole('button', { name: 'Send recovery code' })
      .click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'We couldn’t send that. Please try again in a while.',
    );

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await api(page, '/v1/auth/email-recovery/start', { data: {} });
    const proposed = await api(
      page,
      '/v1/auth/email-recovery/propose',
      { status: 400, error: 'CODE_INVALID' },
      { status: 400, error: 'EMAIL_INVALID' },
      { status: 429, error: 'TOO_MANY_CODES' },
      { data: {} },
    );
    const confirmed = await api(
      page,
      '/v1/auth/email-recovery/confirm',
      { status: 400, error: 'CODE_INVALID' },
      { status: 409, error: 'EMAIL_TAKEN' },
      { data: { effectiveAt: '2026-12-16T09:42:00.000Z' } },
    );
    await page.goto('/recover');
    await card(page).getByLabel('Your sign-in email').fill('ada@example.com');
    await card(page)
      .getByRole('button', { name: 'Send recovery code' })
      .click();
    await card(page)
      .getByLabel('Code sent to your recovery email')
      .fill('318204');
    await card(page)
      .getByLabel('New sign-in email')
      .fill('ada.new@example.com');
    const send = card(page).getByRole('button', {
      name: 'Send code to new email',
    });
    await send.click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'That code isn’t right or has expired. Check it, or wait 15 minutes and send a new one.',
    );
    await atBothWidths(page, 'a10-codewrong');
    await send.click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'Check this address and try again.',
    );
    await send.click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'That address can’t get a code right now. Try another, or wait an hour.',
    );
    await send.click();
    const code = card(page).getByLabel('Code sent to your new email');
    await expect(code).toBeVisible();
    await code.fill('774120');
    const move = card(page).getByRole('button', { name: 'Move my account' });
    await move.click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'That code isn’t right or has expired. Check it, or wait 15 minutes and send a new one.',
    );
    await move.click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'That address is already on another TipMe account. Start again with a different one.',
    );
    await move.click();
    const moved = card(page).locator('.ap-slip--done');
    await expect(moved).toHaveAttribute('role', 'status');
    await expect(moved).toContainText('Your account will move in 24 hours');
    await expect(moved).toContainText(
      'It moves on 16/12/2026, 10:42:00. We told your old address, in case this wasn’t you. After that, sign in with your new email.',
    );
    expect(proposed.at(-1)).toEqual({
      email: 'ada@example.com',
      code: '318204',
      newEmail: 'ada.new@example.com',
    });
    expect(confirmed.at(-1)).toEqual({
      email: 'ada@example.com',
      newEmail: 'ada.new@example.com',
      code: '774120',
    });
    await atBothWidths(page, 'a10-scheduled');

    // Helped by support: the two addresses and the new-email code, with the note.
    await page.goto('/recover');
    await card(page)
      .getByRole('button', { name: 'Enter the code we sent to your new email' })
      .click();
    await expect(card(page).getByLabel('Your old sign-in email')).toBeVisible();
    await expect(card(page).getByLabel('New sign-in email')).toBeVisible();
    await expect(
      card(page).getByLabel('Code sent to your new email'),
    ).toBeVisible();
    await expect(card(page)).toContainText(
      'Codes last 10 minutes. If yours has run out, ask support to send a new one.',
    );
  });

  test('@alone A11 page reset: the choice in red, every answer, and the token kept out of addresses', async ({
    page,
  }) => {
    await posterShows(page, true);
    const urls = addressesOf(page);
    const PREVIEW = '/v1/me/account-reset/preview';
    const open = {
      data: { state: 'open', handle: 'ada', paymentSetup: 'clear' },
    };

    // Checking (held), then signed out: sign in right here.
    const checking = held({ status: 401, error: 'UNAUTHENTICATED' });
    await api(page, PREVIEW, checking.promise);
    await page.goto(`/account/reset#r=${TOKEN}`);
    await expect(poster(page)).toHaveAttribute('data-account-poster', 'reset');
    await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
    await expect(posterBlock(page).locator('.dp-stk')).toHaveCount(0);
    await expect(title(page)).toHaveText('Reset your page?');
    await expect(title(page).locator('em')).toHaveText('page?');
    await expect(posterBlock(page)).toContainText('Checking your link.');
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await logoOnly(page);
    checking.release();
    await expect(posterBlock(page)).toContainText(
      'Sign in to the account the email was sent to. Then you can see what a reset clears and keeps.',
    );
    await expect(card(page).getByLabel('Email address')).toBeVisible();
    await atBothWidths(page, 'a11-signin');

    // The choice: two lists, the alarm, Reset my page in red and Don't reset outlined.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const previews = await api(page, PREVIEW, open);
    const confirmFails = held({ status: 500 });
    const confirms = await api(
      page,
      '/v1/me/account-reset/confirm',
      confirmFails.promise,
      { status: 429, error: 'RATE_LIMITED' },
      { data: { state: 'done', handle: 'ada' } },
    );
    await page.goto(`/account/reset#r=${TOKEN}`);
    await expect(posterBlock(page)).toContainText(
      'Our support team started a reset of your page @ada, as you asked. Nothing changes until you confirm.',
    );
    const clears = card(page).getByRole('region', { name: 'This will clear' });
    await expect(clears.locator('li')).toHaveText([
      'your name, bio, photo and cover',
      'your links',
      'your page style and designs',
      'your tip amounts and thank-you message',
      'your campaigns, monthly recaps and the supporters who chose to be recognised',
      'your bank details and your link to our payment partner',
    ]);
    const keeps = card(page).getByRole('region', { name: 'This keeps' });
    await expect(keeps.locator('li')).toHaveText([
      'your sign-in',
      'your email',
      'your username @ada (you can change it once for free while you set up)',
      'your Pro',
      'your business roles',
      'all your tips, withdrawals and statements',
    ]);
    // No Giving line (owner, 3 Dec 2026).
    await expect(card(page)).not.toContainText(/giving/i);
    await expect(card(page).locator('.ap-alarm')).toContainText(
      "This can't be undone.Once you confirm, what's listed above is gone for good.",
    );
    const reset = card(page).getByRole('button', { name: 'Reset my page' });
    const keep = card(page).getByRole('button', { name: "Don't reset" });
    await expect(reset).toHaveCSS('background-color', 'rgb(192, 38, 45)');
    await expect(reset).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(keep).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await atBothWidths(page, 'a11-open');

    // Resetting (held): both buttons wait. A failed confirm reads the link again: still open, so
    // nothing changed, said beside the choice.
    await reset.click();
    await expect(reset).toHaveAttribute('aria-busy', 'true');
    await expect(reset).toBeDisabled();
    await expect(keep).toBeDisabled();
    confirmFails.release();
    const nothing = card(page).locator('.ap-slip--error');
    await expect(nothing).toContainText('Nothing changed');
    await expect(nothing).toContainText(
      'We couldn’t reset your page. Please try again.',
    );
    await expect(page.locator('#main')).toBeFocused();
    await atBothWidths(page, 'a11-error');
    await reset.click();
    await expect(nothing).toContainText(
      'Too many tries. Please wait a while and try again.',
    );
    await reset.click();
    await expect(title(page)).toHaveText('Your page is ready to set up again');
    await expect(posterBlock(page)).not.toHaveClass(/ap-poster--ink/);
    await expect(posterBlock(page).locator('.ap-done')).toBeVisible();
    await expect(
      card(page).getByRole('link', { name: 'Set up your page' }),
    ).toHaveAttribute('href', '/dashboard');
    await atBothWidths(page, 'a11-done');
    // The token went only in POST bodies, never in an address; done forgets it.
    for (const body of [...previews, ...confirms])
      expect(body).toEqual({ token: TOKEN });
    expect(urls.filter((url) => url.includes(TOKEN))).toEqual([]);
    expect(
      await page.evaluate(() => sessionStorage.getItem('tipme.reset-link')),
    ).toBeNull();

    // The bank details kept, the decline, and a refusal before the choice.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await api(page, PREVIEW, {
      data: { state: 'open', handle: 'ada', paymentSetup: 'keep' },
    });
    await api(page, '/v1/me/account-reset/decline', {
      data: { state: 'declined' },
    });
    await page.goto(`/account/reset#r=${TOKEN}`);
    await expect(
      card(page)
        .getByRole('region', { name: 'This keeps' })
        .locator('li')
        .last(),
    ).toHaveText(
      'your bank details and payment setup, because money has already been paid through them. You can change your bank details as usual from your settings.',
    );
    await card(page).getByRole('button', { name: "Don't reset" }).click();
    await expect(title(page)).toHaveText('Nothing on your page changed.');
    await expect(
      card(page).getByRole('link', { name: 'Go to your dashboard' }),
    ).toHaveClass(/ap-go--sec/);

    const ends: Array<[string, Answer, string, string]> = [
      [
        'refused',
        { data: { state: 'open', handle: 'ada', refusal: 'HAS_BALANCE' } },
        "We can't reset your page yet",
        'Withdraw',
      ],
      [
        'expired',
        { data: { state: 'expired' } },
        'This link has expired.',
        'Ask our support team for a new one.',
      ],
      [
        'cancelled',
        { data: { state: 'cancelled' } },
        'This reset was cancelled.',
        'Nothing on your page changed.',
      ],
      [
        'invalid',
        { data: { state: 'invalid' } },
        "This link doesn't work.",
        "Check that you're signed in to the account the email was sent to",
      ],
    ];
    for (const [state, reply, heading, words] of ends) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await api(page, PREVIEW, reply);
      await page.goto(`/account/reset#r=${TOKEN}`);
      await expect(title(page)).toHaveText(heading);
      await expect(posterBlock(page)).toHaveClass(/ap-poster--ink/);
      await expect(posterBlock(page)).toContainText(words);
      await expect(
        card(page).getByRole('link', { name: 'Go to your dashboard' }),
      ).toHaveAttribute('href', '/dashboard');
      if (state === 'refused' || state === 'expired')
        await atBothWidths(page, `a11-${state}`);
    }

    // A link that couldn't be read: Try again reads it again.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const reads = await api(
      page,
      PREVIEW,
      { status: 500 },
      { status: 429, error: 'RATE_LIMITED' },
      open,
    );
    await page.goto(`/account/reset#r=${TOKEN}`);
    await expect(posterBlock(page)).toContainText(
      'We couldn’t check your link. Please try again.',
    );
    const again = card(page).getByRole('button', { name: 'Try again' });
    await again.click();
    await expect(posterBlock(page)).toContainText(
      'Too many tries. Please wait a while and try again.',
    );
    await again.click();
    await expect(
      card(page).getByRole('button', { name: 'Reset my page' }),
    ).toBeVisible();
    expect(reads).toEqual([
      { token: TOKEN },
      { token: TOKEN },
      { token: TOKEN },
    ]);

    // A confirm with no answer, and the link no longer open: claims nothing it can't prove.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await api(page, PREVIEW, open, { data: { state: 'invalid' } });
    await api(page, '/v1/me/account-reset/confirm', { status: 500 });
    await page.goto(`/account/reset#r=${TOKEN}`);
    await card(page).getByRole('button', { name: 'Reset my page' }).click();
    await expect(title(page)).toHaveText(
      'We couldn’t tell whether your page was reset',
    );
    await expect(posterBlock(page)).toContainText(
      'Open your dashboard to see where it stands.',
    );
    await expect(
      card(page).getByRole('link', { name: 'Go to your dashboard' }),
    ).not.toHaveClass(/ap-go--sec/);
    expect(urls.filter((url) => url.includes(TOKEN))).toEqual([]);
  });

  test('@alone A12 referral link: one beating heart and one line, then on', async ({
    page,
  }) => {
    await posterShows(page, true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Hold the move on so the page can be read.
    await page.route('**/v1/referrals/config', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue().catch(() => {});
    });
    await page.goto('/r/NOSUCHCODE?next=/pro');
    await expect(poster(page)).toHaveAttribute(
      'data-account-poster',
      'referral',
    );
    const line = poster(page).getByRole('status');
    await expect(line).toHaveText('Taking you to TipMe…');
    await expect(poster(page)).not.toContainText(
      /code|referral|invalid|not found/i,
    );
    await logoOnly(page);
    await expect(poster(page).locator('.ap-ref__heart')).not.toHaveCSS(
      'animation-name',
      'none',
    );
    await page.waitForURL(`${WEB_ORIGIN}/pro`);

    // Reduced motion: the heart stays still. Photographed while held.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    // The referral calls go unanswered, and the API's own link (where the page goes after its
    // deadline) answers 204, which a browser doesn't navigate to: the page stays on screen while it
    // is checked and photographed.
    await page.route('**/v1/referrals/r/**', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.route(/\/v1\/referrals\/(config|visit)$/, () => {});
    await page.goto('/r/NOSUCHCODE');
    await expect(poster(page).locator('.ap-ref__heart')).toHaveCSS(
      'animation-name',
      'none',
    );
    await atBothWidths(page, 'a12-going');
  });

  test('@alone the heart sticker spins on a press, and not under reduced motion', async ({
    page,
  }) => {
    await posterShows(page, true);
    await api(page, '/v1/handles/claim-link/preview', {
      data: {
        state: 'open',
        name: 'examplebrand',
        expiresAt: '2026-12-29T12:00:00.000Z',
      },
    });
    await api(page, '/v1/me/profile', {
      status: 401,
      error: 'UNAUTHENTICATED',
    });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(`/sign-up/claim#claim=${CLAIM}`);
    const sticker = posterBlock(page).locator('.dp-stk');
    await expect(sticker).toHaveAttribute('aria-hidden', 'true');
    await sticker.dispatchEvent('pointerdown');
    await expect(sticker).toHaveClass(/dp-spin/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await fresh(page, `/sign-up/claim#claim=${CLAIM}`);
    await posterBlock(page).locator('.dp-stk').dispatchEvent('pointerdown');
    await expect(posterBlock(page).locator('.dp-stk')).not.toHaveClass(
      /dp-spin/,
    );
  });
});
