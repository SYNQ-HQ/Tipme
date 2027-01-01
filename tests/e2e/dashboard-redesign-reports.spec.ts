import type {
  BusinessDetail,
  BusinessReport,
  ReportPerson,
  ReportPlace,
} from '../../packages/contracts/src';
import { expect, test, type Page } from '@playwright/test';
import { accountOf, seedBusiness } from './business-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { redesignOn } from './redesign-preview';
import { photo } from './report-photos';

// Business Pro's reports on the screen (board batch 49, approved 1 Jan 2027). What a report may say and
// who may open one is proved on the database and through the API; here the answers are made up.

test.slow();

const n = (count: number) => ({ n: count });
const person = (
  shownName: string,
  tips: number,
  before: number,
): ReportPerson => ({
  memberId: shownName,
  shownName,
  tips: n(tips),
  before: n(before),
});
const place = (
  name: string,
  tips: number,
  before: number,
  totalMinor: string,
  people: ReportPerson[],
): ReportPlace => ({
  locationId: name,
  name,
  tips: n(tips),
  before: n(before),
  amount: { totalMinor, missing: null },
  byDay: [],
  busiest: null,
  praised: [],
  people,
  peopleHidden: false,
});
const NOVEMBER: BusinessReport = {
  period: 'month',
  from: '2026-11',
  to: '2026-11',
  soFar: false,
  before: { from: '2026-10', to: '2026-10' },
  tips: n(182),
  tipsBefore: n(172),
  amount: { totalMinor: '45930000', missing: null },
  amountBefore: '43115000',
  places: [
    place('Yaba', 118, 101, '28740000', [
      person('Ime Udo', 48, 40),
      person('Blessing Okafor', 41, 37),
      person('Emeka Obi', 29, 24),
    ]),
    place('Ikeja', 64, 71, '17190000', [
      person('Tunde Bello', 28, 34),
      person('Sade Alabi', 20, 22),
      person('Chioma Eze', 16, 15),
    ]),
  ],
  busiest: { day: 5, fromHour: 19, toHour: 22 },
  grid: [
    [1, 1, 2, 1],
    [0, 1, 1, 1],
    [1, 1, 2, 2],
    [1, 2, 2, 2],
    [1, 3, 3, 4],
    [2, 4, 3, 3],
    [1, 2, 2, 1],
  ],
  praised: [
    { tag: 'friendly', n: 61 },
    { tag: 'fast', n: 38 },
    { tag: 'extra_mile', n: 19 },
  ],
  days: [],
  shared: false,
  older: '2026-10',
  newer: null,
};
const REFUSED = {
  status: 500,
  json: { error: { code: 'INTERNAL_ERROR', message: 'No' } },
};

