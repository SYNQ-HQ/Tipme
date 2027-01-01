import { expect, test, type Page } from '@playwright/test';
import {
  codeEmails,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The website's lock (ADR-0026), end to end against the real server: nothing is answered here. Two
// switches everyone on the lane feels, so it runs @alone and turns them off again. Being away is made
// by moving the server's own time for this browser back.

const PIN = '4821';
const lockedPage = (page: Page) => page.locator('[data-pub="locked"]');
const title = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'TipMe is locked' });
const row = (page: Page) =>
  page.getByRole('switch', { name: 'Lock this browser' });

const setSwitches = (on: boolean) =>
  sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     SELECT key, $1, 'staff', now(), 'Set by the e2e test'
     FROM unnest(ARRAY['browser_lock', 'withdrawal_pin']) AS key
     ON CONFLICT (key) DO UPDATE SET enabled = $1, source = 'staff', changed_at = now()`,
    [on],
  );
/** Every open browser with the lock on has now been left for longer than it allows. */
const leave = () =>
  sql(
    `UPDATE sessions SET open_until = now() - interval '1 second' WHERE open_until IS NOT NULL`,
  );

async function newestCode(page: Page, email: string, subject: string) {
  let code = '';
  await expect(async () => {
    const [mail = ''] = await codeEmails(page, email, subject);
    code = /\b(\d{6})\b/.exec(mail)?.[1] ?? '';
    expect(code).not.toBe('');
  }).toPass({ timeout: 30_000 });
  return code;
}

async function setPin(page: Page, email: string) {
  const headers = { origin: WEB_ORIGIN, 'x-tipme-csrf': '1' };
  const url = `${API_ORIGIN}/v1/me/withdrawal-pin`;
  // The API keeps its switches for up to 15 seconds.
  await expect
    .poll(
      async () => (await (await page.request.get(url)).json()).data?.required,
      { timeout: 30_000 },
    )
    .toBe(true);
  expect(
    (await page.request.post(`${url}/code`, { headers, data: {} })).ok(),
  ).toBe(true);
  const emailCode = await newestCode(
    page,
    email,
    'Confirm your TipMe withdrawal PIN',
  );
  expect(
    (
      await page.request.put(url, { headers, data: { emailCode, pin: PIN } })
    ).ok(),
  ).toBe(true);
}

/** By another page first: signing up ends on Settings, and a change of hash alone loads nothing. */
async function openSecurity(page: Page) {
  await page.goto('/dashboard/help');
  await page.goto('/dashboard/settings#security');
}

async function picture(page: Page, name: string) {
  const folder = process.env.LOCK_SCREENS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png` });
}

test('@alone a browser left alone locks, and only the PIN or an emailed code opens it', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { handle, email } = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await setSwitches(true);
  try {
    await setPin(page, email);
    await openSecurity(page);
    await expect(row(page)).toHaveAttribute('aria-checked', 'false');
    await row(page).click();
    await expect(row(page)).toHaveAttribute('aria-checked', 'true');
    await picture(page, 'settings-390');

    // Left alone, then loaded again: the locked page, and nothing of theirs behind it.
    await leave();
    await page.reload();
    await expect(title(page)).toBeVisible();
    await expect(lockedPage(page)).toContainText(`@${handle}`);
    await expect(page.locator('main.dr')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(email);
    await expect(page.getByLabel('Withdrawal PIN')).toBeFocused();
    expect(await fitsViewport(page)).toBe(true);
    await expectAccessible(page);
    await picture(page, 'locked-390');

    await page.getByLabel('Withdrawal PIN').fill('9753');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(lockedPage(page).getByRole('alert')).toHaveText(
      'That PIN isn’t right. 4 tries left.',
    );
    await expect(page.getByLabel('Withdrawal PIN')).toHaveValue('');
    await picture(page, 'wrong-390');
    await page.getByLabel('Withdrawal PIN').fill(PIN);
    await page.keyboard.press('Enter');
    // Back on the page they were on.
    await expect(row(page)).toHaveAttribute('aria-checked', 'true');
    await expect(page).toHaveURL('/dashboard/settings#security');

    // A second tab is the same browser: it locks when it asks for anything, and one PIN opens both.
    const second = await page.context().newPage();
    await second.goto('/dashboard/settings#security');
    await expect(row(second)).toBeVisible();
    await leave();
    await second.reload();
    await expect(title(second)).toBeVisible();
    await page.reload();
    await expect(title(page)).toBeVisible();
    await second.getByLabel('Withdrawal PIN').fill(PIN);
    await second.getByRole('button', { name: 'Unlock' }).click();
    await expect(row(second)).toBeVisible();
    await expect(row(page)).toBeVisible();
    await second.close();

    // The emailed code instead.
    await leave();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await expect(title(page)).toBeVisible();
    await picture(page, 'locked-1280');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await expect(
      page.getByRole('heading', { name: 'Check your email' }),
    ).toBeVisible();
    await picture(page, 'code-1280');
    const code = await newestCode(page, email, 'Unlock TipMe in your browser');
    await page.getByLabel('6-digit code').fill(code);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(row(page)).toBeVisible();

    // Turned off, it stays open; and a locked browser can always be signed out.
    await row(page).click();
    await expect(row(page)).toHaveAttribute('aria-checked', 'false');
    await row(page).click();
    await expect(row(page)).toHaveAttribute('aria-checked', 'true');
    await picture(page, 'settings-1280');
    await leave();
    // Another page of the site asks a locked browser to sign in, not to wait.
    await page.goto('/sign-in');
    await expect(page.getByLabel('Email')).toBeVisible();
    await page.goto('/dashboard');
    await expect(title(page)).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/sign-in');
    await expect(page.getByLabel('Email')).toBeVisible();
  } finally {
    await setSwitches(false);
  }
});

test('@alone the page goes away by itself after 15 minutes, before anything is asked', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { email } = await signUpRecipient(page, testInfo);
  await redesignOn(page);
  await setSwitches(true);
  try {
    await setPin(page, email);
    await page.clock.install();
    await openSecurity(page);
    await expect(row(page)).toBeVisible({ timeout: 30_000 });
    await row(page).click();
    await expect(row(page)).toHaveAttribute('aria-checked', 'true');
    // Still here ten minutes on, and used: another fifteen from now.
    await page.clock.fastForward('10:00');
    const told = page.waitForResponse((answer) =>
      answer.url().endsWith('/v1/me/browser-lock/active'),
    );
    await page.keyboard.press('Shift');
    expect((await told).status()).toBe(200);
    await page.clock.fastForward('10:00');
    await expect(row(page)).toBeVisible();
    await leave();
    // With no connection at all, and none for the locked page's own code either.
    await page.context().setOffline(true);
    await page.clock.fastForward('06:00');
    await expect(title(page)).toBeVisible();
    await expect(page.locator('main.dr')).toHaveCount(0);
    await page.context().setOffline(false);
    await page.clock.fastForward('00:05');
    await page.getByLabel('Withdrawal PIN').fill(PIN);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(row(page)).toBeVisible();
  } finally {
    await setSwitches(false);
  }
});
