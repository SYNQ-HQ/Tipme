import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { answer, heart } from './redesign-join';
import { redesignOn } from './redesign-preview';

// Turning off one kind of email from the link in it, redesigned (batch 7, approved 25 Dec 2026). The
// request is today's (use-unsubscribe.ts).

const PATH = '/v1/mail/unsubscribe';
const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}

test('it asks first, says when it failed, then turns off that kind alone @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes(PATH)) posts += 1;
  });
  await answer(page, PATH, { status: 500, error: 'INTERNAL_ERROR' });
  await page.goto('/email/unsubscribed?t=not-a-real-token');
  await title(page, 'Turn off this email?');
  await expect(
    page.getByText(/^Sign-in codes, security warnings/),
  ).toBeVisible();
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await sound(page);
  // Mail scanners open every link: opening it changes nothing.
  expect(posts).toBe(0);

  await page.getByRole('button', { name: 'Turn off this email' }).click();
  await expect(page.locator('.pub-note[role="alert"]')).toContainText(
    'That didn’t go through',
  );
  await expect(heart(page)).toHaveAttribute('data-mood', 'oops');
  await sound(page);

  await page.unrouteAll();
  await answer(page, PATH, { data: { type: 'tip_received' } });
  await page.getByRole('button', { name: 'Try again' }).click();
  await title(page, 'You’re unsubscribed');
  await expect(page.getByRole('status')).toContainText(
    'You won’t get emails about each tip any more. Security emails will still reach you, because they protect your account.',
  );
  await expect(
    page.getByRole('link', { name: 'Manage your emails' }),
  ).toHaveAttribute('href', '/dashboard/settings#emails');
  await sound(page);
  expect(posts).toBe(2);
});

test('a link that doesn’t work, with or without a token', async ({ page }) => {
  await redesignOn(page);
  await page.goto('/email/unsubscribed');
  await title(page, 'This link doesn’t work');
  await answer(page, PATH, { status: 400, error: 'UNSUBSCRIBE_INVALID' });
  await page.goto('/email/unsubscribed?t=not-a-real-token');
  await page.getByRole('button', { name: 'Turn off this email' }).click();
  await title(page, 'This link doesn’t work');
  await expect(
    page.getByRole('link', { name: 'Change your emails in settings' }),
  ).toBeVisible();
  await sound(page);
});

test('with the switch off, the page is today’s', async ({ page }) => {
  await page.goto('/email/unsubscribed?t=not-a-real-token');
  await expect(page.locator('.auth-card')).toBeVisible();
  await expect(page.locator('.pub')).toHaveCount(0);
});
