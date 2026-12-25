import { expect, type Page } from '@playwright/test';
import { codeEmails } from './helpers';

// The email and the code on the redesigned sign-in pages (components/pub/join-email-code.tsx).

/** The heart peeking over the card, or standing in it. Next keeps the page just left, hidden. */
export const heart = (page: Page) =>
  page.locator('.pub-join .dr-heart').filter({ visible: true });

export async function askForCode(page: Page, email: string) {
  await expect(page.getByRole('button', { name: 'Send my code' })).toBeEnabled({
    timeout: 15_000,
  });
  await expect(async () => {
    if (await page.getByLabel('6-digit code').isVisible()) return;
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Send my code' }).click();
    await expect(page.getByLabel('6-digit code')).toBeVisible({
      timeout: 6000,
    });
  }).toPass({ timeout: 30_000 });
}

export async function newestCode(page: Page, email: string) {
  let code = '';
  await expect(async () => {
    code =
      /\b(\d{6})\b/.exec((await codeEmails(page, email))[0] ?? '')?.[1] ?? '';
    expect(code).not.toBe('');
  }).toPass({ timeout: 25_000 });
  return code;
}

/** Through the email and the code, on whichever redesigned page holds them. */
export async function joinWithEmail(page: Page, email: string) {
  await askForCode(page, email);
  await page.getByLabel('6-digit code').fill(await newestCode(page, email));
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Answers one API route in the page, with what a cross-origin call with cookies needs. */
export const answer = (
  page: Page,
  path: string,
  reply: { status?: number; data?: unknown; error?: string },
) =>
  page.route(
    (url) => url.pathname === path,
    (route) =>
      route.fulfill({
        status: route.request().method() === 'OPTIONS' ? 204 : reply.status,
        headers: {
          'access-control-allow-origin': new URL(page.url()).origin,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': '*',
        },
        json: reply.error
          ? { error: { code: reply.error, message: 'x', requestId: 'x' } }
          : { data: reply.data ?? {} },
      }),
  );
