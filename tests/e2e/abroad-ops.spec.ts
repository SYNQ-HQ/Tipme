import { expect, test, type Page, type Route } from '@playwright/test';
import type {
  OpsDollarTips,
  OpsDollarTipsRow,
} from '../../packages/contracts/src';
import { expectAccessible, fitsViewport } from './helpers';
import { enrolOwner } from './ops-helpers';

// Ops → Dollar tips (ADR-0018), with the API's answers given here: its real reads and the second
// person's decision need the server.

const row = (over: Partial<OpsDollarTipsRow> = {}): OpsDollarTipsRow => ({
  id: 'set-1',
  cardRateBps: 750,
  cardFixedMinor: '43',
  minMinor: '500',
  cushionBps: 150,
  effectiveFrom: '2026-12-28T12:00:00.000Z',
  setBy: '00000000-0000-4000-8000-00000000aaaa',
  approvedBy: '00000000-0000-4000-8000-00000000bbbb',
  reason: 'The first settings for tips from abroad',
  createdAt: '2026-12-28T12:00:00.000Z',
  ...over,
});
const settings = (over: Partial<OpsDollarTips> = {}): OpsDollarTips => ({
  current: row(),
  history: [row()],
  waitingRequestId: null,
  switchOn: false,
  latestRate: {
    rateMinor: '148550',
    readAt: '2026-12-28T13:05:00.000Z',
    used: true,
  },
  ...over,
});

/** Answers the page's read, and its change with what `change` says; returns what was asked. */
async function answers(
  page: Page,
  read: () => OpsDollarTips | number,
  change?: (route: Route) => Promise<void>,
) {
  const asked: unknown[] = [];
  await page.route('**/v1/ops/dollar-tips', async (route) => {
    const request = route.request();
    const origin = request.headers()['origin'];
    const headers = {
      ...(origin ? { 'access-control-allow-origin': origin } : {}),
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-csrf-token',
      'access-control-allow-methods': 'GET, POST',
    };
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    if (request.method() === 'POST') {
      asked.push(request.postDataJSON());
      if (change) return change(route);
      return route.fulfill({
        status: 202,
        headers,
        json: {
          data: { requestId: 'req-1', expiresAt: '2026-12-29T12:00:00.000Z' },
        },
      });
    }
    const data = read();
    return typeof data === 'number'
      ? route.fulfill({
          status: data,
          headers,
          json: { error: { code: 'INTERNAL_ERROR', message: 'x' } },
        })
      : route.fulfill({ status: 200, headers, json: { data } });
  });
  return asked;
}

test('an owner reads the settings and the rate, and asks for a change that waits', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await enrolOwner(page, testInfo);
  let state: OpsDollarTips | number = settings();
  const asked = await answers(page, () => state);
  await page.goto('/ops/plan-fees/dollar-tips');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { level: 1, name: 'Dollar tips' }),
  ).toBeVisible();
  await expect(main.getByTestId('dollar-tips-live')).toHaveText(
    'Card cost 7.5% + $0.43, smallest tip $5, 1.5% off the rate',
  );
  await expect(main.getByTestId('dollar-tips-switch')).toContainText(
    'Dollar tips are off.',
  );
  // The rate is only shown: there is no field for it.
  await expect(main.getByTestId('dollar-tips-rate')).toHaveText(
    '₦1,485.50 for $1',
  );
  await expect(main.getByRole('textbox')).toHaveCount(5);
  await expect(main.getByLabel('Card cost (%)')).toHaveValue('7.5');
  await expect(main.getByLabel('Card cost, fixed part ($)')).toHaveValue(
    '0.43',
  );

  const ask = main.getByRole('button', { name: 'Ask for approval' });
  await ask.click();
  await expect(
    main.getByText('Choose settings different from the ones in use now.'),
  ).toBeVisible();
  await main.getByLabel('Taken off the rate (%)').fill('6');
  await ask.click();
  await expect(main.getByText(/percentage from 0 to 5, for/)).toBeVisible();
  await main.getByLabel('Taken off the rate (%)').fill('2');
  await ask.click();
  await expect(
    main.getByText('Please write a reason of at least 10 characters.'),
  ).toBeVisible();
  expect(asked).toEqual([]);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await fitsViewport(page), `${width}`).toBe(true);
  }
  await expectAccessible(page);

  await main
    .getByLabel('Reason for this change')
    .fill('The rate moves more in December');
  state = settings({ waitingRequestId: 'req-1' });
  await ask.click();
  await expect(
    main.getByText('Waiting for a second person', { exact: true }),
  ).toBeVisible();
  expect(asked).toEqual([
    {
      cardRateBps: 750,
      cardFixedMinor: '43',
      minMinor: '500',
      cushionBps: 200,
      reason: 'The rate moves more in December',
    },
  ]);
  await expect(main.getByTestId('dollar-tips-live')).toContainText(
    '1.5% off the rate',
  );
});

test('not set yet, a rate that jumped, and a read that failed', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await enrolOwner(page, testInfo);
  let state: OpsDollarTips | number = settings({
    current: null,
    history: [],
    latestRate: null,
  });
  const asked = await answers(page, () => state);
  await page.goto('/ops/plan-fees/dollar-tips');
  const main = page.getByRole('main');
  await expect(main.getByTestId('dollar-tips-live')).toHaveText('Not set yet');
  await expect(
    main.getByText('Dollar tips stay closed until these are set.'),
  ).toBeVisible();
  await expect(main.getByText('No rate has been read yet.')).toBeVisible();
  await expect(main.getByLabel('Smallest tip ($)')).toHaveValue('');

  // Accepting a rate that jumped: the same settings, asked for again.
  state = settings({
    latestRate: {
      rateMinor: '198000',
      readAt: '2026-12-28T13:05:00.000Z',
      used: false,
    },
  });
  await page.reload();
  await expect(main.getByText('This rate isn’t used')).toBeVisible();
  await expectAccessible(page);
  await main
    .getByLabel('Reason for this change')
    .fill('The naira really moved');
  await main.getByRole('button', { name: 'Ask for approval' }).click();
  await expect
    .poll(() => asked)
    .toEqual([
      {
        cardRateBps: 750,
        cardFixedMinor: '43',
        minMinor: '500',
        cushionBps: 150,
        reason: 'The naira really moved',
      },
    ]);

  state = 500;
  await page.reload();
  await expect(
    main.getByText('Couldn’t load the dollar tip settings'),
  ).toBeVisible();
  state = settings();
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByTestId('dollar-tips-live')).toContainText('7.5%');
});
