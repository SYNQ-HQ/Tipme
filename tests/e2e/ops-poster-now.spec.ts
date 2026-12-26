import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, fitsViewport, signUpRecipient } from './helpers';
import {
  codeFor,
  enrolOwner,
  mismatchedTip,
  secondOwner,
  sql,
  takeGrantedOwners,
} from './ops-helpers';
import { posterOn } from './poster-preview';

// The admin's Approvals, Issues and Search in the poster style behind the dashboard_poster switch
// (plan 2026-12-14-ops-poster-now). Behaviour only: how they look is checked by eye on the PR's
// screenshots.
//
// The poster is on per browser (posterOn, tests/e2e/poster-preview.ts), never the lane's global
// switch, so these tests run beside the rest of the suite.

const REASON = 'Checked with the person on a call today';

// Every pending request mails everyone who could decide it, so a test's owners go when it ends
// (ops-staff.spec.ts): exactly the addresses it granted.
test.beforeEach(() => {
  takeGrantedOwners();
});
test.afterEach(async () => {
  const emails = takeGrantedOwners();
  if (emails.length === 0) return;
  await sql(
    `UPDATE staff s SET revoked_at = now() FROM users u
      WHERE u.id = s.user_id AND s.revoked_at IS NULL
        AND lower(u.email) = ANY($1::text[])`,
    [emails.map((email) => email.toLowerCase())],
  );
});

/** Asks for a page's fee on today's Pages screen (ops-staff.spec.ts): with two owners, it waits. */
async function askForFee(page: Page, handle: string, percent: string) {
  await page.goto(`/ops/pages?handle=${handle}`);
  await page.getByRole('button', { name: 'Set this page’s fee…' }).click();
  await page.getByLabel('New TipMe fee (%)').fill(percent);
  await page
    .locator('form')
    .filter({ has: page.getByLabel('New TipMe fee (%)') })
    .getByLabel('Reason')
    .fill(REASON);
  await page.getByRole('button', { name: 'Set this page’s fee' }).click();
  await expect(
    page.getByText('Waiting for a second person', { exact: true }),
  ).toBeVisible();
}

