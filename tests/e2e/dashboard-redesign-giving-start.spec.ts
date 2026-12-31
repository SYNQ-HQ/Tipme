import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { accountOf } from './business-fixtures';
import { seedOrganisation } from './giving-fixtures';
import {
  contrast,
  expectAccessible,
  fitsViewport,
  signUpRecipient,
} from './helpers';
import { chooseAndSave, jpegOf } from './image-picker-helpers';
import { sql } from './ops-helpers';
import { redesignOn } from './redesign-preview';

// Adding an organisation, and sending its details to TipMe, in the redesigned Giving (batch 10,
// approved 27 Dec 2026). On our own API and real organisations: nothing here moves money. Names,
// numbers and papers are made up.

test.slow();

const main = (page: Page) => page.locator('main.dr');
const reads = async (page: Page) => {
  await expect(main(page).locator('.dr-bone')).toHaveCount(0);
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
};
const REGISTER = '/dashboard/giving/register';
const CERTIFICATE = 'Registration certificate (CAC)';
const PROOF = 'Proof you may receive money for it';
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
/** A 1x1 PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

async function owner(page: Page, testInfo: TestInfo) {
  const who = await signUpRecipient(page, testInfo);
  const { userId } = await accountOf(who.email);
  await redesignOn(page);
  return { ...who, userId };
}

async function pending(
  page: Page,
  testInfo: TestInfo,
  extra: Partial<NonNullable<Parameters<typeof seedOrganisation>[0]>> = {},
) {
  const who = await owner(page, testInfo);
  const seeded = await seedOrganisation({
    owner: who.userId,
    name: 'Bright Steps',
    status: 'pending',
    ...extra,
  });
  return { ...who, ...seeded };
}

/** A submission already saved for this organisation, with both papers. */
async function sentBefore(
  organisationId: string,
  userId: string,
  state: 'draft' | 'submitted' | 'more_needed',
  note: string | null = null,
) {
  const id = randomUUID();
  await sql(
    `INSERT INTO giving_verifications (id, organisation_id, state, registered_name,
       registration_number, contact_person, submitted_by, submitted_at, decided_by, decided_at, staff_note)
     VALUES ($1, $2, $3, 'Bright Steps Foundation', 'IT 0000000', 'Adaeze Okon',
       CASE WHEN $3 <> 'draft' THEN $4::uuid END, CASE WHEN $3 <> 'draft' THEN '2026-12-24T09:00:00Z'::timestamptz END,
       CASE WHEN $3 = 'more_needed' THEN $4::uuid END, CASE WHEN $3 = 'more_needed' THEN now() END, $5)`,
    [id, organisationId, state, userId, note],
  );
  for (const kind of ['registration_certificate', 'proof_of_authority'])
    await sql(
      `INSERT INTO giving_documents (id, verification_id, kind, content_type, size_bytes, bytes, uploaded_by)
       VALUES (gen_random_uuid(), $1, $2, 'application/pdf', 9, decode('255044462d312e340a', 'hex'), $3)`,
      [id, kind, userId],
    );
}

/** The page inside Details where the details are sent. */
const check = (page: Page) =>
  main(page).getByRole('region', { name: 'Details', exact: true });

async function pick(
  page: Page,
  scope: Locator,
  kind: string,
  file: { name: string; mimeType: string; buffer: Buffer },
  press = 'Add',
) {
  const chooser = page.waitForEvent('filechooser');
  await scope
    .getByRole('button', { name: `${press} ${kind}`, exact: true })
    .click();
  await (await chooser).setFiles(file);
}

// ---------- adding an organisation ----------

