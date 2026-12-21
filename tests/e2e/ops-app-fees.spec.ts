import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { OpsAppEarnings, OpsAppFees } from '../../packages/contracts/src';
import { NOW, ok } from './developer-stubs';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner, sql, takeGrantedOwners } from './ops-helpers';
import { posterOn } from './poster-preview';

// Ops → Developers → App fees (public API step 9, boards F8 and F10; round 4): the sandbox test
// record that gates `developer_app_fees` (approved default 9) and an app's lines with a refund's
// "app fee kept". The routes are answered here in the server's shapes; the real ones are proven in
// tests/integration/ops-app-fees-api.test.mjs and app-fee-transfers.test.mjs. Nothing real changes.

const APP_ID = '0193f000-0000-7000-8000-0000000000a1';
const TIP = '0193f000-0000-7000-8000-0000000000b2';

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

function fees(over: Partial<OpsAppFees> = {}): OpsAppFees {
  return {
    current: {
      capBps: 1000,
      processingPayer: 'app',
      effectiveFrom: NOW,
    },
    history: [],
    waitingRequestId: null,
    waiting: null,
    rates: [],
    switchOn: false,
    sandbox: null,
    sandboxWaiting: null,
    apps: [
      {
        appId: APP_ID,
        clientId: 'app_abcdefghijklmnopqrstuvwx',
        name: 'Example Books',
        ownerHandle: 'tobi',
        fee: { kind: 'percent', bps: 500 },
        customFeeBps: null,
        agreement: null,
        balanceMinor: '2450',
        belowZero: false,
      },
    ],
    ...over,
  };
}

function earnings(): OpsAppEarnings {
  return {
    app: {
      appId: APP_ID,
      clientId: 'app_abcdefghijklmnopqrstuvwx',
      name: 'Example Books',
      ownerHandle: 'tobi',
    },
    balanceMinor: '24500',
    belowZero: false,
    totals: { readyMinor: '24500', waitingMinor: '0', heldMinor: '0' },
    issueId: null,
    lines: [
      {
        at: NOW,
        kind: 'refund_kept',
        tip: TIP,
        payout: null,
        amountMinor: '0',
        direction: 'credit',
      },
      {
        at: NOW,
        kind: 'fee',
        tip: TIP,
        payout: null,
        amountMinor: '24500',
        direction: 'credit',
      },
    ],
  };
}

/** Answers Ops → Developers → App fees; returns what was posted to the sandbox route. */
async function holdAppFees(page: Page, state: { fees: OpsAppFees }) {
  const posted: unknown[] = [];
  await page.route('**/v1/ops/developers/app-fees**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(
      '/v1/ops/developers/app-fees',
      '',
    );
    if (req.method() === 'POST' && path === '/sandbox') {
      posted.push(req.postDataJSON());
      state.fees = fees({
        sandboxWaiting: {
          requestId: '0193f000-0000-7000-8000-0000000000c3',
          reason: 'Owner ran the sandbox test today.',
          requestedBy: 's•••@example.com',
          requestedAt: NOW,
          mine: true,
          note: 'Paid a ₦5,000 test tip with a 5% fee; the fee reached the app.',
        },
      });
      return ok(
        route,
        { requestId: '0193f000-0000-7000-8000-0000000000c3' },
        202,
      );
    }
    if (path === '') return ok(route, state.fees);
    if (path === `/${APP_ID}`) return ok(route, earnings());
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND' } },
    });
  });
  return posted;
}

async function hold(page: Page, name: string) {
  const control = page.getByRole('button', { name });
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1300);
  await page.mouse.up();
}

/** Phone and desktop photos for the PR when APP_FEES_SCREENS names a folder. */
async function photos(page: Page, name: string) {
  const dir = process.env.APP_FEES_SCREENS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [width, height, label] of [
    [390, 844, 'phone'],
    [1440, 900, 'desktop'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: `${dir}/${name}-${label}.png`,
      fullPage: true,
      animations: 'disabled',
      caret: 'hide',
    });
  }
}

test.describe('ops → developers → app fees', () => {
  test.beforeEach(async ({ context, page }) => {
    await posterOn(context);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('F8 (round 4): the switch waits for the sandbox test; recording it sends a note for a second person', async ({
    page,
  }, testInfo) => {
    const state = { fees: fees() };
    const posted = await holdAppFees(page, state);
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/app-fees');
    const card = page.locator('section, div').filter({
      has: page.getByRole('heading', { name: 'Sandbox test' }),
    });
    await expect(page.getByText('Not recorded')).toBeVisible();
    await expect(
      page.getByText('needed to turn app fees on in production'),
    ).toBeVisible();
    await expect(
      page.getByText(
        'Off · in production, can’t be turned on until the sandbox test is recorded',
      ),
    ).toBeVisible();
    await expect(card.first()).toBeVisible();
    await expectAccessible(page);
    await photos(page, 'f8-sandbox-not-recorded');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page
      .getByRole('button', { name: 'Record the test as passed…' })
      .click();
    const sheet = page.getByTestId('ops-app-fee-sandbox');
    await sheet
      .getByLabel('What did the test check?')
      .fill('Paid a ₦5,000 test tip with a 5% fee; the fee reached the app.');
    await sheet.getByLabel('Why?').fill('Owner ran the sandbox test today.');
    await hold(page, 'Hold to send for approval: the sandbox test passed');
    await expect.poll(() => posted.length).toBe(1);
    expect(posted[0]).toEqual({
      note: 'Paid a ₦5,000 test tip with a 5% fee; the fee reached the app.',
      reason: 'Owner ran the sandbox test today.',
    });
    await expect(
      page.getByText('Waiting for a second person').first(),
    ).toBeVisible();
    await photos(page, 'f8-sandbox-waiting');
  });

  test('F8 (round 4): a recorded test names who, when and the note', async ({
    page,
  }, testInfo) => {
    await holdAppFees(page, {
      fees: fees({
        sandbox: {
          confirmedBy: 's•••@example.com',
          approvedBy: 'o•••@example.com',
          confirmedAt: NOW,
          note: 'Paid a ₦5,000 test tip with a 5% fee; the fee reached the app.',
        },
      }),
    });
    await enrolOwner(page, testInfo);
    await page.goto('/ops/developers/app-fees');
    await expect(page.getByText('Passed', { exact: true })).toBeVisible();
    await expect(
      page.getByText(
        /recorded by s•••@example\.com, approved by o•••@example\.com/,
      ),
    ).toBeVisible();
    await expect(
      page.getByText('Off · can be turned on (money switch, two people)'),
    ).toBeVisible();
    await expectAccessible(page);
    await photos(page, 'f8-sandbox-passed');
  });

  test('F10 (round 4): a refunded tip shows its own line, app fee kept, for ₦0', async ({
    page,
  }, testInfo) => {
    await holdAppFees(page, { fees: fees() });
    await enrolOwner(page, testInfo);
    await page.goto(`/ops/developers/app-fees/${APP_ID}`);
    await expect(
      page.getByText(`Refund of ${TIP} by staff: app fee kept`),
    ).toBeVisible();
    await expect(page.getByText(`Fee from ${TIP}`)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await fitsViewport(page)).toBe(true);
    await expectAccessible(page);
    await photos(page, 'f10-refund-kept');
  });
});
