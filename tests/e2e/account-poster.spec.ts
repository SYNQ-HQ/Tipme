import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  codeEmails,
  expectAccessible,
  identity,
  passClaimMoment,
  signInWithEmail,
} from './helpers';
import { setPosterSwitch } from './poster-switch';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The poster account pages behind the dashboard_poster switch (the account entry board A1–A7,
// approved with every board-question default on 15 Dec 2026): /sign-in, /sign-up (with the
// business path and ?handle=) and /dashboard/welcome pick the poster on the server while the switch
// is on, and today's pages otherwise. Presentation only: every step is today's hook (the same
// session check, code send and check, safeNext, handle check and claim, business steps, saves and
// redirects), so these walk them end to end in the poster. How it looks is checked by eye on the
// PR's photos (ACCOUNT_POSTER_SCREENS names a folder for them; never a baseline, never in CI).
//
// @alone: the switch changes pages for every visitor on the lane, so nothing may run beside these
// tests. The file runs in order in one worker: the switch-off test first, then the rest with it on.
test.describe.configure({ mode: 'serial', timeout: 180_000 });

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * At each width: no sideways scroll; and the photos (light and dark) when ACCOUNT_POSTER_SCREENS
 * names a folder. Back to the desktop, light, after.
 */
async function atBothWidths(page: Page, name: string) {
  const dir = process.env.ACCOUNT_POSTER_SCREENS;
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => fits(page)).toBe(true);
    if (!dir) continue;
    mkdirSync(dir, { recursive: true });
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // The welcome follows the dashboard's own theme (its saved choice, not the system's): for
      // the photo only, the frame is drawn the way that choice draws it.
      await page.evaluate((dark) => {
        const frame = document.querySelector<HTMLElement>('.dps');
        if (!frame || !document.querySelector('.acx--in')) return;
        frame.dataset.photoTheme ??= frame.dataset.theme ?? '';
        frame.dataset.theme = dark ? 'dark' : frame.dataset.photoTheme;
      }, scheme === 'dark');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: `${dir}/${name}-${viewport.width}-${scheme}.png`,
        // The claim moment is a fixed layer over the screen: photographed as the screen shows it.
        fullPage:
          viewport === PHONE &&
          (await page.locator('.claim-moment').count()) === 0,
        animations: 'disabled',
        caret: 'hide',
      });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>('.dps');
      if (frame?.dataset.photoTheme === undefined) return;
      frame.dataset.theme = frame.dataset.photoTheme;
      delete frame.dataset.photoTheme;
    });
  }
  await page.setViewportSize(DESKTOP);
}

/** The poster's own header: the TipMe logo alone; the site's header and footer hidden. */
async function expectPosterHeader(page: Page) {
  await expect(page.locator('header.site-header')).toBeHidden();
  await expect(page.locator('body > .site-footer')).toBeHidden();
  const header = page.locator('header.acx-top');
  await expect(header).toBeVisible();
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('link', { name: 'TipMe home' })).toBeVisible();
  await expect(header.getByRole('button')).toHaveCount(0);
}

/**
 * Waits until /sign-in draws the poster (or today's page): the web keeps the switch for 15 seconds
 * per instance (getEntryPosterOn, as /give), so a change shows within that, never at once.
 */
