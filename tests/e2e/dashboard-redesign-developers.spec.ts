import { expect, test, type Page, type Route } from '@playwright/test';
import type {
  AppEarningsView,
  OAuthAppView,
  WebhookDeliveryView,
} from '../../packages/contracts/src';
import {
  endpoint,
  ID,
  key,
  NOW,
  ok,
  overview,
  refuse,
  row,
  signedIn,
  stub,
  type Api,
  type Info,
} from './developer-stubs';
import { allowClipboard, expectAccessible, fitsViewport } from './helpers';
import { redesignOn } from './redesign-preview';

// The redesigned Developers (batch 4, approved 24 Dec 2026). The developer routes are answered by
// the test in the server's shapes (developer-stubs.ts); the real ones are proven in the
// integration tests. No money moves here.

test.slow();

const DEVELOPERS = '/dashboard/developers';
const CLIENT = 'app_abcdefghijklmnopqrstuvwx';
const main = (page: Page) => page.locator('main.dr');

async function open(page: Page, info: Info, api: Api, path = '') {
  await stub(page, api);
  await signedIn(page, info);
  await redesignOn(page);
  await page.goto(`${DEVELOPERS}${path}`);
}

function app(over: Partial<OAuthAppView> = {}): OAuthAppView {
  return {
    clientId: CLIENT,
    name: 'Example Books',
    logoUploadId: null,
    kind: 'server',
    website: 'https://books.example.com',
    privacyUrl: 'https://books.example.com/privacy',
    redirectUris: ['https://books.example.com/oauth/tipme'],
    returnUrls: [],
    scopes: ['pages:read', 'tips:read'],
    description: '',
    reviewState: 'draft',
    reviewNote: null,
    reviewSentAt: null,
    reviewReason: null,
    reviewedAt: null,
    suspendedAt: null,
    pendingRevision: null,
    rejectedRevision: null,
    secretLast4: 'abcd',
    secretMadeAt: NOW,
    previousSecretUntil: null,
    webhooks: { test: null, live: null },
    connections: { live: 0, test: 2 },
    createdAt: NOW,
    ...over,
  };
}