test.describe('with the switch on', () => {
  test.beforeEach(async ({ context }) => {
    await posterOn(context);
  });

  // Owner, 26 Dec 2026: on staging, one person can test alone. This lane is not a test copy, so the
  // API offers nothing here; the test adds the offer to what the screen reads and answers the press.
  // The real thing, over HTTP: tests/integration/ops-approve-own-api.test.mjs.
  test('Approvals: your own request can be approved by you where the server offers it, and not here', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(
      await (await browser.newContext()).newPage(),
      testInfo,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await enrolOwner(page, testInfo);
    const other = await secondOwner(browser, testInfo);
    await askForFee(page, handle, '4');
    await page.route('**/v1/ops/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    const note = page
      .getByRole('region', { name: 'Waiting' })
      .getByRole('article')
      .filter({ hasText: `@${handle}` })
      .first();
    const own = note.getByRole('button', {
      name: /^Hold to approve it myself/,
    });

    await page.goto('/ops/approvals');
    await expect(
      note.getByRole('button', { name: 'Cancel my request' }),
    ).toBeVisible();
    await expect(own).toHaveCount(0);

    let pressed = 0;
    await page.route(/\/v1\/ops\/approvals(\?.*)?$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as {
        data: {
          id: string;
          mine: boolean;
          status: string;
          canApproveOwn?: true;
        }[];
      };
      const mine = body.data.filter((r) => r.mine && r.status === 'pending');
      for (const row of mine) row.canApproveOwn = true;
      // Copies of it, so the rope always has four rows on a wide screen (the hold hint makes the
      // first one taller, so its buttons were never the covered ones).
      body.data.push(
        ...Array.from({ length: 7 }).flatMap(() =>
          mine.map((row) => ({ ...row, id: randomUUID() })),
        ),
      );
      await route.fulfill({ response, json: body });
    });
    await page.route('**/v1/ops/approvals/*/approve-own', (route) => {
      pressed += 1;
      return route.fulfill({ json: { data: { status: 'approved' } } });
    });
    await page.reload();
    await expect(
      note.getByText('This is staging', { exact: false }),
    ).toBeVisible();
    await expect(own).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);
    // Each row of the rope tucks up under the one above: it never covers that row's buttons.
    await page.setViewportSize({ width: 1440, height: 900 });
    const cancels = page
      .getByRole('region', { name: 'Waiting' })
      .getByRole('button', { name: 'Cancel my request' });
    expect(await cancels.count()).toBeGreaterThanOrEqual(8);
    for (const button of await cancels.all())
      await button.click({ trial: true, timeout: 5000 });
    await own.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('status').filter({ hasText: 'Approved and done' }),
    ).toBeVisible();
    expect(pressed).toBe(1);
    await other.context.close();
  });

  test('Approvals: notes on a rope, held to approve with a code, Decline asks why, History opens a sheet', async ({
    page,
    browser,
  }, testInfo) => {
    const { handle } = await signUpRecipient(
      await (await browser.newContext()).newPage(),
      testInfo,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    const other = await secondOwner(browser, testInfo);
    await posterOn(other.page);
    await other.page.setViewportSize({ width: 1440, height: 900 });
    await askForFee(page, handle, '4');

    const second = other.page;
    // The queue is shared with every test on the lane: a live signal from another test's request
    // would re-lay the rope under a held press (CI burn-in: the press landed on another note). This
    // page reads the queue when it opens and after its own decisions only.
    await second.route('**/v1/ops/events', (route) =>
      route.fulfill({ status: 204 }),
    );
    await second.goto('/ops/approvals');
    const main = second.locator('main.dps.ops-dps');
    await expect(main).toHaveAttribute('data-scene', 'purple');
    const head = main.getByRole('region', { name: 'Approvals' });
    await expect(
      head.getByText('Waiting for a second person:', { exact: true }),
    ).toBeVisible();
    await expect(head.locator('.ops-big .dp-sr')).toHaveText(
      /^Waiting for a second person: [1-9]\d*$/,
    );
    await expect(head.getByText('the same permission')).toBeVisible();
    // The request on its paper, clipped to the rope: who, what, the exact change and why.
    const rope = main.getByRole('region', { name: 'Waiting' });
    const note = rope
      .getByRole('article')
      .filter({ hasText: `@${handle}` })
      .first();
    await expect(note.getByText('Change a page’s fee')).toBeVisible();
    await expect(note.getByText(`Set @${handle}'s fee to 4%`)).toBeVisible();
    await expect(note.getByText(`Reason: ${REASON}`)).toBeVisible();
    await expect(rope.locator('.ops-ropesvg path').first()).toBeAttached();
    await expectAccessible(second);
    expect(await fitsViewport(second)).toBe(true);

    // A short press does nothing; held 0.9 s, the confirm sheet asks for this approval's own code.
    const hold = note.getByRole('button', { name: /^Hold to approve/ });
    await hold.scrollIntoViewIfNeeded();
    const box = (await hold.boundingBox())!;
    await second.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await second.mouse.down();
    await second.waitForTimeout(300);
    await second.mouse.up();
    const confirm = second.getByRole('dialog', { name: 'Are you sure?' });
    await expect(confirm).toBeHidden();
    await second.mouse.down();
    await expect(confirm).toBeVisible({ timeout: 4000 });
    await second.mouse.up();
    await expect(confirm.getByLabel('Authenticator code')).toBeFocused();
    await confirm.getByLabel('Authenticator code').fill(await codeFor(other));
    await confirm.getByRole('button', { name: 'Approve and run' }).click();
    await expect(confirm).toBeHidden();
    await expect(second.locator('.ops-slam')).toHaveText('APPROVED');
    await expect(
      main.getByRole('status').filter({ hasText: 'Approved and done' }),
    ).toBeVisible();
    await expect(
      rope.getByRole('article').filter({ hasText: `@${handle}` }),
    ).toHaveCount(0);

    // Decline: the keyboard opens the same sheet (Enter on the held pill), Back closes it, and
    // Decline asks why.
    await askForFee(page, handle, '6');
    await second.reload();
    const next = main
      .getByRole('region', { name: 'Waiting' })
      .getByRole('article')
      .filter({ hasText: `@${handle}` })
      .first();
    await next.getByRole('button', { name: /^Hold to approve/ }).focus();
    await second.keyboard.press('Enter');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Back' }).click();
    await expect(confirm).toBeHidden();
    await next.getByRole('button', { name: 'Decline' }).click();
    const decline = second.getByRole('dialog', {
      name: 'Decline this request?',
    });
    const words = `The fee was never agreed ${randomUUID().slice(0, 8)}`;
    await decline.getByLabel('Why decline it?').fill(words);
    await decline.getByRole('button', { name: 'Decline request' }).click();
    await expect(decline).toBeHidden();
    await expect(
      main
        .getByRole('status')
        .filter({ hasText: 'Declined. Nothing changed.' }),
    ).toBeVisible();

    // History: the newest decision first; its row opens a sheet with today's words.
    const history = main.getByRole('table', { name: 'History' });
    await expect(history.getByRole('row').nth(1)).toContainText('Declined');
    await history.getByRole('row').nth(1).getByRole('button').click();
    const sheet = second.getByRole('dialog', { name: 'Change a page’s fee' });
    await expect(sheet.getByText(`Set @${handle}'s fee to 6%`)).toBeVisible();
    await expect(sheet.getByText(words)).toBeVisible();
    await expect(sheet.getByText(REASON)).toBeVisible();
    await expectAccessible(second);
    await other.context.close();
  });

  test('Issues: the count, kind stamps filter, a row opens the issue, Reveal asks why in place, a close waits', async ({
    page,
    request,
    browser,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    // Someone to decide it, so the close always waits.
    const other = await secondOwner(browser, testInfo);
    await posterOn(other.page);
    await mismatchedTip(request, 'tobi');

    await page.goto('/ops/issues');
    const main = page.locator('main.dps.ops-dps');
    await expect(main).toHaveAttribute('data-scene', 'lilac');
    const head = main.getByRole('region', { name: 'Issues' });
    await expect(
      head.getByText('Open right now:', { exact: true }),
    ).toBeVisible();
    await expect(head.locator('.ops-big .dp-sr')).toHaveText(
      /^Open right now: [1-9]\d*\+?$/,
    );
    await expect(
      head.getByText(/about money\. Those come first\./),
    ).toBeVisible();
    const kinds = head.getByRole('group', { name: 'Kind of problem' });
    const money = kinds.getByRole('button', { name: /^Money/ });
    await expect(money).toHaveAttribute('aria-pressed', 'false');
    await expect(
      main.getByRole('region', { name: 'Everything open' }),
    ).toBeVisible();
    await expectAccessible(page);
    expect(await fitsViewport(page)).toBe(true);

    // A stamp filters; pressed again, every kind.
    await money.click();
    await expect(money).toHaveAttribute('aria-pressed', 'true');
    const card = main.getByRole('region', { name: 'Money' });
    await expect(card).toBeVisible();
    // Today's Status filter, as a segment.
    const status = main.getByRole('group', { name: 'Status' });
    await status.getByRole('button', { name: 'Resolved' }).click();
    await expect(
      main.getByRole('region', { name: 'Money · resolved' }),
    ).toBeVisible();
    await status.getByRole('button', { name: 'Open' }).click();

    // The newest money issue is this test's: its row opens the issue in a sheet.
    const row = card
      .getByRole('table', { name: 'Issues' })
      .getByRole('row')
      .filter({ hasText: 'Amount mismatch' })
      .first();
    await row.getByRole('button').click();
    const sheet = page.getByRole('dialog', { name: 'Amount mismatch' });
    await expect(sheet.getByText(/@tobi/).first()).toBeVisible();
    // Hidden: dots, and "Reveal…" asking why in place.
    await expect(sheet.getByText('Private e2e words quux')).toHaveCount(0);
    await expect(sheet.getByText('Kept Private')).toHaveCount(0);
    await expect(sheet.getByText('Supporter’s message')).toBeVisible();
    await sheet.getByRole('button', { name: 'Reveal…' }).click();
    const tag = randomUUID().slice(0, 8);
    await sheet
      .getByLabel('Why do you need it?')
      .fill(`Supporter asked about their tip ${tag}`);
    await sheet.getByRole('button', { name: 'Reveal for this visit' }).click();
    await expect(sheet.getByText('Private e2e words quux')).toBeVisible();
    await expect(sheet.getByText('Kept Private')).toBeVisible();
    await expectAccessible(page);

    // Resolving asks how it was settled and why, as today; with a second owner it waits.
    await sheet.getByRole('button', { name: 'Resolve…' }).click();
    await sheet
      .getByLabel('How was it settled?')
      .selectOption('resolved_by_provider');
    await sheet
      .getByLabel('How was it resolved?')
      .fill(`Provider confirmed nothing was taken ${tag}`);
    await sheet.getByRole('button', { name: 'Resolve issue' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.ops-slam')).toHaveText('SENT FOR APPROVAL');
    await expect(
      main.getByText('Waiting for a second person', { exact: true }),
    ).toBeVisible();

    // Both went the same way as today's: the reveal in the audit log with its reason, and the
    // close waiting as a request with its reason.
    const revealed = await sql<{ n: string }>(
      `SELECT count(*)::text AS n FROM audit_events
        WHERE action = 'private.revealed' AND reason = $1`,
      [`Supporter asked about their tip ${tag}`],
    );
    expect(revealed[0]?.n).toBe('1');
    const asked = await sql<{ status: string }>(
      `SELECT status FROM approval_requests WHERE reason = $1`,
      [`Provider confirmed nothing was taken ${tag}`],
    );
    expect(asked.map((row) => row.status)).toEqual(['pending']);
    await other.context.close();
  });

  test('Search: Who?, the 2-character rule, and a result row opens its sheet', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/search');
    const main = page.locator('main.dps.ops-dps');
    await expect(main).toHaveAttribute('data-scene', 'purple');
    const head = main.getByRole('region', { name: 'Search' });
    await expect(
      head.getByText('Find anything.', { exact: true }),
    ).toBeVisible();
    await expect(head.getByText('Who?', { exact: true })).toBeVisible();
    const box = head.getByRole('searchbox', { name: 'Search' });
    await box.fill('t');
    await head.getByRole('button', { name: 'Search' }).click();
    await expect(head.getByRole('alert')).toHaveText(
      'Type at least 2 characters.',
    );
    await box.fill('tobi');
    await head.getByRole('button', { name: 'Search' }).click();
    const card = main.getByRole('region', { name: /results? for “tobi”$/ });
    await expect(card).toBeVisible();
    const row = card
      .getByRole('row')
      .filter({ hasText: '@tobi' })
      .filter({ hasText: 'Page' })
      .first();
    await row.getByRole('button').click();
    const sheet = page.getByRole('dialog', { name: 'Page' });
    await expect(sheet.getByText(/@tobi/).first()).toBeVisible();
    await expect(
      sheet.getByRole('link', { name: 'Open in Pages' }),
    ).toHaveAttribute('href', '/ops/pages?handle=tobi');
    await expectAccessible(page);
    await sheet.getByRole('button', { name: /close/i }).first().click();
    await expect(sheet).toBeHidden();
    expect(await fitsViewport(page)).toBe(true);
  });

  test('phone: the three posters fit 390 px, still under reduced motion', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enrolOwner(page, testInfo);
    for (const [path, title] of [
      ['/ops/approvals', 'Approvals'],
      ['/ops/issues', 'Issues'],
      ['/ops/search', 'Search'],
    ] as const) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: title, level: 1 }),
      ).toBeAttached();
      await expect(page.locator('.ops-big, .ops-word').first()).toBeVisible();
      expect(await fitsViewport(page), path).toBe(true);
    }
  });
});
