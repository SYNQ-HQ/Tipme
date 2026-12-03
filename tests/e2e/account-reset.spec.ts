import {
  expect,
  test,
  type Browser,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { expectAccessible, signInWithEmail, signUpRecipient } from './helpers';
import {
  codeFor,
  codeWentStale,
  enrolOwner,
  grantOwner,
  openOpsLink,
  sql,
  withDatabase,
} from './ops-helpers';
import { E2E_MAIL_SEAL_KEY } from './stack';

// Staff-started account reset (spec 2026-11-27, plan Task 17), through the real screens: staff send
// the link from the Pages screen; the person opens it from their email, signed in or not, and
// confirms, declines or is refused. Every test runs at desktop width and at 360px (@mobile). Nothing
// here reaches a payment partner: the e2e stack runs the pretend provider, and the partner account
// below is only a database row.

// Two accounts (the person and an enrolled owner) and their sign-ins: past one sign-up's budget.
test.setTimeout(240_000);

const REASON = 'They asked support to start their page again';

type Person = { email: string; handle: string; profileId: string };
type Owner = { email: string; secret: string };

/** A browser of its own at this project's width, with motion reduced. */
async function newPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    viewport: testInfo.project.use.viewport ?? null,
    reducedMotion: 'reduce',
  });
  return context.newPage();
}

/** A live recipient, signed in on `page`. */
async function person(page: Page, testInfo: TestInfo): Promise<Person> {
  const { email, handle } = await signUpRecipient(page, testInfo);
  const [row] = await sql<{ id: string }>(
    'SELECT id FROM profiles WHERE handle = $1',
    [handle],
  );
  return { email, handle, profileId: row!.id };
}

/** Plan R3: a partner account the person started and never used, so a reset clears and archives it. */
async function neverUsedPartnerAccount(who: Person): Promise<string> {
  const reference = `acct_e2e_${who.handle}`;
  await sql(
    `INSERT INTO payment_accounts (id, profile_id, provider, environment, provider_account_reference, status)
     VALUES (gen_random_uuid(), $1, 'bachs', 'sandbox', $2, 'ONBOARDING')`,
    [who.profileId, reference],
  );
  return reference;
}

/** The link's token, read from the confirm email as the person would from their inbox. */
async function emailedResetToken(email: string): Promise<string> {
  const { mailSealing, openSecret } =
    await import('../../packages/database/dist/index.js');
  const sealing = mailSealing(Buffer.from(E2E_MAIL_SEAL_KEY, 'base64'));
  const [row] = await sql<{ data_sealed: string }>(
    `SELECT m.data_sealed FROM mail_messages m JOIN users u ON u.id = m.user_id
      WHERE lower(u.email) = lower($1) AND m.type = 'account_reset_confirm'
      ORDER BY m.created_at DESC, m.id DESC LIMIT 1`,
    [email],
  );
  if (!row) throw new Error('no reset email yet');
  return (
    JSON.parse(openSecret(sealing.key, row.data_sealed)) as { token: string }
  ).token;
}

const linkOf = (token: string) => `/account/reset#r=${token}`;

/** The owner's Pages screen, open on this person's page, with its Reset page card loaded. */
async function resetCardOf(staff: Page, handle: string) {
  await openOpsLink(staff, 'Pages');
  await staff.getByLabel('Username').fill(handle);
  await staff.getByRole('button', { name: 'Find page' }).click();
  const card = staff.getByTestId('account-reset-card');
  await expect(card.getByRole('heading', { name: 'Reset page' })).toBeVisible();
  return card;
}

/**
 * Presses an action that costs a fresh code. The code is made stale first, so the prompt always
 * shows: the test never depends on how long ago the last code was entered.
 */
async function withFreshCode(
  staff: Page,
  owner: Owner,
  press: () => Promise<void>,
) {
  await codeWentStale(owner);
  await press();
  const prompt = staff.getByRole('dialog', { name: 'Enter a fresh code' });
  await expect(prompt).toBeVisible();
  await prompt.getByLabel('Authenticator code').fill(await codeFor(owner));
  await prompt.getByRole('button', { name: 'Continue' }).click();
  await expect(prompt).toHaveCount(0);
}

