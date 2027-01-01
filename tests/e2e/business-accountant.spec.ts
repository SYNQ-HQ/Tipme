import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport } from './helpers';
import { photo } from './report-photos';

// What a business's accountant opens (board batch 49, approved 1 Jan 2027; ADR-0028). Who may open what
// is proved on the database and through the API (business-accountant-api.test.mjs); here the answers are
// made up.

const LINK = '0b6c6f0e-3c1f-4c55-9a53-6d2f7f6a1c11';
const EMAIL = 'a•••@okonbooks.example';
const SHUT = { business: 'Mama Put', email: EMAIL, months: null };
const MONTHS = [
  { month: '2026-11', tips: { n: 182 } },
  { month: '2026-10', tips: { n: 1172 } },
  { month: '2026-09', tips: { fewerThan: 3 } },
];
const gone = {
  status: 404,
  json: { error: { code: 'NOT_FOUND', message: 'No' } },
};
const refused = (status: number, code: string) => ({
  status,
  json: { error: { code, message: 'No' } },
});
const title = (page: Page, name: string) =>
  page.getByRole('heading', { level: 1, name });

test('an accountant asks for a code, opens the reports and saves one @mobile', async ({
  page,
}, testInfo) => {
  const answer = { open: false, gone: false };
  let codes = 0;
  await page.route(`**/v1/report-links/${LINK}`, (route) =>
    answer.gone
      ? route.fulfill(gone)
      : route.fulfill({
          json: { data: answer.open ? { ...SHUT, months: MONTHS } : SHUT },
        }),
  );
  await page.route(`**/v1/report-links/${LINK}/code`, (route) => {
    codes += 1;
    return route.fulfill({ status: 202, json: { data: { sent: true } } });
  });
  await page.route(`**/v1/report-links/${LINK}/open`, (route) => {
    if (route.request().postDataJSON().code !== '204518')
      return route.fulfill(refused(400, 'CODE_INVALID'));
    answer.open = true;
    return route.fulfill({ json: { data: { open: true } } });
  });
  await page.goto(`/report/${LINK}`);
  await expect(title(page, 'See Mama Put’s reports')).toBeVisible();
  await expect(page.getByText(`We’ll send a code to ${EMAIL}.`)).toBeVisible();
  // Nobody's business is named where a link is previewed or kept.
  await expect(page).toHaveTitle(/Monthly reports/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    /noindex/,
  );
  await expectAccessible(page);
  await photo(page, 'acct-ask', testInfo.project.name);

  await page.getByRole('button', { name: 'Send the code' }).click();
  await expect(title(page, 'Check your email')).toBeVisible();
  const code = page.getByLabel('6-digit code');
  await expect(code).toBeFocused();
  await expect(
    page.getByText(`Enter the 6 digits we sent to ${EMAIL}.`),
  ).toBeVisible();
  await photo(page, 'acct-code', testInfo.project.name);
  await code.fill('111111');
  await page.getByRole('button', { name: 'Open the reports' }).click();
  await expect(
    page.getByText(
      'That code isn’t right or has expired. Check it, or get a new one.',
    ),
  ).toBeVisible();
  await expectAccessible(page);
  await photo(page, 'acct-wrong', testInfo.project.name);
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(
    page.getByText(`A new code is on its way to ${EMAIL}.`),
  ).toBeVisible();
  expect(codes).toBe(2);
  await code.fill('204518');
  await page.getByRole('button', { name: 'Open the reports' }).click();

  await expect(title(page, 'Mama Put')).toBeFocused();
  const rows = page.getByRole('listitem');
  await expect(rows).toHaveText([
    'November 2026182 tipsOpen',
    'October 20261,172 tipsOpen',
    'September 2026Fewer than 3 tipsOpen',
  ]);
  await expectAccessible(page);
  await photo(page, 'acct-list', testInfo.project.name);

  let file: 'refuse' | 'send' | 'over' = 'refuse';
  await page.route(`**/v1/report-links/${LINK}/report.pdf?*`, (route) =>
    file === 'refuse'
      ? route.fulfill(refused(500, 'INTERNAL_ERROR'))
      : file === 'over'
        ? route.fulfill(gone)
        : route.fulfill({ contentType: 'application/pdf', body: '%PDF-' }),
  );
  const november = page.getByRole('button', { name: /^November 2026/ });
  await november.click();
  await expect(
    page.getByText('That didn’t download. Please try again.'),
  ).toBeVisible();
  file = 'send';
  const saved = page.waitForEvent('download');
  await november.click();
  expect((await saved).suggestedFilename()).toBe('tipme-mama-put-2026-11.pdf');

  // Twelve hours on, a code is asked for again; and once removed, the link says only that.
  file = 'over';
  answer.open = false;
  await november.click();
  await expect(title(page, 'See Mama Put’s reports')).toBeVisible();
  answer.gone = true;
  await page.reload();
  await expect(title(page, 'This link has stopped working')).toBeVisible();
  await expect(page.getByText('Mama Put')).toHaveCount(0);
  await photo(page, 'acct-gone', testInfo.project.name);
});

test('too many codes, a dropped connection and a link nobody made are each said plainly @mobile', async ({
  page,
}) => {
  // The real API: no such link.
  await page.goto(`/report/${LINK}`);
  await expect(title(page, 'This link has stopped working')).toBeVisible();

  let down = true;
  await page.route(`**/v1/report-links/${LINK}`, (route) =>
    down
      ? route.fulfill(refused(500, 'INTERNAL_ERROR'))
      : route.fulfill({
          json: {
            data: {
              ...SHUT,
              business:
                'The Adaeze Okon School of Bridal Hair and Beauty, Lagos Island',
            },
          },
        }),
  );
  await page.route(`**/v1/report-links/${LINK}/code`, (route) =>
    route.fulfill({
      status: 429,
      json: {
        error: {
          code: 'TOO_MANY_CODES',
          message: 'No',
          retryAfterSeconds: 1200,
        },
      },
    }),
  );
  await page.reload();
  await expect(title(page, 'This page didn’t load')).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  const send = page.getByRole('button', { name: 'Send the code' });
  await send.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'try again in 20 minutes' }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await fitsViewport(page)).toBe(true);
});
