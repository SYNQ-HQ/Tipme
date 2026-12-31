import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { accountOf, seedBusiness, seedMember } from './business-fixtures';
import { businessOnlyOwner } from './business-signup-fixtures';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import { chooseAndSave, jpegOf } from './image-picker-helpers';
import { sql } from './ops-helpers';
import { PAPER, expectPrinted, sideGaps } from './printed-pages';
import { redesignOn } from './redesign-preview';
import { WEB_ORIGIN } from './stack';

// The redesigned Create your business and Print your codes (batch 4, approved 24 Dec 2026).

test.slow();

const main = (page: Page) => page.locator('main.dr');

test('a login with no page adds another business, after what is missing is marked @mobile', async ({
  page,
}, testInfo) => {
  const { userId, email } = await businessOnlyOwner(page, testInfo);
  await redesignOn(page);
  await page.goto('/dashboard/business/apply');
  const at = main(page);
  await expect(
    at.getByRole('heading', { level: 1, name: 'Create your business' }),
  ).toBeVisible();
  await expect(at.getByLabel('Email')).toHaveValue(new RegExp(email, 'i'));
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  const send = at.getByRole('button', { name: 'Send to TipMe' });
  await send.click();
  await expect(at.getByText('A few things are missing')).toBeVisible();
  const name = at.getByLabel('Business name');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(page);

  const tail = userId.replaceAll('-', '').slice(-8);
  await name.fill(`Mama Put ${tail}`);
  await expect(at.getByLabel('Address on TipMe', { exact: true })).toHaveValue(
    `mama-put-${tail}`,
  );
  await at.getByLabel('Name of the place').fill('Yaba');
  await expect(at.getByLabel('Its address on TipMe')).toHaveValue('yaba');
  await at.getByLabel('Street address').fill('22 Herbert Macaulay Way');
  await at.getByLabel('Name', { exact: true }).fill('Adaeze Okon');

  // It can't be sent: nothing typed is lost.
  const post = '**/v1/me/businesses';
  await page.route(post, (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback(),
  );
  await send.click();
  await expect(at.getByText('We couldn’t send it')).toBeVisible();
  await expect(name).toHaveValue(`Mama Put ${tail}`);
  await page.unroute(post);
  await send.click();
  await expect(
    at.getByRole('heading', {
      name: `Thanks. We’re checking Mama Put ${tail}.`,
    }),
  ).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await at.getByRole('link', { name: 'Go to your business' }).click();
  await expect(
    at.getByText('Waiting for TipMe', { exact: true }),
  ).toBeVisible();
});

/** Everything the form needs, and a logo from the computer. */
async function filled(page: Page, name: string) {
  const at = main(page);
  await page.goto('/dashboard/business/apply');
  await at.getByLabel('Business name').fill(name);
  await at.getByLabel('Name of the place').fill('Yaba');
  await at.getByLabel('Street address').fill('22 Herbert Macaulay Way');
  await at.getByLabel('Name', { exact: true }).fill('Kemi Balogun');
  const own = at.getByRole('group', { name: 'Your business' });
  await expect(
    own.getByText('If you like. JPEG, PNG or WebP, up to 5 MB'),
  ).toBeVisible();
  await expectAccessible(page);
  await chooseAndSave(page, own, 'Add a logo', 'logo', {
    name: 'logo.jpg',
    mimeType: 'image/jpeg',
    buffer: await jpegOf(600, 400),
  });
  await expect(own.getByRole('button', { name: 'Change logo' })).toBeFocused();
  await expect(
    own.getByTestId('business-logo-tile').locator('img'),
  ).toHaveCount(1);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
}

test('a logo chosen with it is there once the business is made @mobile', async ({
  page,
}, testInfo) => {
  const { userId } = await businessOnlyOwner(page, testInfo);
  await redesignOn(page);
  const name = `Bukka ${userId.replaceAll('-', '').slice(-8)}`;
  await filled(page, name);
  await main(page).getByRole('button', { name: 'Send to TipMe' }).click();
  await expect(
    main(page).getByRole('heading', {
      name: `Thanks. We’re checking ${name}.`,
    }),
  ).toBeVisible();
  await expect(main(page).getByText('Its logo didn’t save')).toHaveCount(0);
  await main(page).getByRole('link', { name: 'Go to your business' }).click();
  await page.waitForURL(/\/dashboard\/business\?business=/);
  await page.goto(`${page.url()}&part=details`);
  await expect(
    main(page).getByRole('button', { name: 'Change logo' }),
  ).toBeVisible();
});

test('the logo doesn’t save: the business is made, and says where to add it', async ({
  page,
}, testInfo) => {
  const { userId } = await businessOnlyOwner(page, testInfo);
  await redesignOn(page);
  const name = `Bukka ${userId.replaceAll('-', '').slice(-8)}`;
  await filled(page, name);
  await page.route('**/v1/me/businesses/*/logo', (route) => route.abort());
  await main(page).getByRole('button', { name: 'Send to TipMe' }).click();
  await expect(
    main(page).getByRole('heading', {
      name: `Thanks. We’re checking ${name}.`,
    }),
  ).toBeVisible();
  await expect(
    main(page).getByText('Its logo didn’t save. You can add it in Details.'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('an address someone has is said beside it, and offline the button waits', async ({
  page,
  context,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const { slug } = await seedBusiness({ owner: userId, name: 'Mama Put' });
  await redesignOn(page);
  await page.goto('/dashboard/business/apply');
  const at = main(page);
  await at.getByLabel('Business name').fill('Mama Put');
  const address = at.getByLabel('Address on TipMe', { exact: true });
  await address.fill(slug);
  await at.getByLabel('Name of the place').fill('Yaba');
  await at.getByLabel('Street address').fill('22 Herbert Macaulay Way');
  await at.getByRole('button', { name: 'Send to TipMe' }).click();
  await expect(
    at.getByText('That address is taken. Try another.'),
  ).toBeVisible();
  await expect(address).toBeFocused();
  await expect(at.getByText('A few things are missing')).toHaveCount(0);
  await context.setOffline(true);
  await expect(
    at.getByRole('button', { name: 'Send when you’re back online' }),
  ).toBeDisabled();
  await context.setOffline(false);
  await expect(at.getByRole('button', { name: 'Send to TipMe' })).toBeEnabled();
});

test('an email not confirmed yet is asked for first', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await sql('UPDATE users SET email_verified_at = NULL WHERE id = $1', [
    userId,
  ]);
  await redesignOn(page);
  await page.goto('/dashboard/business/apply');
  const at = main(page);
  await expect(at.getByText('Confirm your email first')).toBeVisible();
  await expect(at.getByRole('link', { name: 'Go to Settings' })).toBeVisible();
  await expect(at.getByLabel('Business name')).toHaveCount(0);
});

type Decode = (
  data: Uint8ClampedArray,
  w: number,
  h: number,
) => { data: string } | null;
const jsQR = createRequire(resolve('apps/web/package.json'))('jsqr') as Decode;

// sharp is the API's dependency (resolved from there), as in qr.spec.ts.
const sharp = createRequire(resolve('apps/api/package.json'))('sharp') as (
  input: Buffer,
) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(o: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number };
      }>;
    };
  };
};

/** What a phone's camera reads from the drawn sheet (sent as a PNG, at the size it prints). */
async function scan(canvas: Locator): Promise<string | undefined> {
  const png = await canvas.evaluate((element) =>
    (element as HTMLCanvasElement).toDataURL('image/png'),
  );
  const { data, info } = await sharp(
    Buffer.from(png.replace(/^data:image\/png;base64,/, ''), 'base64'),
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

test('each sign, table card and badge opens its own page, one on each sheet of paper', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId, profileId } = await accountOf(who.email);
  const { businessId, slug, locations } = await seedBusiness({
    owner: userId,
    name: 'Iya Basira and Daughters Amala, Ewedu and Catering Services',
    locations: [
      { slug: 'vi', name: 'Victoria Island' },
      { slug: 'ikeja', name: 'Ikeja' },
      { slug: 'old', name: 'Old Yaba', closed: true },
    ],
  });
  await seedMember({
    locationId: locations[0]!.id,
    profileId,
    shownName: 'Kemi',
  });
  await redesignOn(page);
  await page.goto(`/dashboard/business/codes/print?business=${businessId}`);
  const at = main(page);
  const signs = at.getByRole('img', { name: /^Sign for / });
  await expect(signs).toHaveCount(2);
  await expectAccessible(page);
  const opens = (path: string) => `${WEB_ORIGIN}/b/${slug}/${path}?src=qr`;
  await expect.poll(() => scan(signs.first())).toBe(opens('ikeja'));
  await expect.poll(() => scan(signs.last())).toBe(opens('vi'));
  await expect(at.getByRole('button', { name: 'Print 2 pages' })).toBeEnabled();
  await expectPrinted(page, [PAPER.A5, PAPER.A5]);

  await at.getByRole('button', { name: 'Purple' }).click();
  await at.getByRole('radio', { name: /^Table card/ }).check();
  await expect.poll(() => scan(signs.first())).toBe(opens('ikeja'));
  await expectPrinted(page, [PAPER.A6, PAPER.A6]);
  expect(await sideGaps(signs)).toEqual([
    [0, 0],
    [0, 0],
  ]);

  await at.getByRole('radio', { name: /^Staff badge/ }).check();
  const badge = at.getByRole('img', { name: /^Badge for Kemi/ });
  await expect.poll(() => scan(badge)).toBe(opens(`vi/${who.handle}`));
  await expect(at.getByRole('button', { name: 'Print 1 page' })).toBeEnabled();
  await expectPrinted(page, [PAPER.badge]);
  await expectAccessible(page);
});

test('nothing to print yet: waiting for TipMe, nobody joined, and codes that didn’t load @mobile', async ({
  page,
}, testInfo) => {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  const { businessId } = await seedBusiness({
    owner: userId,
    name: 'Mama Put',
    status: 'pending',
  });
  await redesignOn(page);
  const at = main(page);
  const print = `/dashboard/business/codes/print?business=${businessId}`;
  await page.goto(print);
  await expect(at.getByText('Not ready to print yet')).toBeVisible();
  await expect(at.locator('canvas')).toHaveCount(0);
  await sql(
    "UPDATE businesses SET status = 'verified', verified_at = now(), verified_by = $2 WHERE id = $1",
    [businessId, userId],
  );
  await page.goto(`${print}&format=badge`);
  await expect(at.getByText('Nobody has joined yet')).toBeVisible();
  await expect(at.getByRole('button', { name: /^Print \d/ })).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);

  await page.route('**/codes', (route) => route.abort());
  await page.goto(print);
  await expect(at.getByText('That didn’t load.')).toBeVisible();
  await page.unroute('**/codes');
  await at.getByRole('button', { name: 'Try again' }).click();
  await expect(at.getByRole('img', { name: /^Sign for / })).toHaveCount(1);
  await at.getByRole('link', { name: 'Places and codes' }).click();
  await expect(
    at.getByRole('region', { name: 'Places and codes' }),
  ).toBeVisible();
});
