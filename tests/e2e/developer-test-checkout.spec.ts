import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers';
import { sql, withDatabase } from './ops-helpers';
import { API_ORIGIN } from './stack';

// Public API test mode (step 2): a developer's test checkout opens TipMe's pretend pay page, where
// "Pay (test)" or "Fail (test)" decides it and a link goes back to the developer's site with the
// checkout's id. Test tables only: no real money, no payment partner, no mock provider.

const RETURN = 'https://shop.example.com/done';

/** A test checkout for @ada made through the test mode operations (as POST /v1/checkouts does). */
async function testCheckout(ageMs = 0): Promise<string> {
  await sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('developer_test_mode', true, 'staff', now(), 'e2e: test checkouts')
     ON CONFLICT (key) DO UPDATE SET enabled = true`,
  );
  const id = await withDatabase(async (db, ops) => {
    const [ada] = await sql<{ user_id: string }>(
      `SELECT user_id FROM profiles WHERE handle_lower = 'ada'`,
    );
    const { key } = await ops.createApiKey(db, {
      userId: ada!.user_id,
      name: 'e2e',
      mode: 'test',
      kind: 'secret',
      scopes: ['checkouts:write'],
      returnUrls: [RETURN],
    });
    const apiKey = await ops.findApiKeyByHash(db, ops.hashApiKey(key));
    const page = await ops.testCheckoutPage(db, ada!.user_id, 'ada');
    const checkout = await ops.createTestCheckout(db, {
      userId: ada!.user_id,
      keyUuid: apiKey.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'A private note',
      returnUrl: RETURN,
      metadata: {},
      now: new Date(Date.now() - ageMs),
    });
    return checkout.publicId as string;
  });
  // The API keeps switches for up to 15 seconds: wait until it answers for this checkout, or a
  // page opened sooner says it doesn't exist. Every 2 s keeps well under its 30-a-minute limit.
  await expect
    .poll(
      async () => (await fetch(`${API_ORIGIN}/v1/test-checkouts/${id}`)).status,
      { timeout: 40_000, intervals: [2000] },
    )
    .toBe(200);
  return id;
}

const main = (page: Page) => page.getByRole('main');

test('Pay (test) pays the test checkout and links back with its id', async ({
  page,
}) => {
  const id = await testCheckout();
  await page.goto(`/test-checkout/${id}`);
  await expect(
    main(page).getByText('Test payment page · no real money'),
  ).toBeVisible();
  await expect(main(page).getByText(/To Ada Okafor, via TipMe/)).toBeVisible();
  await expect(main(page).getByText('A private note')).toHaveCount(0);
  await expectAccessible(page);
  await main(page)
    .getByRole('button', { name: /Pay \(test\)/ })
    .click();
  await expect(main(page).getByText('Test payment made')).toBeVisible();
  const back = main(page).getByRole('link', {
    name: 'Back to shop.example.com',
  });
  await expect(back).toHaveAttribute('href', `${RETURN}?checkout_id=${id}`);
  await expect(
    main(page).getByRole('button', { name: /Pay \(test\)/ }),
  ).toHaveCount(0);
  await expectAccessible(page);
});

test('Fail (test) fails it; an expired one can no longer be paid', async ({
  page,
}) => {
  const id = await testCheckout();
  await page.goto(`/test-checkout/${id}`);
  await main(page)
    .getByRole('button', { name: /Fail \(test\)/ })
    .click();
  await expect(main(page).getByText('Test payment failed')).toBeVisible();

  const old = await testCheckout(61 * 60 * 1000);
  await page.goto(`/test-checkout/${old}`);
  await expect(
    main(page).getByText('This test payment has expired'),
  ).toBeVisible();
  await expect(
    main(page).getByRole('button', { name: /Pay \(test\)/ }),
  ).toHaveCount(0);
});

test('an unknown test checkout says so', async ({ page }) => {
  await page.goto('/test-checkout/chk_000000000000000000000000');
  await expect(
    main(page).getByText('This test payment doesn’t exist.'),
  ).toBeVisible();
});