/** Staff send the link from the card, with a reason and a fresh code. */
async function sendResetLink(
  staff: Page,
  owner: Owner,
  card: ReturnType<Page['getByTestId']>,
) {
  await card.getByRole('button', { name: 'Send reset link…' }).click();
  await card.getByLabel('Why is this page being reset?').fill(REASON);
  await withFreshCode(staff, owner, () =>
    card.getByRole('button', { name: 'Send reset link', exact: true }).click(),
  );
  await expect(
    card.getByText('Reset link sent', { exact: true }),
  ).toBeVisible();
}

/** An enrolled owner in their own browser, who sends this person the link from the Pages screen. */
async function staffSendsLink(
  browser: Browser,
  testInfo: TestInfo,
  who: Person,
) {
  const staff = await newPage(browser, testInfo);
  const owner = await enrolOwner(staff, testInfo);
  const card = await resetCardOf(staff, who.handle);
  await sendResetLink(staff, owner, card);
  return { staff, owner, card, token: await emailedResetToken(who.email) };
}

/**
 * A link started by an owner straight in the database, for the tests about the person's side only:
 * the Pages screen's start is covered by the tests that use it.
 */
async function linkStartedFor(who: Person): Promise<string> {
  const staffEmail = `staff-${who.handle}@e2e-reset.example`;
  await grantOwner(staffEmail);
  const [staffUser] = await sql<{ id: string }>(
    'SELECT id FROM users WHERE lower(email) = lower($1)',
    [staffEmail],
  );
  await withDatabase((db, ops) =>
    ops.startAccountReset(db, {
      profileId: who.profileId,
      staffUserId: staffUser!.id,
      reason: REASON,
      sealing: ops.mailSealing(Buffer.from(E2E_MAIL_SEAL_KEY, 'base64')),
    }),
  );
  return emailedResetToken(who.email);
}

/** The open link: the choice, with what it clears and what it keeps. */
const choiceOf = (page: Page) =>
  page.getByRole('main').getByRole('region', { name: 'This will clear' });

async function expectOpen(page: Page, who: Person) {
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { name: 'Reset your page?' }),
  ).toBeVisible();
  await expect(choiceOf(page)).toBeVisible();
  // Spec §8, word for word: the lede, the username line and the alarm.
  await expect(main).toContainText(
    `Our support team started a reset of your page @${who.handle}, as you asked. Nothing changes until you confirm.`,
  );
  await expect(
    main
      .getByRole('region', { name: 'This keeps' })
      .getByRole('listitem')
      .filter({ hasText: `your username @${who.handle}` }),
  ).toHaveText(
    `your username @${who.handle} (you can change it once for free while you set up)`,
  );
  await expect(
    main.getByText("This can't be undone.", { exact: true }),
  ).toBeVisible();
  await expect(
    main.getByText("Once you confirm, what's listed above is gone for good.", {
      exact: true,
    }),
  ).toBeVisible();
}

