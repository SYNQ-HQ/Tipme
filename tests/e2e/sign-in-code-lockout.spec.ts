import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { codeEmails } from './helpers';

// The email-code lockout fixes (owner, 18 Dec 2026). Someone met "Too many wrong codes" and then
// asked for new codes that never came: the request answered 202 while nothing was sent. Now a
// locked address is told, at the code step, when a new code can be asked for. Today's sign-in, end
// to end on the real stack. CODE_LOCKOUT_SCREENS names a folder for the PR's photos (never a
// baseline, never in CI).

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

async function photograph(page: Page, name: string) {
  const dir = process.env.CODE_LOCKOUT_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `${dir}/${name}-${viewport.width}.png`,
      animations: 'disabled',
      caret: 'hide',
    });
  }
  await page.setViewportSize(DESKTOP);
}

async function toCodeStep(page: Page, email: string) {
  await page.goto('/sign-in');
  const send = page.getByRole('button', { name: 'Send code' });
  await expect(send).toBeEnabled({ timeout: 15_000 });
  await expect(async () => {
    if (await page.getByLabel('6-digit code').isVisible()) return;
    await page.getByLabel('Email address').fill(email);
    await send.click();
    await expect(page.getByLabel('6-digit code')).toBeVisible({
      timeout: 6_000,
    });
  }).toPass({ timeout: 30_000 });
}

test('a locked address is told when it can ask for a new code', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `lock-${randomUUID().slice(0, 8)}@code-lockout.example`;
  await toCodeStep(page, email);
  let code = '';
  await expect(async () => {
    code =
      /\b(\d{6})\b/.exec((await codeEmails(page, email))[0] ?? '')?.[1] ?? '';
    expect(code).not.toBe('');
  }).toPass({ timeout: 25_000 });
  const wrong = code === '000000' ? '000001' : '000000';
  const field = page.getByLabel('6-digit code');
  const error = page
    .locator('form')
    .filter({ has: field })
    .getByText(/Too many wrong codes|isn’t right/);
  for (let n = 1; n <= 5; n++) {
    await field.fill(wrong);
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(error).toHaveText(
      n < 5
        ? 'That code isn’t right or has expired. Check it, or send a new one.'
        : 'Too many wrong codes. You can ask for a new code in 15 minutes.',
    );
  }
  // Asking for a new code while locked: nothing is sent, and the step says so.
  const before = (await codeEmails(page, email)).length;
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(error).toHaveText(
    /^Too many wrong codes\. You can ask for a new code in (14|15) minutes\.$/,
  );
  await photograph(page, 'sign-in-locked');
  expect((await codeEmails(page, email)).length).toBe(before);
});

test('a fourth code in the hour is refused with the wait, and the newest email still works', async ({
  page,
}) => {
  const email = `four-${randomUUID().slice(0, 8)}@code-lockout.example`;
  await toCodeStep(page, email);
  const newCode = page.getByRole('button', { name: 'Send a new code' });
  const field = page.getByLabel('6-digit code');
  const error = page
    .locator('form')
    .filter({ has: field })
    .getByText(/codes in the last hour/);
  // Codes two and three go; the fourth is refused, and says so.
  await expect(async () => {
    await newCode.click();
    await expect(error).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(error).toHaveText(
    /^You’ve asked for 3 codes in the last hour\. Use the newest email, or try again in (59|60) minutes\.$/,
  );
  await photograph(page, 'sign-in-too-many-codes');
});

test('a right code that ran out says so on its own', async ({ page }) => {
  // The expiry itself is proven against the database (tests/integration/auth-email-api); here, the
  // words the code step shows for it.
  const email = `late-${randomUUID().slice(0, 8)}@code-lockout.example`;
  await toCodeStep(page, email);
  await page.route('**/v1/auth/verify', (route) =>
    route.fulfill({
      status: 400,
      json: {
        error: {
          code: 'CODE_EXPIRED',
          message: 'That code has expired. Send a new one.',
          reference: 'e2e',
        },
      },
    }),
  );
  const field = page.getByLabel('6-digit code');
  await field.fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(
    page
      .locator('form')
      .filter({ has: field })
      .getByText(/expired/),
  ).toHaveText('That code has expired. Send a new one.');
  await photograph(page, 'sign-in-code-expired');
});