test('adding an organisation: what is missing is marked, a taken address says so, then it opens @mobile', async ({
  page,
}, testInfo) => {
  await owner(page, testInfo);
  const taken = await seedOrganisation({ name: 'Hope House' });
  await page.goto('/dashboard/giving');
  await main(page).getByRole('link', { name: 'Add your organisation' }).click();
  const at = main(page);
  await expect(
    at.getByRole('heading', { level: 1, name: 'Add your organisation' }),
  ).toBeVisible();
  const mine = at.getByRole('group', { name: 'Your organisation' });
  const contact = at.getByRole('group', { name: 'Who should TipMe contact?' });
  await expect(
    contact.getByText('People who give don’t see this.'),
  ).toBeVisible();
  // TipMe writes to the account's own confirmed email unless they say otherwise.
  await expect(contact.getByLabel('Email')).not.toHaveValue('');
  await reads(page);

  await contact.getByLabel('Name').fill('');
  await contact.getByLabel('Phone, if you like').fill('12');
  await at.getByRole('button', { name: 'Add it' }).click();
  const name = mine.getByLabel('Name', { exact: true });
  await expect(name).toBeFocused();
  await expect(
    mine.getByText('Enter its name, up to 80 characters.'),
  ).toBeVisible();
  await expect(
    mine.getByText('Use 3 to 40 small letters, numbers and hyphens.'),
  ).toBeVisible();
  await expect(contact.getByText('Enter a name.')).toBeVisible();
  await expect(
    contact.getByText('Enter at least 7 digits, or leave it empty.'),
  ).toBeVisible();
  // Each is marked: nothing says it couldn't be sent.
  await expect(at.getByText('We couldn’t send it')).toHaveCount(0);
  await reads(page);

  // The address follows the name until it is typed.
  await name.fill('Bright Steps');
  const address = mine.getByLabel('Address on TipMe');
  await expect(address).toHaveValue('bright-steps');
  await mine.getByLabel('Kind of organisation').selectOption('NGO or charity');
  await mine
    .getByLabel('About, if you like')
    .fill('We keep children in school.');
  await address.fill(taken.slug);
  await contact.getByLabel('Name').fill('Adaeze Okon');
  await contact.getByLabel('Phone, if you like').fill('');
  await at.getByRole('button', { name: 'Add it' }).click();
  await expect(
    mine.getByText('Another organisation uses that. Try another.'),
  ).toBeVisible();
  await expect(address).toBeFocused();

  const slug = `bright-${randomUUID().slice(0, 8)}`;
  await address.fill(slug);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let asked = 0;
  await page.route(
    (url) => url.pathname === '/v1/me/giving/organisations',
    async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      asked += 1;
      await held;
      return route.continue();
    },
  );
  await at.getByRole('button', { name: 'Add it' }).click();
  const busy = at.getByRole('button', { name: 'Adding…' });
  await expect(busy).toBeDisabled();
  release();
  await expect(page).toHaveURL(/\/dashboard\/giving\?org=[0-9a-f-]{36}$/);
  await expect(
    main(page).getByRole('heading', { level: 1, name: 'Bright Steps' }),
  ).toBeVisible();
  await expect(
    main(page).getByRole('heading', { name: 'Before you can take gifts' }),
  ).toBeVisible();
  expect(asked).toBe(1);
  expect(
    await sql<{ type: string; description: string }>(
      `SELECT type, description FROM giving_organisations WHERE slug = $1`,
      [slug],
    ),
  ).toEqual([
    { type: 'ngo_charity', description: 'We keep children in school.' },
  ]);
});