async function entryPosterShows(page: Page, on: boolean) {
  await expect
    .poll(
      async () => {
        await page.goto('/sign-in');
        return page.locator('main.acx').count();
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on ? 1 : 0);
}

const card = (page: Page) => page.locator('main .acx-c');
const poster = (page: Page) => page.locator('.acx-p');

/** The highlighted word on the poster headline is the board's one: black on purple, lilac on ink. */
async function expectHeadline(
  page: Page,
  name: string,
  word: string,
  colour: string,
) {
  const h1 = poster(page).getByRole('heading', { level: 1, name });
  await expect(h1).toBeVisible();
  const em = h1.locator('em');
  await expect(em).toHaveText(word);
  await expect(em).toHaveCSS('color', colour);
  // 40px and up on a phone too: the black word on purple (3.42:1) passes only as large text.
  expect(
    parseFloat(await h1.evaluate((el) => getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(32);
}

/** Sends the code with a held answer, so the busy state can be seen, then lets it go. */
async function holdNext(page: Page, path: string) {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${API_ORIGIN}${path}`, async (route) => {
    await held;
    await route.fallback();
  });
  return async () => {
    release();
    await page.unroute(`${API_ORIGIN}${path}`);
  };
}

async function typeEmail(page: Page, email: string) {
  const field = card(page).getByLabel('Email address');
  // A press before hydration reloads the form; fill once it answers.
  await expect(async () => {
    await field.fill(email);
    await expect(field).toHaveValue(email);
  }).toPass();
  return field;
}

const smallestText = (scope: Locator) =>
  scope.evaluate((root) => {
    let min = Infinity;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const ownText = [...el.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent?.trim(),
      );
      if (
        !ownText ||
        style.visibility === 'hidden' ||
        style.display === 'none' ||
        rect.width === 0 ||
        el.closest('.sr-only, [aria-hidden="true"]')
      )
        continue;
      min = Math.min(min, parseFloat(style.fontSize));
    }
    return min;
  });

test("@alone with the switch off, /sign-in, /sign-up and the welcome are today's pages", async ({
  page,
}, testInfo) => {
  await setPosterSwitch(false);
  await entryPosterShows(page, false);
  await page.setViewportSize(DESKTOP);

  await page.goto('/sign-in');
  await expect(page.locator('main.auth-page')).toHaveCount(1);
  await expect(page.locator('.auth-card')).toBeVisible();
  await expect(page.locator('main.acx, .acx-topwrap')).toHaveCount(0);
  await expect(page.locator('header.site-header')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Welcome back.' }),
  ).toBeVisible();
  // The poster's sheet is not even linked: nothing on today's page can change.
  expect(
    await page.evaluate(() =>
      [...document.styleSheets].some((sheet) => {
        try {
          return [...sheet.cssRules].some((rule) =>
            rule.cssText.includes('.acx-'),
          );
        } catch {
          return false;
        }
      }),
    ),
  ).toBe(false);

  await page.goto('/sign-up');
  await expect(page.locator('main.auth-page')).toHaveCount(1);
  await expect(page.locator('main.acx')).toHaveCount(0);
  await expect(
    page.getByRole('radiogroup', { name: 'What brings you to TipMe?' }),
  ).toBeVisible();

  // Today's three steps to today's welcome and claim moment.
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, '/sign-up');
  await expect(page.locator('main.acx')).toHaveCount(0);
  await page.getByLabel('Username').fill(who.handle);
  await expect(page.getByText(`@${who.handle} is available`)).toBeVisible();
  await page.getByRole('button', { name: `Claim @${who.handle}` }).click();
  await page.waitForURL(/\/dashboard\/welcome$/);
  await expect(page.locator('.claim-moment')).toBeVisible();
  await expect(page.locator('.acx')).toHaveCount(0);
  await passClaimMoment(page, who.handle);
  await expect(page.locator('section.welcome--hello')).toBeVisible();
  await expect(page.locator('.acx')).toHaveCount(0);
});

test.describe('with the switch on', () => {
  test.beforeAll(async () => {
    await setPosterSwitch(true);
  });
  // Runs even when a test fails, so the lane's later tests see today's pages again.
  test.afterAll(async () => {
    await setPosterSwitch(false);
  });

  let made: { email: string; handle: string } | null = null;

  test('@alone A3 → A2 → A5 → A6 → A7: the fork, the code, the username, the moment and the welcome to done', async ({
    page,
  }, testInfo) => {
    await entryPosterShows(page, true);
    await page.setViewportSize(DESKTOP);
    const who = identity(testInfo);

    // A3: the purple poster, the fork in the card, the three promises.
    await page.goto('/sign-up');
    await expect(
      page.locator('main.acx[data-account-poster="sign-up"]'),
    ).toBeVisible();
    await expectPosterHeader(page);
    await expectHeadline(
      page,
      'Your page, in a minute.',
      'minute.',
      'rgb(11, 11, 11)',
    );
    await expect(
      page.getByRole('list', { name: 'What to expect' }).getByRole('listitem'),
    ).toHaveText([
      'No card or bank details to start',
      'Your email stays private',
      'Skip anything and finish later',
    ]);
    const fork = card(page).getByRole('radiogroup', {
      name: 'What brings you to TipMe?',
    });
    await expect(fork).toBeVisible();
    await atBothWidths(page, 'a3-fork');
    await expectAccessible(page);
    // No choice: today's words, said once.
    await card(page).getByRole('button', { name: 'Continue' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'Choose one to continue. You can add the other later.',
    );
    await atBothWidths(page, 'a3-fork-error');
    await fork.getByRole('radio', { name: /^Get tipped/ }).check();
    await card(page).getByRole('button', { name: 'Continue' }).click();
    const progress = card(page).getByRole('list', {
      name: 'Creating your page',
    });
    await expect(progress.getByRole('listitem')).toHaveText([
      'Your email',
      'The code',
      'Your username',
    ]);
    await expect(progress.locator('[aria-current="step"]')).toHaveText(
      'Your email',
    );

    // A1/A3 states on the email step: not an email, then the code send held (busy), then sent.
    const email = await typeEmail(page, 'ada@example');
    await card(page).getByRole('button', { name: 'Send code' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'Enter your email address, for example ada@example.com.',
    );
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await atBothWidths(page, 'a3-email-invalid');
    await email.fill(who.email);
    await atBothWidths(page, 'a3-email');
    const letGo = await holdNext(page, '/v1/auth/code');
    await card(page).getByRole('button', { name: 'Send code' }).click();
    const sending = card(page).getByRole('button', { name: 'Sending…' });
    await expect(sending).toBeDisabled();
    await expect(sending).toHaveAttribute('aria-busy', 'true');
    await atBothWidths(page, 'a3-sending');
    await letGo();

    // A2: the code step; focus lands on the code field once the code is sent.
    const code = card(page).getByLabel('6-digit code');
    await expect(code).toBeFocused();
    await expect(progress.locator('[aria-current="step"]')).toHaveText(
      'The code',
    );
    await expect(
      card(page).getByRole('heading', { level: 2, name: 'Check your email.' }),
    ).toBeVisible();
    await atBothWidths(page, 'a2-sent');
    // A wrong code: today's words from the real check.
    await code.fill('000000');
    await card(page).getByRole('button', { name: 'Continue' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'That code isn’t right or has expired. Check it, or send a new one.',
    );
    await atBothWidths(page, 'a2-wrong');
    await expect(
      card(page).getByRole('button', { name: 'Use a different email' }),
    ).toBeVisible();
    // Then the real code from the pretend inbox. No second send: an address gets a few codes an
    // hour, and the A1 test below signs this one in twice more.
    let real = '';
    await expect(async () => {
      const mails = await codeEmails(page, who.email);
      real = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
      expect(real).not.toBe('');
    }).toPass({ timeout: 25_000 });
    await code.fill(real);
    await card(page).getByRole('button', { name: 'Continue' }).click();

    // A5: the username; the giant link follows the field.
    await expect(progress.locator('[aria-current="step"]')).toHaveText(
      'Your username',
    );
    const link = poster(page).locator('.acx-link');
    await expect(link).toHaveAttribute('aria-hidden', 'true');
    await expect(link.locator('b')).toHaveText('yourusername');
    await atBothWidths(page, 'a5-empty');
    const field = card(page).getByLabel('Username');
    await field.fill('ad');
    await expect(card(page).getByRole('alert')).toHaveText(
      'Use 3–30 letters, numbers or underscores.',
    );
    await expect(link.locator('b')).toHaveText('ad');
    await field.fill(who.handle);
    await expect(
      card(page).getByText(`@${who.handle} is available`),
    ).toBeVisible();
    await expect(link.locator('b')).toHaveText(who.handle);
    await atBothWidths(page, 'a5-available');
    await expectAccessible(page);
    // A 30-letter name stays on one line, with no sideways scroll on a phone.
    await field.fill('a'.repeat(30));
    await page.setViewportSize(PHONE);
    await expect.poll(() => fits(page)).toBe(true);
    const box = await link.locator('b').boundingBox();
    expect(box?.height ?? 999).toBeLessThan(140);
    await page.setViewportSize(DESKTOP);
    await field.fill(who.handle);
    await expect(
      card(page).getByText(`@${who.handle} is available`),
    ).toBeVisible();
    await card(page)
      .getByRole('button', { name: `Claim @${who.handle}` })
      .click();
    await page.waitForURL(/\/dashboard\/welcome$/);

    // A6: today's moment, once, in the poster style.
    const moment = page.getByRole('dialog', {
      name: `@${who.handle} is yours.`,
    });
    await expect(moment).toBeVisible();
    await expect(page.locator('.acx .claim-moment')).toBeVisible();
    await expect(moment.getByRole('button', { name: 'Continue' })).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await atBothWidths(page, 'a6-moment');
    await passClaimMoment(page, who.handle);

    // A7 hello: the purple poster; the header is the logo alone, no tabs, no stickers.
    const hello = page.locator('[data-account-poster="welcome-hello"]');
    await expect(hello).toBeVisible();
    await expect(page.locator('.dps-nav .dps-logo')).toBeVisible();
    await expect(page.locator('.dps-tabs, .dps-tabbar')).toHaveCount(0);
    await expect(page.locator('.dp-stkfab')).toHaveCount(0);
    await expectHeadline(
      page,
      'Welcome to TipMe.',
      'TipMe.',
      'rgb(11, 11, 11)',
    );
    await expect(
      poster(page).getByText(`@${who.handle}`, { exact: true }),
    ).toBeVisible();
    await atBothWidths(page, 'a7-hello');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Let’s set up your page' }).click();

    // Step 1: the phone preview follows the fields.
    const step1 = page.getByRole('heading', {
      level: 1,
      name: 'What should people call you?',
    });
    await expect(step1).toBeFocused();
    const preview = page.getByRole('complementary', {
      name: 'Preview of your page',
    });
    await expect(preview.locator('.acx-phone')).toBeVisible();
    await page.getByLabel('Your name').fill('Ada Example');
    await page.getByLabel('What you do').fill('Hair stylist');
    await expect(
      preview.getByRole('heading', { name: 'Ada Example' }),
    ).toBeVisible();
    await expect(preview.getByText('Hair stylist')).toBeVisible();
    await atBothWidths(page, 'a7-about');
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Continue' }).click();

    // Step 2, then step 3.
    await expect(
      page.getByRole('heading', { level: 1, name: /Nice to meet you, Ada\./ }),
    ).toBeFocused();
    await page
      .getByRole('textbox', { name: 'A line about you' })
      .fill('Example bio: a line about the work.');
    await atBothWidths(page, 'a7-bio');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Ready to put your page online?',
      }),
    ).toBeFocused();
    await atBothWidths(page, 'a7-live');
    await page.getByRole('button', { name: 'Make my page live' }).click();

    // Done: the poster with the tick and their name; the link and the way to the dashboard.
    const done = page.locator('[data-account-poster="welcome-done"]');
    await expect(done).toBeVisible();
    await expectHeadline(
      page,
      'You’re all set, Ada.',
      'Ada.',
      'rgb(11, 11, 11)',
    );
    await expect(page.locator('.acx-done')).toBeVisible();
    await expect(done.getByText(`/@${who.handle}`).first()).toBeVisible();
    await atBothWidths(page, 'a7-done');
    await expectAccessible(page);
    expect(await smallestText(page.locator('.acx--in'))).toBeGreaterThanOrEqual(
      13,
    );
    await page.getByRole('link', { name: 'Go to my dashboard' }).click();
    await page.waitForURL(/\/dashboard$/);
    made = who;
  });

  test('@alone A1: signing in goes to a safe ?next, never off the site; signed in already goes straight on', async ({
    page,
    context,
  }) => {
    test.skip(!made, 'needs the page made by the test above');
    const who = made!;
    await entryPosterShows(page, true);
    await page.setViewportSize(DESKTOP);

    // A1 on its own: the poster, the card, the same two links as today.
    await page.goto('/sign-in?next=/dashboard/settings');
    await expect(
      page.locator('main.acx[data-account-poster="sign-in"]'),
    ).toBeVisible();
    await expectPosterHeader(page);
    await expectHeadline(page, 'Welcome back.', 'back.', 'rgb(11, 11, 11)');
    await expect(
      card(page).getByRole('link', { name: 'Create your page' }),
    ).toHaveAttribute('href', '/sign-up');
    await expect(
      card(page).getByRole('link', { name: 'Can’t get into your email?' }),
    ).toHaveAttribute('href', '/recover');
    await expect(
      card(page).getByText(
        'We’ll email you a 6-digit code. Signing in with a phone number is coming soon.',
      ),
    ).toBeVisible();
    await atBothWidths(page, 'a1-empty');
    await expectAccessible(page);
    expect(await smallestText(page.locator('main.acx'))).toBeGreaterThanOrEqual(
      13,
    );

    // Too many codes, and a send that never reached us: today's words.
    await page.route(`${API_ORIGIN}/v1/auth/code`, (route) =>
      route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED' } } }),
    );
    await typeEmail(page, who.email);
    await card(page).getByRole('button', { name: 'Send code' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'Too many codes were requested. Please wait a while and try again.',
    );
    await atBothWidths(page, 'a1-limited');
    await page.unroute(`${API_ORIGIN}/v1/auth/code`);
    await page.route(`${API_ORIGIN}/v1/auth/code`, (route) => route.abort());
    await card(page).getByRole('button', { name: 'Send code' }).click();
    await expect(card(page).getByRole('alert')).toHaveText(
      'We couldn’t send a code. Check your connection and try again.',
    );
    await page.unroute(`${API_ORIGIN}/v1/auth/code`);

    // The real sign-in: back to the safe ?next.
    await signInWithEmail(page, who.email, null);
    await page.waitForURL(/\/dashboard\/settings$/);

    // Already signed in: /sign-in waits (#506) — the line shows, the form stays hidden — then sends
    // them on, to a safe ?next.
    let letCheck!: () => void;
    const checked = new Promise<void>((resolve) => (letCheck = resolve));
    await page.route('**/v1/me/profile', async (route) => {
      await checked;
      await route.continue();
    });
    // The browser's signed-in note, written by the dashboard's own calls once they answer.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('tipme:signed-in')))
      .toBe('1');
    await page.goto('/sign-in?next=/dashboard/tips');
    await expect(
      page.getByRole('status').filter({ hasText: 'Opening your dashboard…' }),
    ).toBeVisible();
    await expect(card(page).getByLabel('Email address')).toBeHidden();
    letCheck();
    await page.waitForURL(/\/dashboard\/tips$/);
    await page.unroute('**/v1/me/profile');

    // An address off the site is never followed: the dashboard instead.
    for (const next of [
      'https://evil.example/x',
      '//evil.example/x',
      '/\\evil.example',
    ]) {
      await page.goto(`/sign-in?next=${encodeURIComponent(next)}`);
      await page.waitForURL(/\/dashboard$/);
      expect(new URL(page.url()).origin).toBe(WEB_ORIGIN);
    }

    // A check that says signed out shows the form, as today.
    await page.route('**/v1/me/profile', (route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: 'UNAUTHENTICATED' } },
      }),
    );
    await page.goto('/sign-in');
    await expect(card(page).getByLabel('Email address')).toBeVisible();
    await page.unroute('**/v1/me/profile');

    // Signed out again: an off-site ?next through the form lands on the dashboard too.
    await context.clearCookies();
    await page.evaluate(() => localStorage.clear());
    await page.goto(
      `/sign-in?next=${encodeURIComponent('https://evil.example/x')}`,
    );
    await expect(card(page).getByLabel('Email address')).toBeVisible();
    await signInWithEmail(page, who.email, null);
    await page.waitForURL(/\/dashboard$/);
    expect(new URL(page.url()).origin).toBe(WEB_ORIGIN);
  });

  test('@alone A3 with ?handle= and A4 the business path on ink, to the business in the dashboard', async ({
    page,
  }, testInfo) => {
    await entryPosterShows(page, true);
    await page.setViewportSize(DESKTOP);

    // From the landing claim: the link to come on the poster while they do the email (question 8).
    await page.goto('/sign-up?handle=ada_example');
    await expect(poster(page).locator('.acx-link b')).toHaveText('ada_example');
    await expect(
      card(page).getByRole('list', { name: 'Creating your page' }),
    ).toBeVisible();
    await atBothWidths(page, 'a3-handle');

    // ?for=business: the ink poster, no sticker, four steps.
    const who = identity(testInfo);
    const slug = `suya-${randomUUID().slice(0, 8)}`;
    await page.goto('/sign-up?for=business');
    await expect(page.locator('.acx-p--ink')).toBeVisible();
    await expect(page.locator('.acx-p--ink .acx-stkbox')).toHaveCount(0);
    await expectHeadline(
      page,
      'Your business on TipMe.',
      'TipMe.',
      'rgb(181, 140, 255)',
    );
    const steps = card(page).getByRole('list', {
      name: 'Signing up your business',
    });
    await expect(steps.getByRole('listitem')).toHaveText([
      'Your email',
      'The code',
      'Your business',
      'First location',
    ]);
    await atBothWidths(page, 'a3-business');
    await signInWithEmail(page, who.email, null);

    // A4 step 3: missing fields are said, focus on the first; then filled.
    await expect(
      card(page).getByRole('heading', {
        level: 2,
        name: 'Tell us about your business.',
      }),
    ).toBeVisible();
    await atBothWidths(page, 'a4-business');
    await card(page).getByRole('button', { name: 'Continue' }).click();
    await expect(
      card(page).getByText('Enter your business’s name.'),
    ).toBeVisible();
    await expect(card(page).getByLabel('Business name')).toBeFocused();
    await atBothWidths(page, 'a4-business-error');
    await card(page).getByLabel('Business name').fill('Tunde’s Suya Spot');
    await card(page).getByLabel('Address on TipMe', { exact: true }).fill(slug);
    await expect(card(page).getByText(`/b/${slug}`)).toBeVisible();
    // The logo row opens today's file input.
    const chooser = page.waitForEvent('filechooser');
    await card(page).locator('.acx-file').click();
    await (await chooser).setFiles([]);
    await expectAccessible(page);
    await card(page).getByRole('button', { name: 'Continue' }).click();

    // A4 step 4: the confirmed email is the contact; send to TipMe.
    await expect(card(page).getByText(who.email)).toBeVisible();
    await card(page).getByLabel('Your name').fill('Tunde Bakare');
    await card(page).getByLabel('Location name').fill('Allen Avenue');
    await card(page)
      .getByLabel('Location address on TipMe', { exact: true })
      .fill('allen');
    await card(page)
      .getByLabel('Street address')
      .fill('14 Allen Avenue, Ikeja, Lagos');
    await atBothWidths(page, 'a4-location');
    await expectAccessible(page);
    await card(page).getByRole('button', { name: 'Send to TipMe' }).click();
    await page.waitForURL(/\/dashboard\/business\?business=[0-9a-f-]{36}$/);
  });
});
