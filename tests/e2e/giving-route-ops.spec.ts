import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { seedOrganisation, seedOwner } from './giving-fixtures';
import {
  approveInApprovals,
  codeFor,
  codeWentStale,
  enrolOwner,
  secondOwner,
  sql,
} from './ops-helpers';

// Giving phase 2, slice 2, Task 9: the Ops organisation route panel. Staff open an organisation's
// own account for it, the pretend partner finishes the set-up, and a switch to Direct waits for a
// second person. The e2e stack runs with the `giving` switch on.

const PHONE = { width: 390, height: 844 };

const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/**
 * The fresh-code dialog every serious action raises. Staff who just signed in still hold a fresh
 * code, so the caller makes it stale (codeWentStale) before the action.
 */
async function enterCode(
  page: Page,
  person: { email: string; secret: string },
) {
  const prompt = page.getByRole('dialog', { name: 'Enter a fresh code' });
  await expect(prompt).toBeVisible();
  await prompt.getByLabel('Authenticator code').fill(await codeFor(person));
  await prompt.getByRole('button', { name: 'Continue' }).click();
  await expect(prompt).toHaveCount(0);
}

test.describe('Ops organisation route panel', () => {
  test("staff open an organisation's own account and switch it to direct", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const staff = await enrolOwner(page, testInfo);
    const second = await secondOwner(browser, testInfo);
    try {
      // The partner is given the owner's verified address (R6), so the owner has one.
      const owner = await seedOwner();
      await sql(
        `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
        [owner, `grace.owner.${owner.slice(0, 8)}@example.com`],
      );
      const org = await seedOrganisation({
        owner,
        name: 'Grace Assembly',
        route: 'collect',
        merchantAccount: false,
      });
      const unique = randomUUID().slice(0, 8);

      await page.setViewportSize(PHONE);
      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      const main = page.getByRole('main');
      const panel = main.getByRole('region', { name: 'Gift route' });
      await expect(panel).toBeVisible({ timeout: 15_000 });
      await expect(panel).toContainText('You collect');
      await expect(panel.getByText('No account')).toHaveCount(2);
      expect(await fits(page)).toBe(true);

      // Open its own account: one person, a reason, a fresh code.
      await panel
        .getByRole('button', { name: 'Open its own account…' })
        .click();
      await panel
        .getByLabel('Why open it?')
        .fill(`Owner asked us to set it up ${unique}`);
      await codeWentStale(staff);
      await panel
        .getByRole('button', { name: 'Open its own account', exact: true })
        .click();
      await enterCode(page, staff);
      await expect(panel.getByText('Account opened')).toBeVisible();
      await expect(
        panel.getByRole('button', { name: 'Open its own account…' }),
      ).toHaveCount(0);

      // The pretend partner finishes the set-up.
      const [account] = await sql<{ reference: string }>(
        `SELECT provider_account_reference AS reference FROM payment_accounts
          WHERE organisation_id = $1 AND receive_only = false`,
        [org.organisationId],
      );
      await page.goto(`/mock-onboarding/${account!.reference}`);
      await page.getByRole('button', { name: /Finish set-up/ }).click();
      // The page saves the choice and only then goes back to the Giving dashboard on its own: a goto
      // before that lands is aborted by it, or the save is not in yet.
      await page.waitForURL((url) => url.pathname === '/dashboard/giving', {
        waitUntil: 'load',
      });

      // Switch to Direct: it waits for the second person.
      await page.goto(`/ops/giving/organisations/${org.organisationId}`);
      await expect(panel).toBeVisible({ timeout: 15_000 });
      // Nothing re-read the account yet: staff check again, and the account turns active.
      await panel.getByRole('button', { name: 'Check again' }).click();
      await expect(panel.getByText('ACTIVE')).toBeVisible();
      await expect(
        panel.getByRole('button', { name: 'Check again' }),
      ).toHaveCount(0);
      await panel.getByRole('button', { name: 'Switch to Direct…' }).click();
      const reason = `Its own account is ready ${unique}`;
      await panel.getByLabel('Why switch to Direct?').fill(reason);
      await codeWentStale(staff);
      await panel
        .getByRole('button', { name: 'Switch to Direct', exact: true })
        .click();
      await enterCode(page, staff);
      await expect(
        main.getByText('Waiting for a second person').first(),
      ).toBeVisible();
      await expect(
        panel.getByRole('button', { name: /Switch to/ }),
      ).toBeDisabled();
      await expect(panel).toContainText(
        'A switch is waiting for a second person',
      );

      const approved = await approveInApprovals(second.page, second, reason);
      expect(approved.ok()).toBe(true);

      await page.reload();
      await expect(panel).toBeVisible({ timeout: 15_000 });
      await expect(
        panel.getByRole('term').filter({ hasText: 'Route' }),
      ).toBeVisible();
      await expect(panel.getByRole('definition').first()).toHaveText('Direct');
      const history = panel.getByRole('table', { name: 'Route history' });
      await expect(history.getByRole('row')).toHaveCount(2);
      await expect(history).toContainText('You collect to Direct');
      await expect(history).toContainText(reason);
      expect(await fits(page)).toBe(true);
    } finally {
      await second.context.close();
    }
  });
});