// Desktop width, then 360px (the mobile project runs only the @mobile ones).
for (const suffix of ['', ' @mobile']) {
  test(`staff start a reset and see the pending card${suffix}`, async ({
    page,
    browser,
  }, testInfo) => {
    const who = await person(page, testInfo);
    await neverUsedPartnerAccount(who);
    const staff = await newPage(browser, testInfo);
    const owner = await enrolOwner(staff, testInfo);
    const card = await resetCardOf(staff, who.handle);

    // Before: what a reset clears and keeps, and that the never-used partner account goes too.
    await expect(card.getByTestId('account-reset-payment')).toHaveText(
      "Their payment setup was never used, so it's cleared too",
    );
    await expect(card.getByTestId('account-reset-pending')).toHaveCount(0);
    await expectAccessible(staff);

    await sendResetLink(staff, owner, card);
    const [local, domain] = who.email.split('@');
    await expect(card).toContainText(
      `It went to ${local!.slice(0, 1)}•••@${domain}. Nothing changes until they confirm it.`,
    );
    await expect(card.getByTestId('account-reset-pending')).toHaveText(
      new RegExp(
        `^Reset link sent to ${local!.slice(0, 1)}•••@${domain!.replace(/\./g, '\\.')} by .+ at .+, expires .+$`,
      ),
    );
    await expect(card.getByTestId('account-reset-payment')).toHaveText(
      "Their payment setup was never used, so it's cleared too",
    );
    await expectAccessible(staff);

    // Staff cancel it: the card says so, and the person's link no longer works.
    const token = await emailedResetToken(who.email);
    await card.getByRole('button', { name: 'Cancel…' }).click();
    await card
      .getByLabel('Why cancel this reset?')
      .fill('They changed their mind on the phone');
    await withFreshCode(staff, owner, () =>
      card.getByRole('button', { name: 'Cancel reset' }).click(),
    );
    await expect(
      card.getByText('Reset cancelled', { exact: true }),
    ).toBeVisible();
    await expect(card).toContainText(
      'The link no longer works. Their page is as it was.',
    );
    await expect(card.getByTestId('account-reset-pending')).toHaveCount(0);
    await expect(
      card.getByRole('button', { name: 'Send reset link…' }),
    ).toBeVisible();

    await page.goto(linkOf(token));
    await expect(
      page.getByRole('heading', { name: 'This reset was cancelled.' }),
    ).toBeVisible();
    await expect(page.getByRole('main')).toContainText(
      'Nothing on your page changed.',
    );
    await expectAccessible(page);
    await staff.context().close();
  });

  test(`the person confirms and starts again${suffix}`, async ({
    page,
    browser,
  }, testInfo) => {
    const who = await person(page, testInfo);
    const reference = await neverUsedPartnerAccount(who);
    // A username they had before (an alias of the page), as a renamed page keeps.
    const oldHandle = `old_${who.handle.slice('e2e_'.length)}`;
    await sql(
      'INSERT INTO handle_aliases (handle_lower, profile_id) VALUES ($1, $2)',
      [oldHandle, who.profileId],
    );
    const { staff, owner, card, token } = await staffSendsLink(
      browser,
      testInfo,
      who,
    );

    // The person opens the emailed link, signed in: both lists, the partner account among the cleared.
    await page.goto(linkOf(token));
    await expectOpen(page, who);
    await expect(choiceOf(page)).toContainText(
      'your bank details and your link to our payment partner',
    );
    // The token left the address bar at once.
    expect(page.url()).not.toContain(token);
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Reset my page' }).click();
    await expect(
      page.getByRole('heading', { name: 'Your page is ready to set up again' }),
    ).toBeVisible();
    await expectAccessible(page);

    // The partner account was never used, so it went to the archive with this reset.
    const archived = await sql<{ confirmed: boolean }>(
      `SELECT r.confirmed_at IS NOT NULL AS confirmed
         FROM payment_account_archive a JOIN account_resets r ON r.id = a.reset_id
        WHERE a.provider = 'bachs' AND a.environment = 'sandbox'
          AND a.provider_account_reference = $1 AND a.profile_id = $2`,
      [reference, who.profileId],
    );
    expect(archived).toEqual([{ confirmed: true }]);
    expect(
      await sql(
        'SELECT 1 FROM payment_accounts WHERE provider_account_reference = $1',
        [reference],
      ),
    ).toEqual([]);

    // Stale cancel: the card still shows the link the person just used; cancelling it says only
    // that it is no longer open, and the card reads where it stands now.
    await expect(card.getByTestId('account-reset-pending')).toBeVisible();
    await card.getByRole('button', { name: 'Cancel…' }).click();
    await card
      .getByLabel('Why cancel this reset?')
      .fill('Cancelling the link we sent earlier');
    await withFreshCode(staff, owner, () =>
      card.getByRole('button', { name: 'Cancel reset' }).click(),
    );
    await expect(
      card.getByText('Not cancelled', { exact: true }),
    ).toBeVisible();
    await expect(card).toContainText(
      "That link is no longer open, or the cancel didn't go through. The card now shows where the reset stands.",
    );
    await expect(card.getByTestId('account-reset-pending')).toHaveCount(0);
    await expect(
      card.getByRole('button', { name: 'Send reset link…' }),
    ).toBeVisible();
    await expectAccessible(staff);
    await staff.context().close();

    // Set up your page: the dashboard's steps from the start, with the free username change.
    await page.getByRole('link', { name: 'Set up your page' }).click();
    await page.waitForURL((url) => url.pathname === '/dashboard');
    const steps = page.getByTestId('reset-setup');
    await expect(
      steps.getByRole('heading', { name: "Your page isn't set up yet" }),
    ).toBeVisible();
    await expect(steps).toContainText('Change your username (free, once)');
    await expect(
      steps
        .getByRole('listitem')
        .filter({ hasText: 'Change your username (free, once)' })
        .getByRole('link', { name: 'Change username' }),
    ).toHaveAttribute('href', '/dashboard/settings#handle');
    await expectAccessible(page);

    // A visitor sees the handle only: not set up yet, never indexed.
    const visitor = await newPage(browser, testInfo);
    await expect(async () => {
      await visitor.goto(`/@${who.handle}`);
      await expect(
        visitor.getByRole('heading', {
          name: `@${who.handle} isn't set up yet`,
        }),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
    await expect(
      visitor.locator('meta[name="robots"]').first(),
    ).toHaveAttribute('content', /noindex/);
    await expectAccessible(visitor);

    // Their old username reads the same under its own name, and stays put: nothing on the page,
    // its address or its metadata gives the current username away (owner decision 3 Dec 2026).
    await expect(async () => {
      await visitor.goto(`/@${oldHandle}`);
      await expect(
        visitor.getByRole('heading', {
          name: `@${oldHandle} isn't set up yet`,
        }),
      ).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });
    expect(new URL(visitor.url()).pathname).toBe(`/@${oldHandle}`);
    await expect(visitor).toHaveTitle(new RegExp(`@${oldHandle} isn't set up`));
    expect((await visitor.content()).toLowerCase()).not.toContain(
      who.handle.toLowerCase(),
    );
    await expect(
      visitor.locator('meta[name="robots"]').first(),
    ).toHaveAttribute('content', /noindex/);

    // Going live again: the public page shows the profile, not "isn't set up yet".
    await page.goto('/dashboard/settings');
    await page.getByRole('button', { name: 'Make my page live' }).click();
    await expect(page.getByText('Your page is live')).toBeVisible();
    await expect(async () => {
      await visitor.goto(`/@${who.handle}`);
      // A reset leaves the handle as the name until the person adds theirs.
      await expect(visitor.getByRole('heading', { level: 1 })).toHaveText(
        who.handle,
        { timeout: 3_000 },
      );
    }).toPass({ timeout: 45_000 });
    await expect(
      visitor.getByRole('heading', { name: `@${who.handle} isn't set up yet` }),
    ).toHaveCount(0);
    // Live again, the old username leads to the current one, as a renamed page's does. Going live
    // refreshes only the current handle's cached page, so the old one's may wait out the web
    // cache's half-minute backstop; and a streamed redirect can finish after goto resolves.
    await expect(async () => {
      await visitor.goto(`/@${oldHandle}`);
      await expect(visitor).toHaveURL(new RegExp(`/@${who.handle}$`), {
        timeout: 2_000,
      });
    }).toPass({ timeout: 60_000 });
    await visitor.context().close();
  });

  test(`signed out, the link survives sign-in${suffix}`, async ({
    page,
    browser,
  }, testInfo) => {
    const who = await person(page, testInfo);
    const token = await linkStartedFor(who);

    // Another browser, signed out: they sign in right on the reset page.
    const out = await newPage(browser, testInfo);
    const requested: string[] = [];
    out.on('request', (request) => requested.push(request.url()));
    await out.goto(linkOf(token));
    await expect(
      out.getByRole('heading', { name: 'Reset your page?' }),
    ).toBeVisible();
    await expect(out.getByRole('main')).toContainText(
      'Sign in to the account the email was sent to. Then you can see what a reset clears and keeps.',
    );
    await expect(out.getByLabel('Email address')).toBeVisible();
    expect(new URL(out.url()).pathname).toBe('/account/reset');
    expect(out.url()).not.toContain(token);
    await expectAccessible(out);

    await signInWithEmail(out, who.email, null);
    // Back to the same link, never through /sign-in or a next link: the open state.
    await expectOpen(out, who);
    expect(new URL(out.url()).pathname).toBe('/account/reset');
    expect(out.url()).not.toContain(token);
    await expectAccessible(out);
    // The token went only into request bodies, never into any address the page asked for.
    expect(requested.filter((url) => url.includes(token))).toEqual([]);
    await out.context().close();
  });

  test(`decline${suffix}`, async ({ page }, testInfo) => {
    const who = await person(page, testInfo);
    const token = await linkStartedFor(who);

    await page.goto(linkOf(token));
    await expectOpen(page, who);
    await page.getByRole('button', { name: "Don't reset" }).click();
    await expect(
      page.getByRole('heading', { name: 'Nothing on your page changed.' }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByRole('link', { name: 'Go to your dashboard' }),
    ).toBeVisible();
    await expectAccessible(page);

    // The declined link is cancelled: opened again, it says so.
    await page.goto(linkOf(token));
    await expect(
      page.getByRole('heading', { name: 'This reset was cancelled.' }),
    ).toBeVisible();
  });

  test(`expired${suffix}`, async ({ page }, testInfo) => {
    const who = await person(page, testInfo);
    const token = await linkStartedFor(who);
    await sql(
      `UPDATE account_resets
          SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
        WHERE profile_id = $1 AND confirmed_at IS NULL AND cancelled_at IS NULL`,
      [who.profileId],
    );

    await page.goto(linkOf(token));
    await expect(
      page.getByRole('heading', { name: 'This link has expired.' }),
    ).toBeVisible();
    await expect(page.getByRole('main')).toContainText(
      'Ask our support team for a new one.',
    );
    await expect(
      page.getByRole('button', { name: 'Reset my page' }),
    ).toHaveCount(0);
    await expectAccessible(page);
  });

  test(`a refused confirm${suffix}`, async ({ page, browser }, testInfo) => {
    const who = await person(page, testInfo);
    const { staff, token } = await staffSendsLink(browser, testInfo, who);

    await page.goto(linkOf(token));
    await expectOpen(page, who);
    // While the choice is on screen, a withdrawal starts (pretend provider; never started, as its
    // job was never queued).
    await sql(
      `INSERT INTO payouts (id, profile_id, currency, amount_minor, status, provider,
              idempotency_key, request_fingerprint)
       VALUES (gen_random_uuid(), $1, 'NGN', 100000, 'REQUESTED', 'mock',
               gen_random_uuid()::text, 'e2e-account-reset')`,
      [who.profileId],
    );
    await page.getByRole('button', { name: 'Reset my page' }).click();
    await expect(
      page.getByRole('heading', { name: "We can't reset your page yet" }),
    ).toBeVisible();
    await expect(page.getByRole('main')).toContainText(
      'Wait for your withdrawal to arrive, then open this link again.',
    );
    await expect(page.getByRole('main')).not.toContainText(
      'PAYOUT_IN_PROGRESS',
    );
    await expectAccessible(page);

    // Staff see why on the card, read again; the link stays open.
    await staff.reload();
    const again = await resetCardOf(staff, who.handle);
    const refused = again.getByRole('status').filter({
      has: staff.getByText('Their last try was refused', { exact: true }),
    });
    await expect(refused).toBeVisible();
    await expect(refused.locator('.tm-slip__body')).toHaveText(
      'A withdrawal is on its way',
    );
    await expect(again.getByTestId('account-reset-pending')).toBeVisible();
    await expectAccessible(staff);
    await staff.context().close();
  });
}