async function running(
  page: Page,
  testInfo: Parameters<typeof signUpRecipient>[1],
  plan: 'free' | 'pro',
) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const { businessId } = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
  });
  const base = `**/v1/me/businesses/${businessId}`;
  let detail: BusinessDetail | null = null;
  await page.route(base, async (route) => {
    detail ??= (await (await route.fetch()).json()).data;
    await route.fulfill({ json: { data: { ...detail, plan, extras: true } } });
  });
  await redesignOn(page);
  return base;
}
const main = (page: Page) => page.locator('main.dr');
test('an owner reads a month, goes back, saves both files and turns the email off @mobile', async ({
  page,
}, testInfo) => {
  const base = await running(page, testInfo, 'pro');
  const asked: string[] = [];
  let failing = false;
  await page.route(`${base}/report?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    if (failing) return route.fulfill(REFUSED);
    const report: BusinessReport =
      query.get('period') === 'year'
        ? {
            ...NOVEMBER,
            period: 'year',
            from: '2026-01',
            soFar: true,
            before: null,
            tipsBefore: null,
            amount: {
              totalMinor: '123456789000',
              missing: { counted: 1100, all: 1163 },
            },
            amountBefore: null,
            tips: n(1163),
            older: null,
          }
        : query.get('month') === '2026-10'
          ? {
              ...NOVEMBER,
              from: '2026-10',
              to: '2026-10',
              before: null,
              tips: n(172),
              amount: { hidden: true },
              older: null,
              newer: '2026-11',
            }
          : NOVEMBER;
    return route.fulfill({
      json: { data: { emailMe: true, accountant: null, report } },
    });
  });
  await page.goto('/dashboard/business');
  const at = main(page);
  const nav = at.getByRole('navigation', { name: 'Business', exact: true });
  const link = nav.getByRole('link', { name: /^Reports/ });
  if (await page.evaluate(() => matchMedia('(max-width: 860px)').matches))
    await expect(link).toContainText('November is ready');
  await link.click();
  const part = at.getByRole('region', { name: 'Reports', exact: true });
  const month = part.getByRole('region', { name: 'November 2026' });
  await expect(month).toContainText('Your staff kept');
  await expect(month).toContainText('₦459,300');
  await expect(month).toContainText('182 tips. ₦28,150 more than October');
  const places = part.getByRole('region', { name: 'Places' });
  await expect(places.getByRole('listitem')).toHaveText([
    /Yaba₦287,400118 tips17 more than October/,
    /Ikeja₦171,90064 tips7 fewer than October/,
  ]);
  await expect(part.getByRole('region', { name: 'Busiest' })).toContainText(
    'Friday, 19:00 to 22:00',
  );
  await expect(
    part.getByRole('row', { name: /^Ime Udo 48 40$/ }),
  ).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await photo(page, 'month', testInfo.project.name);

  // The files: named for the business and the month, and the button comes back after a failure.
  let refuse = true;
  await page.route(/\/report\.(pdf|xlsx)\?/, (route) =>
    refuse
      ? route.fulfill(REFUSED)
      : route.fulfill({ contentType: 'application/pdf', body: '%PDF-' }),
  );
  const save = month.getByRole('button', { name: 'Download report' });
  await save.click();
  await expect(
    at.getByText('That didn’t download. Please try again.'),
  ).toBeVisible();
  refuse = false;
  for (const [name, file, said] of [
    ['Download report', 'tipme-mama-put-2026-11.pdf', 'Report saved'],
    ['Spreadsheet', 'tipme-mama-put-2026-11.xlsx', 'Spreadsheet saved'],
  ] as const) {
    const saved = page.waitForEvent('download');
    await month.getByRole('button', { name }).click();
    expect((await saved).suggestedFilename()).toBe(file);
    await expect(at.getByText(said)).toBeVisible();
  }

  // Back a month, where too few people were tipped for an amount.
  await month.getByRole('button', { name: 'Earlier' }).click();
  const october = part.getByRole('region', { name: 'October 2026' });
  await expect(october).toContainText('172 tips');
  await expect(october).toContainText(
    'Amounts show once at least 3 of your staff are tipped.',
  );
  await expect(october).not.toContainText(/₦\d/);
  await expect(
    october.getByRole('button', { name: 'Earlier' }),
  ).toHaveAttribute('aria-disabled', 'true');
  await october.getByRole('button', { name: 'Later' }).click();
  await expect(month).toBeVisible();

  // A year, and a figure as long as they come.
  await part.getByRole('button', { name: 'Year' }).click();
  const year = part.getByRole('region', { name: '2026 so far' });
  await expect(year).toContainText('₦1,234,567,890');
  await expect(year).toContainText('From 1,100 of 1,163 tips.');
  expect(await fitsViewport(page)).toBe(true);
  expect(asked.at(-1)).toBe('period=year');

  // The email: shown at once, and put back when it wasn't saved.
  const email = part.getByRole('switch', { name: 'Email me when it’s ready' });
  await expect(email).toHaveAttribute('aria-checked', 'true');
  let saves = false;
  await page.route(`${base}/report/email`, (route) =>
    saves
      ? route.fulfill({ json: { data: { emailMe: false } } })
      : route.fulfill(REFUSED),
  );
  await email.click();
  await expect(
    at.getByText('That didn’t save. Please try again.'),
  ).toBeVisible();
  await expect(email).toHaveAttribute('aria-checked', 'true');
  saves = true;
  await email.click();
  await expect(email).toHaveAttribute('aria-checked', 'false');

  // Hidden amounts are nowhere.
  await page.evaluate(() => localStorage.setItem('tm-hide-balance', '1'));
  await page.reload();
  await expect(month).toContainText('182 tips');
  await expect(part).not.toContainText(/₦\d/);

  // A report that doesn't load can be asked for again.
  failing = true;
  await part.getByRole('button', { name: '3 months' }).click();
  await expect(part.getByRole('alert')).toContainText(
    'This report didn’t load.',
  );
  failing = false;
  await part.getByRole('button', { name: 'Try again' }).click();
  await expect(month).toBeVisible();
});

test('before the first month is over the page says when the first report comes @mobile', async ({
  page,
}, testInfo) => {
  const base = await running(page, testInfo, 'pro');
  await page.route(`${base}/report?*`, (route) =>
    route.fulfill({
      json: {
        data: {
          emailMe: true,
          accountant: null,
          report: null,
          first: { on: '2027-01-01', month: '2026-12' },
        },
      },
    }),
  );
  await page.goto('/dashboard/business#reports');
  const at = main(page);
  await expect(
    at.getByText('Your first report comes on 1 January'),
  ).toBeVisible();
  await expect(at.getByText('It covers December.')).toBeVisible();
  await photo(page, 'first', testInfo.project.name);
});

test('on Free it says what reports are, with an example, and asks for nothing @mobile', async ({
  page,
}, testInfo) => {
  const base = await running(page, testInfo, 'free');
  let asked = 0;
  await page.route(`${base}/report?*`, (route) => {
    asked += 1;
    return route.fulfill(REFUSED);
  });
  await page.goto('/dashboard/business#reports');
  const at = main(page);
  await expect(at.getByText('See how each month went')).toBeVisible();
  const example = at.getByRole('region', { name: 'An example' });
  await expect(example).toContainText('Yaba');
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await photo(page, 'free', testInfo.project.name);
  await expect(
    at.getByRole('link', { name: 'See Business Pro' }),
  ).toHaveAttribute('href', '#plan');
  expect(asked).toBe(0);
});

test('an owner adds their accountant, changes them and removes them @mobile', async ({
  page,
}, testInfo) => {
  const base = await running(page, testInfo, 'pro');
  await page.route(`${base}/report?*`, (route) =>
    route.fulfill({
      json: { data: { emailMe: true, accountant: null, report: NOVEMBER } },
    }),
  );
  const sent: [string, unknown][] = [];
  let failing = true;
  await page.route(`${base}/report/accountant`, (route) => {
    const request = route.request();
    const body = request.postDataJSON() as { email: string } | null;
    sent.push([request.method(), body]);
    return failing
      ? route.fulfill(REFUSED)
      : route.fulfill({
          json: { data: { accountant: body && { ...body, stopped: false } } },
        });
  });
  await page.goto('/dashboard/business#reports');
  const at = main(page);
  const month = at.getByRole('region', { name: 'Every month' });
  const add = month.getByRole('button', { name: /^Add your accountant/ });
  await expect(add).toContainText('They get each report, and nothing else');
  await photo(page, 'row', testInfo.project.name);
  await add.click();
  const sheet = page.getByRole('dialog', { name: 'Add your accountant' });
  const email = sheet.getByLabel('Their email');
  await expect(sheet).toContainText('They can’t see your dashboard.');

  // Not an email: said at the field, and nothing is sent.
  await email.fill('accounts@');
  await sheet.getByRole('button', { name: 'Add them' }).click();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(sheet.getByRole('alert').first()).toHaveText(
    'Enter an email, like name@example.com.',
  );
  expect(sent).toEqual([]);
  await expectAccessible(page);
  await photo(page, 'notemail', testInfo.project.name);

  // A failure keeps what was typed.
  await email.fill('Accounts@OkonBooks.example');
  await sheet.getByRole('button', { name: 'Add them' }).click();
  await expect(sheet).toContainText('That didn’t save. Please try again.');
  await expect(email).toHaveValue('Accounts@OkonBooks.example');
  failing = false;
  await sheet.getByRole('button', { name: 'Add them' }).click();
  await expect(
    at.getByText('Added. They get the next report on 1 January'),
  ).toBeVisible();
  expect(sent.at(-1)).toEqual(['PUT', { email: 'accounts@okonbooks.example' }]);

  const theirs = month.getByRole('button', { name: /^Your accountant/ });
  await expect(theirs).toContainText('accounts@okonbooks.example');
  await theirs.click();
  const again = page.getByRole('dialog', { name: 'Your accountant' });
  await expect(again.getByLabel('Their email')).toHaveValue(
    'accounts@okonbooks.example',
  );
  await photo(page, 'added', testInfo.project.name);
  // The same email again adds nobody.
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(again).toBeHidden();
  expect(sent.length).toBe(2);
  await theirs.click();
  await again.getByRole('button', { name: 'Remove them' }).click();
  await expect(
    at.getByText('Removed. Their links stopped working'),
  ).toBeVisible();
  expect(sent.at(-1)).toEqual(['DELETE', null]);
  await expect(add).toBeVisible();
});