test('Start shows the step they are on, and leads to a test key @mobile', async ({
  page,
}, info) => {
  await open(page, info, { overview: overview({}, true, false) });
  const at = main(page);
  await expect(
    at.getByRole('heading', { level: 1, name: 'Developers' }),
  ).toBeVisible();
  await expect(at.locator('[aria-current="step"]')).toContainText(
    'Make a test key',
  );
  // Apps has no tab while it is closed.
  await expect(at.getByRole('link', { name: 'Apps' })).toHaveCount(0);
  await expectAccessible(page);
  await fitsViewport(page);
  await at.getByRole('link', { name: 'Make a key' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Make a test key' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/keys$/);
});

test('Developers that isn’t open says so', async ({ page }, info) => {
  await open(page, info, { overview: 404 });
  await expect(
    main(page).getByText('Developer tools aren’t open yet'),
  ).toBeVisible();
});

test('a test key is made, shown once, and held open until it is copied @mobile', async ({
  page,
}, info) => {
  const secret = `tm_test_sk_${'k'.repeat(32)}`;
  const bodies: unknown[] = [];
  const api: Api = {
    keys: [],
    on: {
      'POST /keys': (route, body) => {
        bodies.push(body);
        api.keys = [key(1, { name: 'Website' })];
        return ok(route, { ...key(1, { name: 'Website' }), key: secret }, 201);
      },
    },
  };
  await open(page, info, api, '/keys');
  await main(page).getByRole('button', { name: 'Make a test key' }).click();
  const sheet = page.getByRole('dialog', { name: 'Make a test key' });
  await sheet.getByRole('button', { name: 'Make the key' }).click();
  await expect(sheet.getByText('Give it a name.')).toBeVisible();
  expect(bodies).toHaveLength(0);
  await sheet.getByLabel('Name', { exact: true }).fill('Website');
  await sheet.getByRole('button', { name: 'Make the key' }).click();
  const once = page.getByTestId('dr-once');
  await expect(once.getByTestId('dr-once-value')).toHaveText(secret);
  await expectAccessible(page);
  expect(bodies).toEqual([
    expect.objectContaining({ mode: 'test', kind: 'secret', name: 'Website' }),
  ]);
  // Escape asks first: the key can't be read again.
  await page.keyboard.press('Escape');
  await expect(once.getByRole('alert')).toContainText('Close without copying?');
  await once.getByRole('button', { name: 'Keep it open' }).click();
  await allowClipboard(page);
  await once.getByRole('button', { name: 'Copy key' }).click();
  await once.getByRole('button', { name: 'I’ve saved it' }).click();
  await expect(once).toBeHidden();
  await expect(
    main(page).getByRole('button', { name: /^Website/ }),
  ).toBeVisible();
});

test('a live key waits for the emailed code, and a wrong one is said there', async ({
  page,
}, info) => {
  const codes: unknown[] = [];
  const api: Api = {
    keys: [],
    on: {
      'POST /keys': (route, body) => {
        const { emailCode } = body as { emailCode?: string };
        codes.push(emailCode);
        return emailCode === '123456'
          ? ok(
              route,
              {
                ...key(2, { mode: 'live', name: 'Shop' }),
                key: `tm_live_sk_${'v'.repeat(32)}`,
              },
              201,
            )
          : refuse(route, 400, { code: 'CODE_INVALID', message: 'No' });
      },
    },
  };
  await open(page, info, api, '/keys');
  await main(page)
    .getByRole('group', { name: 'Test or live' })
    .getByRole('button', { name: 'Live' })
    .click();
  await main(page).getByRole('button', { name: 'Make a live key' }).click();
  const sheet = page.getByRole('dialog', { name: 'Make a live key' });
  await sheet.getByLabel('Name', { exact: true }).fill('Shop');
  await sheet.getByRole('button', { name: 'Make the key' }).click();
  const code = page.getByRole('dialog', { name: 'Check your email' });
  expect(api.seen).toContain('POST /keys/code');
  await code.getByLabel('The 6-digit code').fill('111111');
  await code.getByRole('button', { name: 'Make the key' }).click();
  await expect(code.getByText('That code isn’t right.')).toBeVisible();
  await code.getByLabel('The 6-digit code').fill('123456');
  await code.getByRole('button', { name: 'Make the key' }).click();
  await expect(page.getByTestId('dr-once-value')).toContainText('tm_live_sk_');
  expect(codes).toEqual(['111111', '123456']);
});

test('a key is turned off only after a yes', async ({ page }, info) => {
  const api: Api = {
    keys: [key(1)],
    on: {
      [`DELETE /keys/${ID('key', 1)}`]: (route) => {
        api.keys = [key(1, { status: 'revoked', revokedAt: NOW })];
        return ok(route, api.keys[0]);
      },
    },
  };
  await open(page, info, api, '/keys');
  await main(page)
    .getByRole('button', { name: /^Shop server 1/ })
    .click();
  await page.getByRole('button', { name: 'Turn it off' }).click();
  const ask = page.getByRole('dialog', { name: 'Turn this key off?' });
  expect(api.seen!.filter((call) => call.startsWith('DELETE'))).toEqual([]);
  await ask.getByRole('button', { name: 'Turn it off' }).click();
  await expect(main(page).getByText('No test keys yet')).toBeVisible();
  await expect(main(page).getByText('1 key turned off')).toBeVisible();
});

const delivery = (
  over: Partial<WebhookDeliveryView> = {},
): WebhookDeliveryView => ({
  id: ID('whd', 1),
  eventId: ID('evt', 1),
  eventType: 'tip.paid',
  status: 'failed',
  attempts: 9,
  lastAttemptAt: NOW,
  lastStatusCode: 500,
  lastError: null,
  lastResponse: 'database is locked',
  nextAttemptAt: null,
  createdAt: NOW,
  ...over,
});

test('a live webhook is added and given a new secret with the emailed code', async ({
  page,
}, info) => {
  const id = ID('we', 1);
  const live = endpoint(1, { mode: 'live' });
  const bodies: unknown[] = [];
  const made = (route: Parameters<typeof ok>[0], body: unknown) => {
    bodies.push(body);
    api.endpoints = [live];
    return ok(route, { ...live, secret: 'tm_whsec_dddddddddddddddddddd' });
  };
  const api: Api = {
    endpoints: [],
    on: {
      'POST /webhook-endpoints': made,
      [`POST /webhook-endpoints/${id}/roll-secret`]: made,
    },
  };
  await open(page, info, api, '/webhooks');
  await main(page)
    .getByRole('group', { name: 'Test or live' })
    .getByRole('button', { name: 'Live' })
    .click();
  await main(page).getByRole('button', { name: 'Add a webhook' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a live webhook' });
  await sheet.getByLabel('Address').fill('https://shop.example.com/hooks/1');
  await sheet.getByRole('button', { name: 'Add it' }).click();
  const code = page.getByRole('dialog', { name: 'Check your email' });
  await code.getByLabel('The 6-digit code').fill('123456');
  await code.getByRole('button', { name: 'Add it' }).click();
  const once = page.getByTestId('dr-once');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await once.getByRole('button', { name: 'Copy secret' }).click();
  await once.getByRole('button', { name: 'I’ve saved it' }).click();
  await main(page)
    .getByRole('link', { name: /shop\.example\.com/ })
    .click();
  await main(page)
    .getByRole('button', { name: /^Signing secret/ })
    .click();
  await page.getByRole('button', { name: 'Make a new one' }).click();
  await code.getByLabel('The 6-digit code').fill('654321');
  await code.getByRole('button', { name: 'Make a new one' }).click();
  await expect(once).toBeVisible();
  expect(bodies).toEqual([
    expect.objectContaining({ mode: 'live', emailCode: '123456' }),
    { emailCode: '654321' },
  ]);
});

test('a webhook switched off by a recovery says so, and can be turned on @mobile', async ({
  page,
}, info) => {
  const off = endpoint(1, {
    enabled: false,
    disabledReason: 'recovered',
    disabledAt: NOW,
  });
  const patches: unknown[] = [];
  const api: Api = {
    endpoints: [off],
    on: {
      [`PATCH /webhook-endpoints/${ID('we', 1)}`]: (route, body) => {
        patches.push(body);
        api.endpoints = [endpoint(1)];
        return ok(route, endpoint(1));
      },
    },
  };
  await open(page, info, api, '/webhooks');
  await expect(main(page).getByText('Turned off by TipMe')).toBeVisible();
  await main(page)
    .getByRole('link', { name: /shop\.example\.com/ })
    .click();
  const why = main(page).getByText(
    'TipMe turned this off when your account was recovered.',
  );
  await expect(why).toBeVisible();
  await expect(
    main(page).getByText(
      'Check the address is yours before you turn it on again.',
    ),
  ).toBeVisible();
  await expectAccessible(page);
  expect(await fitsViewport(page)).toBe(true);
  await main(page).getByRole('switch', { name: 'On' }).click();
  await expect(why).toHaveCount(0);
  expect(patches).toEqual([{ enabled: true }]);
});

test('a webhook is added, and one that failed is sent again @mobile', async ({
  page,
}, info) => {
  const id = ID('we', 1);
  const api: Api = {
    endpoints: [],
    on: {
      'POST /webhook-endpoints': (route) => {
        api.endpoints = [endpoint(1)];
        return ok(
          route,
          { ...endpoint(1), secret: 'tm_whsec_dddddddddddddddddddd' },
          201,
        );
      },
      [`GET /webhook-endpoints/${id}/deliveries`]: (route) =>
        ok(route, [delivery()]),
      [`POST /webhook-endpoints/${id}/deliveries/${ID('whd', 1)}/resend`]: (
        route,
      ) => ok(route, delivery({ status: 'pending' })),
    },
  };
  await open(page, info, api, '/webhooks');
  await main(page).getByRole('button', { name: 'Add a webhook' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add a test webhook' });
  await sheet.getByRole('button', { name: 'Add it' }).click();
  await expect(
    sheet.getByText('Type the address on your server.'),
  ).toBeVisible();
  await sheet.getByLabel('Address').fill('https://shop.example.com/hooks/1');
  await sheet.getByRole('button', { name: 'Add it' }).click();
  const once = page.getByTestId('dr-once');
  await allowClipboard(page);
  await once.getByRole('button', { name: 'Copy secret' }).click();
  await once.getByRole('button', { name: 'I’ve saved it' }).click();
  await main(page)
    .getByRole('link', { name: /shop\.example\.com/ })
    .click();
  await main(page)
    .getByRole('button', { name: /tip\.paid/ })
    .click();
  const sent = page.getByRole('dialog', { name: 'tip.paid' });
  await expect(sent).toContainText('9 of 9');
  await expectAccessible(page);
  await sent.getByRole('button', { name: 'Send it again' }).click();
  await expect(sent).toBeHidden();
  expect(api.seen).toContain(
    `POST /webhook-endpoints/${id}/deliveries/${ID('whd', 1)}/resend`,
  );
});

test('the log filters by answer, and says when a request id is wrong @mobile', async ({
  page,
}, info) => {
  const api: Api = {
    on: {
      'GET /requests/summary': (route) =>
        ok(route, { calls: 1204, refused: 18, errors: 0 }),
      'GET /requests': (route) =>
        ok(route, {
          requests: route.request().url().includes('status=4xx')
            ? [row(2, 422)]
            : [row(1), row(2, 422)],
          nextCursor: null,
        }),
    },
  };
  await open(page, info, api, '/log');
  const at = main(page);
  await expect(at.getByText('1,204')).toBeVisible();
  await expect(at.locator('tbody tr')).toHaveCount(2);
  await fitsViewport(page);
  await expectAccessible(page);
  await at.getByRole('button', { name: 'Refused' }).click();
  await expect(at.locator('tbody tr')).toHaveCount(1);
  await at.getByLabel('Find a request id').fill('8fk');
  await page.keyboard.press('Enter');
  await expect(
    at.getByText('A request id starts with req_, then 24 letters and numbers.'),
  ).toBeVisible();
});

test('Usage counts against the limits the server gives', async ({
  page,
}, info) => {
  await open(page, info, {}, '/usage');
  await main(page)
    .getByRole('group', { name: 'Test or live' })
    .getByRole('button', { name: 'Live' })
    .click();
  await expect(main(page).getByText('Now, on Free')).toBeVisible();
  await expect(
    main(page)
      .getByText(/^1,284/)
      .first(),
  ).toBeVisible();
  await expectAccessible(page);
});

test('the tip button’s code follows what is chosen', async ({ page }, info) => {
  await open(page, info, {}, '/button');
  const at = main(page);
  await expect(at.locator('.dr-code code')).toContainText('<script');
  await at.getByLabel('Words on it').fill('Buy me lunch');
  await expect(at.locator('.dr-code code')).toContainText('Buy me lunch');
  await expectAccessible(page);
  await at
    .getByRole('group', { name: 'How to add it' })
    .getByRole('button', { name: 'Link' })
    .click();
  await expect(at.getByLabel('Start at, in naira, if you like')).toBeVisible();
});

test('an app whose secret a recovery stopped says there is none', async ({
  page,
}, info) => {
  const api: Api = {
    overview: overview({}, true, true),
    on: {
      [`GET /apps/${CLIENT}`]: (route) =>
        ok(route, app({ secretLast4: null, secretMadeAt: null })),
    },
  };
  await open(page, info, api, `/apps/${CLIENT}?tab=credentials`);
  await expect(
    main(page).getByRole('button', {
      name: /^Client secret\s*None\. Make one\./,
    }),
  ).toBeEnabled();
  await expectAccessible(page);
});

test('an app is sent for review only with a note', async ({ page }, info) => {
  const api: Api = {
    overview: overview({}, true, true),
    on: {
      [`GET /apps/${CLIENT}`]: (route) => ok(route, app()),
      [`POST /apps/${CLIENT}/review`]: (route) =>
        ok(route, app({ reviewState: 'under', reviewSentAt: NOW })),
    },
  };
  await open(page, info, api, `/apps/${CLIENT}?tab=review`);
  const at = main(page);
  await at.getByRole('button', { name: 'Send for review' }).click();
  await expect(at.getByText('Tell us what it does.')).toBeVisible();
  await at.getByLabel('Tell us what it does').fill('It sells books.');
  await at.getByRole('button', { name: 'Send for review' }).click();
  await expect(at.getByText('We’re reviewing Example Books')).toBeVisible();
  await expectAccessible(page);
});

const earnings: AppEarningsView = {
  open: true,
  readyMinor: '3140000',
  waitingMinor: '385000',
  heldMinor: '0',
  balanceMinor: '3525000',
  belowZero: false,
  currency: 'NGN',
  minimumMinor: '200000',
  withdrawalFeeMinor: '5000',
  payout: {
    ready: true,
    setupNeeded: false,
    bank: { name: 'Example Bank', last4: '4821', accountName: 'Ada Obi' },
  },
  latest: [
    {
      tip: ID('tip', 1),
      handle: 'kemi',
      tipMinor: '500000',
      feeMinor: '25000',
      processingMinor: '500',
      netMinor: '24500',
      state: 'ready',
      at: NOW,
      changedAt: null,
    },
  ],
  belowZeroCause: null,
  returned: null,
  held: null,
};

test('app earnings are withdrawn with the PIN, and a try with no clear answer goes again as the same one @mobile', async ({
  page,
}, info) => {
  const tries: { pin?: string; key?: string }[] = [];
  await page.route('**/v1/me/withdrawal-pin', (route) =>
    route.fulfill({
      json: {
        data: {
          required: true,
          set: true,
          locked: false,
          withdrawalsFrom: null,
          triesLeft: 5,
          resetFrom: null,
        },
      },
    }),
  );
  const api: Api = {
    overview: overview({}, true, true),
    on: {
      [`GET /apps/${CLIENT}`]: (route) =>
        ok(route, app({ reviewState: 'reviewed' })),
      [`GET /apps/${CLIENT}/earnings`]: (route) => ok(route, earnings),
      [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route, body) => {
        tries.push({
          pin: (body as { pin?: string }).pin,
          key: route.request().headers()['idempotency-key'],
        });
        if (tries.length === 1)
          return refuse(route, 400, {
            code: 'WITHDRAWAL_PIN_WRONG',
            message: 'No',
            triesLeft: 3,
          });
        if (tries.length === 2)
          return refuse(route, 502, { code: 'INTERNAL_ERROR', message: 'No' });
        return ok(route, {
          payoutId: '0193f000-0000-7000-8000-00000000a1b2',
          reference: 'X2D9Q4AB',
          amountMinor: '3140000',
          feeMinor: '5000',
          arrivesMinor: '3135000',
          bank: { name: 'Example Bank', last4: '4821' },
        });
      },
    },
  };
  await open(page, info, api, `/apps/${CLIENT}?tab=earnings`);
  await main(page)
    .getByRole('button', { name: 'Withdraw', exact: true })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw', exact: true });
  await sheet.getByRole('button', { name: /^All of it/ }).click();
  await expect(sheet).toContainText('₦31,350');
  const go = sheet.getByRole('button', { name: 'Withdraw', exact: true });
  const pin = sheet.getByLabel('Withdrawal PIN');
  await go.click();
  await expect(sheet.getByText('Enter all 4 digits.')).toBeVisible();
  expect(tries).toHaveLength(0);
  await pin.fill('1111');
  await go.click();
  await expect(
    sheet.getByText('That PIN isn’t right. 3 tries left.'),
  ).toBeVisible();
  await expectAccessible(page);
  await pin.fill('4826');
  await go.click();
  await expect(
    sheet.getByText(/^We couldn’t confirm your withdrawal/),
  ).toBeVisible();
  await pin.fill('4826');
  await go.click();
  const sent = page.getByRole('dialog', { name: 'On its way' });
  await expect(sent).toContainText('₦31,350');
  await expect(sent).toContainText('Example Bank ••4821');
  expect(tries.map((one) => one.pin)).toEqual(['1111', '4826', '4826']);
  expect(new Set(tries.map((one) => one.key)).size).toBe(1);
  expect(tries[0]!.key).toBeTruthy();
});

test('app earnings: another amount after a lost answer is never "nothing left", and only a new amount after that is a new withdrawal', async ({
  page,
}, info) => {
  const tries: { amount: string; key?: string }[] = [];
  const answers: ((route: Route) => Promise<void>)[] = [
    (route) => route.abort(),
    (route) => refuse(route, 429, { code: 'RATE_LIMITED', message: 'No' }),
    (route) => refuse(route, 401, { code: 'UNAUTHENTICATED', message: 'No' }),
    (route) =>
      refuse(route, 409, { code: 'IDEMPOTENCY_CONFLICT', message: 'No' }),
  ];
  await page.route('**/v1/me/withdrawal-pin', (route) =>
    route.fulfill({
      json: {
        data: {
          required: false,
          set: false,
          locked: false,
          withdrawalsFrom: null,
          triesLeft: 5,
          resetFrom: null,
        },
      },
    }),
  );
  const api: Api = {
    overview: overview({}, true, true),
    on: {
      [`GET /apps/${CLIENT}`]: (route) =>
        ok(route, app({ reviewState: 'reviewed' })),
      [`GET /apps/${CLIENT}/earnings`]: (route) => ok(route, earnings),
      [`POST /apps/${CLIENT}/earnings/withdrawals`]: (route, body) => {
        tries.push({
          amount: (body as { amountMinor: string }).amountMinor,
          key: route.request().headers()['idempotency-key'],
        });
        const answer = answers[tries.length - 1];
        if (answer) return answer(route);
        return ok(route, {
          payoutId: '0193f000-0000-7000-8000-00000000a1b2',
          reference: 'X2D9Q4AB',
          amountMinor: '600000',
          feeMinor: '5000',
          arrivesMinor: '595000',
          bank: { name: 'Example Bank', last4: '4821' },
        });
      },
    },
  };
  await open(page, info, api, `/apps/${CLIENT}?tab=earnings`);
  await main(page)
    .getByRole('button', { name: 'Withdraw', exact: true })
    .click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw', exact: true });
  const amount = sheet.getByLabel('Amount to withdraw, in naira');
  const go = sheet.getByRole('button', { name: 'Withdraw', exact: true });
  await amount.fill('5000');
  for (let n = 1; n <= 3; n++) {
    await go.click();
    await expect.poll(() => tries.length).toBe(n);
    await expect(go).toHaveAttribute('aria-busy', 'false');
    await expect(sheet).toContainText('We couldn’t confirm your withdrawal');
  }
  await amount.fill('6000');
  await go.click();
  await expect(sheet).toContainText(
    'This withdrawal may already be on its way. Check your balance before asking again.',
  );
  await expect(sheet).not.toContainText('Nothing left');
  expect(new Set(tries.map((one) => one.key)).size).toBe(1);
  // Told, they choose an amount again: that is a new withdrawal.
  await amount.fill('6,00');
  await amount.fill('6000');
  await go.click();
  await expect(page.getByRole('dialog', { name: 'On its way' })).toBeVisible();
  expect(tries.map((one) => one.amount)).toEqual([
    '500000',
    '500000',
    '500000',
    '600000',
    '600000',
  ]);
  expect(tries[4]!.key).not.toBe(tries[0]!.key);
});