test('a logo chosen with it goes too; one that doesn’t save is said before it opens @mobile', async ({
  page,
}, testInfo) => {
  const { userId } = await owner(page, testInfo);
  const at = main(page);
  const own = at.getByRole('group', { name: 'Your organisation' });
  const add = async (name: string) => {
    await page.goto(REGISTER);
    await own.getByLabel('Name', { exact: true }).fill(name);
    await chooseAndSave(page, own, 'Add a logo', 'logo', {
      name: 'logo.jpg',
      mimeType: 'image/jpeg',
      buffer: await jpegOf(600, 400),
    });
    await expect(
      own.getByRole('button', { name: 'Change logo' }),
    ).toBeVisible();
    await reads(page);
    await at.getByRole('button', { name: 'Add it' }).click();
  };
  const tail = userId.replaceAll('-', '').slice(-8);
  await add(`Bright ${tail}`);
  await expect(
    at.getByRole('heading', { level: 1, name: `Bright ${tail}` }),
  ).toBeVisible();
  const kept = await sql<{ made: boolean }>(
    `SELECT logo_path IS NOT NULL AS made FROM giving_organisations WHERE name = $1`,
    [`Bright ${tail}`],
  );
  expect(kept).toEqual([{ made: true }]);

  await page.route('**/v1/me/giving/organisations/*/logo', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await add(`Hope ${tail}`);
  await expect(
    at.getByText('Its logo didn’t save. You can add it in Details.'),
  ).toBeVisible();
  await reads(page);
  await at.getByRole('link', { name: 'Go to your organisation' }).click();
  await expect(
    at.getByRole('heading', { level: 1, name: `Hope ${tail}` }),
  ).toBeVisible();
});

test('it couldn’t be sent: everything typed is still there, and offline says when @mobile', async ({
  page,
  context,
}, testInfo) => {
  await owner(page, testInfo);
  await page.goto(REGISTER);
  const at = main(page);
  const name = at
    .getByRole('group', { name: 'Your organisation' })
    .getByLabel('Name', { exact: true });
  await name.fill('Bright Steps');
  const post = (url: URL) => url.pathname === '/v1/me/giving/organisations';
  await page.route(post, (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback(),
  );
  await at.getByRole('button', { name: 'Add it' }).click();
  const said = at.getByRole('alert').filter({ hasText: 'We couldn’t send it' });
  await expect(said).toContainText('Everything you typed is still here.');
  await expect(name).toHaveValue('Bright Steps');
  await reads(page);

  await context.setOffline(true);
  await expect(
    at.getByRole('button', { name: 'Add it when you’re back online' }),
  ).toBeDisabled();
  await context.setOffline(false);
  await expect(at.getByRole('button', { name: 'Add it' })).toBeEnabled();
  await at.getByRole('link', { name: 'Giving', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/giving$/);
});

test('with no confirmed email there is no form, only the way to Settings', async ({
  page,
}, testInfo) => {
  const { userId } = await owner(page, testInfo);
  await sql(`UPDATE users SET email_verified_at = NULL WHERE id = $1`, [
    userId,
  ]);
  await page.goto(REGISTER);
  const at = main(page);
  await expect(at.getByText('Confirm your email first')).toBeVisible();
  await expect(at.locator('form')).toHaveCount(0);
  await expect(
    at.getByRole('link', { name: 'Go to Settings' }),
  ).toHaveAttribute('href', '/dashboard/settings');
  await reads(page);
});

// ---------- sending its details ----------

test('the owner sends the details: what is missing, a wrong file, then “We’re checking” @mobile', async ({
  page,
}, testInfo) => {
  const { organisationId } = await pending(page, testInfo);
  await page.goto('/dashboard/giving');
  const at = main(page);
  await at.getByRole('link', { name: 'Send them' }).click();
  const heading = at.getByRole('heading', { name: 'Send your details' });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  // The steps that led here aren't said again over the form.
  await expect(at.getByText('Before you can take gifts')).toBeHidden();
  const form = check(page);
  await reads(page);

  await form.getByRole('button', { name: 'Send to TipMe' }).click();
  const registered = form.getByLabel('Registered name', { exact: true });
  await expect(registered).toBeFocused();
  await expect(form.getByText('Enter the registered name.')).toBeVisible();
  await expect(form.getByText('Enter a name.', { exact: true })).toBeVisible();
  await expect(form.getByText('Add this one.')).toHaveCount(2);
  await reads(page);

  // Each mark goes as its own thing is put right.
  await registered.fill('Bright Steps Foundation');
  await expect(form.getByText('Enter the registered name.')).toHaveCount(0);
  await form
    .getByLabel('Registration number (CAC), if you have one')
    .fill('IT 0000000');
  await form.getByLabel('Who should we contact?').fill('Adaeze Okon');
  await form
    .getByLabel('Not named on the certificate? Say how they act for you')
    .fill('Adaeze is the secretary to the board.');

  let uploads = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/verification/documents?kind=*', async (route) => {
    uploads += 1;
    await held;
    await route.continue();
  });
  await pick(page, form, CERTIFICATE, {
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a certificate'),
  });
  await expect(form.getByText('Choose a PDF, PNG or JPEG file.')).toBeVisible();
  await pick(page, form, CERTIFICATE, {
    name: 'big.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([PDF, Buffer.alloc(5 * 1024 * 1024 + 1, 32)]),
  });
  await expect(
    form.getByText('That file is over 5 MB. Choose a smaller one.'),
  ).toBeVisible();
  expect(uploads).toBe(0);

  await pick(page, form, CERTIFICATE, {
    name: 'certificate.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(form.getByText('Adding…')).toBeVisible();
  const heard = form.getByRole('status').filter({ hasText: CERTIFICATE });
  await expect(heard).toHaveText(`Adding ${CERTIFICATE}`);
  release();
  await expect(form.getByText('certificate.pdf, 1 KB')).toBeVisible();
  await expect(heard).toHaveText(`${CERTIFICATE} added`);
  await pick(page, form, PROOF, {
    name: 'letter.png',
    mimeType: 'image/png',
    buffer: PIXEL,
  });
  await expect(form.getByText('letter.png, 1 KB')).toBeVisible();
  await expect(form.getByText('Add this one.')).toHaveCount(0);
  await expect(
    form.getByRole('button', { name: `Replace ${PROOF}` }),
  ).toBeVisible();
  // Each can be looked at before it is sent.
  await expect(
    form.getByRole('link', { name: new RegExp('^Registration certificate') }),
  ).toHaveAttribute('target', '_blank');
  await reads(page);

  await form.getByRole('button', { name: 'Save for later' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(registered).toHaveValue('Bright Steps Foundation');
  // Its file name was only ever on this device.
  await expect(form.getByText(/^1 KB, added \d+ [A-Z]/)).toHaveCount(2);

  await form.getByRole('button', { name: 'Send to TipMe' }).click();
  const checking = form.getByRole('heading', {
    name: 'We’re checking your details',
  });
  await expect(checking).toBeFocused();
  await expect(form.getByRole('textbox')).toHaveCount(0);
  await expect(
    at.getByRole('heading', { name: 'What you sent to TipMe' }),
  ).toBeVisible();
  for (const words of [
    'Bright Steps Foundation',
    'IT 0000000',
    'Adaeze Okon',
    'Adaeze is the secretary to the board.',
  ])
    await expect(form.getByText(words, { exact: true })).toBeVisible();
  await expect(form.getByRole('link', { name: /added/ })).toHaveCount(2);
  await reads(page);
  expect(
    await sql(
      `SELECT state FROM giving_verifications WHERE organisation_id = $1`,
      [organisationId],
    ),
  ).toEqual([{ state: 'submitted' }]);

  // Details says so too, and every other step of the page has moved with it.
  await at.getByRole('link', { name: 'Details', exact: true }).first().click();
  await expect(
    form.getByRole('link', { name: /^What you sent to TipMe/ }),
  ).toContainText('We’re checking');
});

test('TipMe needs one more thing: its note is over the form, and it is sent again', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await pending(page, testInfo);
  const note =
    'The certificate you sent is hard to read. Please send a clearer photo.';
  await sentBefore(organisationId, userId, 'more_needed', note);
  await page.goto('/dashboard/giving#details');
  const at = main(page);
  const form = check(page);
  const row = form.getByRole('link', { name: /^Send your details to TipMe/ });
  await expect(row).toContainText('TipMe needs one more thing');
  await row.click();
  await expect(at.getByText(note)).toHaveCount(1);
  const field = form.getByLabel('Registered name', { exact: true });
  await expect(field).toHaveValue('Bright Steps Foundation');
  expect((await form.getByText(note).boundingBox())!.y).toBeLessThan(
    (await field.boundingBox())!.y,
  );
  await reads(page);
  await form.getByRole('button', { name: 'Send it again' }).click();
  await expect(
    form.getByRole('heading', { name: 'We’re checking your details' }),
  ).toBeFocused();
  // Each paper is a short row, and its name reads in every look.
  const paper = form.getByRole('link', { name: new RegExp(`^${PROOF}`) });
  await expect(paper).toBeVisible();
  const [mine, next] = [
    await form.getByRole('link', { name: /^Registration/ }).boundingBox(),
    await paper.boundingBox(),
  ];
  expect(next!.y - mine!.y).toBeLessThan(120);
  for (const look of ['purple', 'light', 'dark']) {
    await main(page).evaluate(
      (node, value) => node.setAttribute('data-look', value),
      look,
    );
    expect(await contrast(paper.locator('b')), look).toBeGreaterThan(4.5);
  }
});

test('what was typed is still there after looking at Details or another part @mobile', async ({
  page,
}, testInfo) => {
  await pending(page, testInfo);
  await page.goto('/dashboard/giving#verification');
  const at = main(page);
  const field = check(page).getByLabel('Registered name', { exact: true });
  await field.fill('Bright Steps Foundation');
  await at.getByRole('link', { name: 'Details', exact: true }).first().click();
  await expect(field).toBeHidden();
  await expect(at.getByLabel('About, if you like')).toBeVisible();
  await page.evaluate(() => (location.hash = '#gifts'));
  await expect(at.getByRole('region', { name: 'Gifts' })).toBeVisible();
  await page.goBack();
  await page.goBack();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('Bright Steps Foundation');
  // "Skip to content" never closes the page inside Details.
  await page.evaluate(() => (location.hash = '#main'));
  await expect(field).toBeVisible();
});

test('what didn’t go through says which, and loses nothing', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await pending(page, testInfo);
  await sentBefore(organisationId, userId, 'draft');
  let broken = true;
  await page.route('**/verification', (route) =>
    broken && route.request().method() === 'GET'
      ? route.abort()
      : route.fallback(),
  );
  await page.goto('/dashboard/giving#verification');
  const form = check(page);
  await expect(form.getByText('That didn’t load.')).toBeVisible();
  broken = false;
  await form.getByRole('button', { name: 'Try again' }).click();
  const field = form.getByLabel('Registered name', { exact: true });
  await expect(field).toHaveValue('Bright Steps Foundation');

  await page.route('**/verification/documents?kind=*', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: '{"error":{"code":"GIVING_DOCUMENT_LIMIT"}}',
    }),
  );
  await pick(
    page,
    form,
    CERTIFICATE,
    { name: 'second.pdf', mimeType: 'application/pdf', buffer: PDF },
    'Replace',
  );
  const said = form.getByRole('alert').filter({ hasText: 'We couldn’t' });
  await expect(said).toContainText('We couldn’t add that file.');
  await expect(form.getByText('second.pdf, 1 KB')).toHaveCount(0);
  // The one from before is still there.
  await expect(
    form.getByRole('button', { name: `Replace ${CERTIFICATE}` }),
  ).toBeEnabled();

  await field.fill('Bright Steps Trustees');
  await page.route('**/verification/submit', (route) => route.abort());
  await form.getByRole('button', { name: 'Send to TipMe' }).click();
  await expect(said).toContainText('We couldn’t send it.');
  await expect(said).toContainText('Everything you typed is still here.');
  await expect(field).toHaveValue('Bright Steps Trustees');
  await reads(page);
});

test('Send names what is missing, never the last failure; one that did arrive says so', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await pending(page, testInfo);
  await sentBefore(organisationId, userId, 'draft');
  await page.goto('/dashboard/giving#verification');
  const form = check(page);
  const field = form.getByLabel('Registered name', { exact: true });
  const send = form.getByRole('button', { name: 'Send to TipMe' });
  const failed = form.getByText('We couldn’t send it.');
  await page.route('**/verification/submit', (route) => route.abort());
  await send.click();
  await expect(failed).toBeVisible();
  await field.fill('');
  await send.click();
  await expect(form.getByText('Enter the registered name.')).toBeVisible();
  await expect(failed).toHaveCount(0);
  await expect(field).toBeFocused();

  // TipMe got it, but its answer was lost on the way back.
  await page.unroute('**/verification/submit');
  await page.route('**/verification/submit', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await field.fill('Bright Steps Foundation');
  await send.click();
  await expect(
    form.getByRole('heading', { name: 'We’re checking your details' }),
  ).toBeFocused();
  await expect(failed).toHaveCount(0);
});

test('sent, then another organisation chosen before the answer: that one stays open', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await pending(page, testInfo);
  await sentBefore(organisationId, userId, 'draft');
  await seedOrganisation({ owner: userId, name: 'Hope House' });
  await page.goto(`/dashboard/giving?org=${organisationId}#verification`);
  const at = main(page);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let answered = false;
  await page.route('**/verification/submit', async (route) => {
    await held;
    await route.continue();
    answered = true;
  });
  await check(page).getByRole('button', { name: 'Send to TipMe' }).click();
  await expect(
    check(page).getByRole('button', { name: 'Sending…' }),
  ).toBeVisible();
  await at.getByRole('button', { name: 'Switch organisation' }).click();
  await page.getByRole('button', { name: /^Hope House/ }).click();
  const name = at.getByRole('heading', { level: 1, name: 'Hope House' });
  await expect(name).toBeVisible();
  const done = page.waitForResponse('**/verification/submit');
  release();
  await done;
  await expect.poll(() => answered).toBe(true);
  await page.waitForTimeout(500);
  await expect(name).toBeVisible();
  await expect(at.locator('.dr-bones')).toHaveCount(0);
});

