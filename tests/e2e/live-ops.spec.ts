import { expect, test, type Page } from '@playwright/test';
import { signUpRecipient } from './helpers';
import {
  advance,
  liveTimeline,
  pauseClock,
  readsSettled,
  recordLive,
} from './live-clock';
import {
  enrolOwner,
  mismatchedTip,
  secondOwner,
  sql,
  takeGrantedOwners,
} from './ops-helpers';

// Live updates for the admin area (docs/superpowers/specs/2026-11-26-live-updates-rest-addendum.md
// §3.1, §3.4): the staff stream re-reads approvals and issues on a signal, a connected screen makes
// no timed requests, and a stream that can't connect falls back to a 30 s ± 3 s poll. 5 s is well
// under that fallback, so passing within it means the stream did it.
const LIVE_BOUND_MS = 5000;
const REASON = 'Checked with the person on a call today';

// Every pending request mails everyone who could decide it, so each test's owners go when it ends
// (as in ops-staff.spec.ts): exactly the addresses it granted.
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

const ISSUES_READ = /\/v1\/ops\/issues\?/;

/**
 * Times (ms, real clock) of the issues list reads (`/v1/ops/issues?…`) from now on, as the browser
 * sends them. Not the page's resource timing list: it keeps 250 entries by default, and with a full
 * inbox the rows' link prefetches fill it (even a 10,000-entry list) within seconds, so a later read
 * went unrecorded (CI shard 8 on #530, 17 Dec 2026).
 */
const recordIssueReads = (page: Page) => {
  const reads: number[] = [];
  page.on('request', (request) => {
    if (ISSUES_READ.test(request.url())) reads.push(Date.now());
  });
  return async () => ({ reads: [...reads] });
};

const markNoReload = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __noReload: number }).__noReload = 1;
  });
const noReload = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __noReload?: number }).__noReload,
  );

test('a second approver sees a new request without reloading', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const recipient = await browser.newContext();
  const { handle } = await signUpRecipient(await recipient.newPage(), testInfo);
  await recipient.close();
  await enrolOwner(page, testInfo);
  const other = await secondOwner(browser, testInfo);
  await other.page.goto('/ops/approvals');
  await expect(other.page.locator('[data-live="connected"]')).toBeAttached({
    timeout: 15_000,
  });
  await expect(
    other.page.getByRole('heading', { name: 'Waiting', exact: true }),
  ).toBeVisible();
  await markNoReload(other.page);

  await page.goto(`/ops/pages?handle=${handle}`);
  await page.getByRole('button', { name: 'Set this page’s fee…' }).click();
  await page.getByLabel('New TipMe fee (%)').fill('4');
  await page
    .locator('form')
    .filter({ has: page.getByLabel('New TipMe fee (%)') })
    .getByLabel('Reason')
    .fill(REASON);
  await page.getByRole('button', { name: 'Set this page’s fee' }).click();
  await expect(
    page.getByText('Waiting for a second person', { exact: true }),
  ).toBeVisible();

  const card = other.page
    .getByRole('article')
    .filter({ hasText: `@${handle}` });
  await expect(card.getByRole('button', { name: 'Approve…' })).toBeVisible({
    timeout: LIVE_BOUND_MS,
  });
  expect(await noReload(other.page)).toBe(1);
  // The menu's count read again on the same signal: it counts what this person could decide,
  // which other workers' requests may add to, so it matches the list rather than a fixed number.
  const link = other.page
    .getByRole('navigation', { name: 'Admin' })
    .getByRole('link', { name: /^Approvals/ });
  await expect(async () => {
    const decidable = await other.page
      .getByRole('button', { name: 'Approve…' })
      .count();
    expect(decidable).toBeGreaterThanOrEqual(1);
    await expect(link).toHaveAccessibleName(
      `Approvals (${decidable} waiting for you)`,
      { timeout: 500 },
    );
  }).toPass({ timeout: LIVE_BOUND_MS });
  expect(await noReload(other.page)).toBe(1);
  await other.context.close();
});

// Timers on the page's fake clock (live-clock.ts), with one test on the real clock as the witness
// that the real fallback timer still fires: the refused-stream test, cut to its first tick. That one
// was chosen (over the connected test) because it is the timer that fires: a real 30 s ± 3 s tick
// can't be shown by a moved clock, while the fake-clock copy below proves the moved clock drives
// that same timer, so the connected test's "no tick" on the moved clock is not blind to it.

