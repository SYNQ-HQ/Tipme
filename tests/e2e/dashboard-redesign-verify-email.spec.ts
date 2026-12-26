import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { answer, heart } from './redesign-join';
import { redesignOn } from './redesign-preview';

// Confirming an email from its link, redesigned (batch 7, approved 25 Dec 2026). The token's handling
// is today's (use-verify-email.ts), which account-poster-links.spec.ts covers for the other two looks.

const CONFIRM = '/v1/auth/email/confirm';
const title = (page: Page, name: string) =>
  expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
async function sound(page: Page) {
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}
async function open(page: Page, reply: Parameters<typeof answer>[2]) {
  await page.unrouteAll();
  await answer(page, CONFIRM, reply);
  await page.goto('about:blank');
  await page.goto('/verify-email#v=not-a-real-token');
}

test('a good link confirms the email, and its token never rides in an address @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await open(page, { data: {} });
  await title(page, 'Your email is verified');
  await expect(heart(page)).toHaveAttribute('data-mood', 'glad');
  await expect(
    page.getByRole('link', { name: 'Go to your dashboard' }),
  ).toHaveAttribute('href', '/dashboard');
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  expect(asked.filter((url) => url.includes('not-a-real-token'))).toEqual([]);
  await expect(page.locator('.site-header')).toBeHidden();
  await sound(page);
});

test('a link that doesn’t work says so, with the way to a new one', async ({
  page,
}) => {
  await redesignOn(page);
  await open(page, { status: 400, error: 'VERIFICATION_INVALID' });
  await title(page, 'This link doesn’t work');
  await expect(heart(page)).toHaveAttribute('data-mood', 'wonder');
  await expect(
    page.getByRole('link', { name: 'Open settings' }),
  ).toHaveAttribute('href', '/dashboard/settings');
  await sound(page);
});

test('no answer is not a bad link: Try again sends the same token @mobile', async ({
  page,
}) => {
  await redesignOn(page);
  await page.route(
    (url) => url.pathname === CONFIRM,
    (route) => route.abort('internetdisconnected'),
  );
  await page.goto('/verify-email#v=not-a-real-token');
  await title(page, 'We couldn’t check your link');
  await expect(heart(page)).toHaveAttribute('data-mood', 'oops');
  await expect(page.getByText(/expired/)).toHaveCount(0);
  await sound(page);
  await page.unrouteAll();
  await answer(page, CONFIRM, { data: {} });
  const sent = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith(CONFIRM),
  );
  await page.getByRole('button', { name: 'Try again' }).click();
  expect((await sent).postDataJSON()).toEqual({ token: 'not-a-real-token' });
  await title(page, 'Your email is verified');
});

test('with the switch off, the page is today’s, and no answer reads as before', async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname === CONFIRM,
    (route) => route.abort('internetdisconnected'),
  );
  await page.goto('/verify-email#v=not-a-real-token');
  await expect(page.locator('main.auth-page .verify-card')).toContainText(
    'This link doesn’t work',
  );
  await expect(page.locator('.pub')).toHaveCount(0);
});