test('TipMe answers while it is open: every part of the page says so', async ({
  page,
}, testInfo) => {
  const { organisationId, userId } = await pending(page, testInfo);
  await sentBefore(organisationId, userId, 'submitted');
  await page.goto('/dashboard/giving#verification');
  const at = main(page);
  const checking = check(page).getByRole('heading', {
    name: 'We’re checking your details',
  });
  await expect(checking).toBeVisible();
  const away = async () => {
    await at
      .getByRole('link', { name: 'Details', exact: true })
      .first()
      .click();
    await expect(checking).toBeHidden();
  };
  const back = () =>
    check(page)
      .getByRole('link', { name: /^What you sent to TipMe/ })
      .click();

  // Read again on the way back; when that fails, what was known stays.
  await away();
  await page.route('**/verification', (route) => route.abort());
  const asked = page.waitForRequest('**/verification');
  await back();
  await asked;
  await page.waitForTimeout(300);
  await expect(checking).toBeVisible();
  await page.unroute('**/verification');

  await sql(
    `UPDATE giving_verifications SET state = 'approved', decided_by = $2, decided_at = now()
      WHERE organisation_id = $1`,
    [organisationId, userId],
  );
  await sql(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now(), verified_by = $2
      WHERE id = $1`,
    [organisationId, userId],
  );
  // Coming back to the tab is enough.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    check(page).getByText('TipMe has verified Bright Steps'),
  ).toBeVisible();
  await expect(at.getByText('Not verified yet')).toHaveCount(0);
  await expect(
    at.getByRole('heading', { name: 'TipMe’s check' }),
  ).toBeVisible();
});

test('an HQ admin is told the owner sends them; verified and paused say so', async ({
  page,
}, testInfo) => {
  const { userId } = await owner(page, testInfo);
  const { organisationId } = await seedOrganisation({
    name: 'Bright Steps',
    status: 'pending',
  });
  await sql(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role)
     VALUES (gen_random_uuid(), $1, $2, 'hq_admin')`,
    [organisationId, userId],
  );
  // Only the owner may read the details: an HQ admin's page never asks.
  let asked = 0;
  await page.route('**/verification', (route) => {
    asked += 1;
    return route.fallback();
  });
  await page.goto('/dashboard/giving#verification');
  const part = check(page);
  await expect(part.getByText('The owner sends this')).toBeVisible();
  // By role, so today's forms, hidden behind it, don't count.
  await expect(part.getByRole('textbox')).toHaveCount(0);
  await reads(page);

  await sql(
    `UPDATE giving_organisations SET status = 'verified', verified_at = now(), verified_by = created_by
      WHERE id = $1`,
    [organisationId],
  );
  await page.reload();
  await expect(part.getByText('TipMe has verified Bright Steps')).toBeVisible();
  await reads(page);

  await sql(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test'
      WHERE id = $1`,
    [organisationId],
  );
  await page.reload();
  await expect(
    part.getByRole('paragraph').filter({ hasText: 'Paused by TipMe' }),
  ).toBeVisible();
  await expect(
    part.getByRole('link', { name: 'Contact TipMe' }),
  ).toHaveAttribute('href', '/dashboard/help');
  await reads(page);
  expect(asked).toBe(0);
});

test('long names and a long note fit the narrowest phone', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const { organisationId, userId } = await pending(page, testInfo, {
    name: 'The Incorporated Trustees of Grace Community Outreach Foundation International',
  });
  await sentBefore(
    organisationId,
    userId,
    'more_needed',
    `See https://example.com/${'a'.repeat(90)} for what we need.`,
  );
  await sql(
    `UPDATE giving_verifications SET registered_name = $2, contact_person = $3 WHERE organisation_id = $1`,
    [organisationId, 'W'.repeat(120), 'M'.repeat(80)],
  );
  await page.goto('/dashboard/giving#verification');
  const form = check(page);
  await expect(
    form.getByRole('button', { name: 'Send it again' }),
  ).toBeVisible();
  await reads(page);
  await form.getByRole('button', { name: 'Send it again' }).click();
  await expect(
    form.getByRole('heading', { name: 'We’re checking your details' }),
  ).toBeVisible();
  await reads(page);
  await page.goto(REGISTER);
  await expect(main(page).getByLabel('Address on TipMe')).toBeVisible();
  await reads(page);
});