test('issues make no timed requests while connected', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await recordLive(page, ISSUES_READ);
  await enrolOwner(page, testInfo);
  await page.goto('/ops/issues');
  await expect(page.locator('[data-live="connected"]')).toBeAttached({
    timeout: 15_000,
  });
  await expect(page.getByRole('heading', { name: 'Issues' })).toBeVisible();
  await readsSettled(page);
  // 65 s of page time with the server's heartbeat every 20 s, as in life: two ticks of the 30 s
  // ± 3 s fallback poll, were one running.
  await pauseClock(page);
  await advance(page, 65_000, { heartbeats: true });
  await expect(page.locator('[data-live="connected"]')).toBeAttached();

  const { reads, live } = await liveTimeline(page);
  const ready = live.filter((m) => m.type === 'ready').map((m) => m.at);
  const signals = live
    .filter((m) => m.type === 'ops.issues.changed')
    .map((m) => m.at);
  expect(ready.length).toBeGreaterThanOrEqual(1);
  // Beyond the first read, a read must follow a signal (another worker's issue) within its
  // debounce, or be a ready's resync (at most one per ready): none comes from a timer.
  const [, ...rest] = reads;
  const others = rest.filter(
    (at) => !signals.some((s) => at >= s - 50 && at - s < 2000),
  );
  const afterReady = others.filter((at) =>
    ready.some((r) => at >= r - 50 && at - r < 1000),
  );
  const timed = others.filter((at) => !afterReady.includes(at));
  expect(afterReady.length).toBeLessThanOrEqual(ready.length);
  expect(timed).toEqual([]);
});

test('issues fall back to 30 s when the stream is refused (page clock)', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  // The clock flows as usual until paused, so the refused connects and their backoff run as in life.
  await page.clock.install();
  await recordLive(page, ISSUES_READ);
  await enrolOwner(page, testInfo);
  await page.route('**/v1/ops/events', (route) => route.abort());
  await page.goto('/ops/issues');
  await expect(page.getByRole('heading', { name: 'Issues' })).toBeVisible();
  await expect(page.locator('[data-live="polling"]')).toBeAttached({
    timeout: 15_000,
  });
  await readsSettled(page);
  expect((await liveTimeline(page)).reads).toHaveLength(1);
  await pauseClock(page);
  await advance(page, 70_000);
  await expect(page.locator('[data-live="polling"]')).toBeAttached();

  const { reads } = await liveTimeline(page);
  const after = reads.slice(1);
  expect(after.length).toBeGreaterThanOrEqual(2);
  expect(after.length).toBeLessThanOrEqual(3);
  for (let i = 1; i < reads.length; i += 1) {
    const [earlier, later] = [reads[i - 1], reads[i]];
    if (earlier === undefined || later === undefined)
      throw new Error(`no read at index ${i - 1} or ${i}`);
    expect(later - earlier).toBeGreaterThanOrEqual(27_000);
  }
});

test('issues fall back to 30 s when the stream is refused, on the real clock', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await enrolOwner(page, testInfo);
  await page.route('**/v1/ops/events', (route) => route.abort());
  const timeline = recordIssueReads(page);
  await page.goto('/ops/issues');
  await expect(page.getByRole('heading', { name: 'Issues' })).toBeVisible();
  await expect.poll(async () => (await timeline()).reads.length).toBe(1);
  // The witness: the first real fallback tick, 30 s ± 3 s after polling began (three refused
  // connects with backoff, a few seconds after the load's read). Nothing moves the clock here.
  await expect
    .poll(async () => (await timeline()).reads.length, {
      timeout: 50_000,
      intervals: [500],
    })
    .toBeGreaterThanOrEqual(2);
  await expect(page.locator('[data-live="polling"]')).toBeAttached();

  const { reads } = await timeline();
  expect(reads).toHaveLength(2);
  const gap = reads[1]! - reads[0]!;
  expect(gap).toBeGreaterThanOrEqual(27_000);
  expect(gap).toBeLessThanOrEqual(45_000);
});

test('a new issue appears without reloading', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  const recipient = await browser.newContext();
  const { handle } = await signUpRecipient(await recipient.newPage(), testInfo);
  await recipient.close();
  await enrolOwner(page, testInfo);
  await page.goto('/ops/issues');
  await expect(page.locator('[data-live="connected"]')).toBeAttached({
    timeout: 15_000,
  });
  await expect(page.getByRole('heading', { name: 'Issues' })).toBeVisible();
  await markNoReload(page);

  const issueId = await mismatchedTip(request, handle);
  await expect(page.locator(`a[href="/ops/issues/${issueId}"]`)).toBeVisible({
    timeout: LIVE_BOUND_MS,
  });
  expect(await noReload(page)).toBe(1);
});
