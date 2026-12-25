import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  answerWords,
  checkoutCall,
  devMode,
  lowerWhen,
  EVENTS,
  firstCall,
  limitRows,
  liveMeters,
  devTabs,
  reviewStep,
  REVIEW_TAG,
  SCOPES,
  testMeters,
  toldAbout,
} from '../src/lib/redesign-developers.ts';

// The redesigned Developers' words and rules (batch 4, approved 24 Dec 2026).

test('a mode that is closed is never the one shown', () => {
  assert.equal(devMode('live', { test: true, live: true }), 'live');
  assert.equal(devMode('live', { test: true, live: false }), 'test');
  assert.equal(devMode('test', { test: false, live: true }), 'live');
});

test('Apps has a tab only while apps are open, or while on it', () => {
  const ids = (apps, on) => devTabs(apps, on).map((tab) => tab.id);
  assert.deepEqual(ids(true, 'start'), [
    'start',
    'keys',
    'hooks',
    'log',
    'usage',
    'apps',
    'button',
  ]);
  assert.ok(!ids(false, 'start').includes('apps'));
  assert.ok(ids(false, 'apps').includes('apps'));
});

test('every permission and event the API has is in words', async () => {
  const { PUBLIC_API_SCOPES, PUBLIC_API_EVENT_TYPES } =
    await import('@tipme/contracts');
  assert.deepEqual(
    SCOPES.map((scope) => scope.id),
    [...PUBLIC_API_SCOPES],
  );
  // The app.* events go to the app itself, never to someone's own webhook.
  assert.deepEqual(
    EVENTS.map((event) => event.id).sort(),
    PUBLIC_API_EVENT_TYPES.filter((id) => !id.startsWith('app.')).sort(),
  );
});

test('the sample calls are ones the API takes', async () => {
  assert.match(firstCall, /open\.usetipme\.xyz\/v1\/me/);
  const call = checkoutCall('adaeze', 200000);
  const body = JSON.parse(call.match(/-d '(.+)'/)[1]);
  assert.deepEqual(body, { page: 'adaeze', amount: '200000', currency: 'NGN' });
  assert.match(call, /Idempotency-Key/);
});

const limits = (over = {}) => ({
  requests_per_minute: 60,
  requests_per_day: 5000,
  open_checkouts: 100,
  checkouts_per_hour: 60,
  failed_payments_per_hour: 10,
  live_secret_keys: 2,
  live_publishable_keys: 2,
  webhook_endpoints: 1,
  oauth_apps: 1,
  ...over,
});
const usage = (over = {}) => ({
  mode: 'live',
  plan: 'free',
  plans: {
    free: limits(),
    pro: limits({ webhook_endpoints: 5 }),
    business_pro: limits(),
  },
  testRequestsPerMinute: 60,
  testWebhookEndpoints: 5,
  thisMinute: { secret: 3, publishable: 9 },
  today: { secret: 4100, publishable: 12 },
  todayResetsAt: '2026-12-25T00:00:00.000Z',
  checkoutsThisHour: 60,
  liveSecretKeys: 1,
  livePublishableKeys: 0,
  webhookEndpoints: 1,
  monthCalls: 90,
  ...over,
});

test('a meter warns past 80%, and says when a full one starts again', () => {
  const by = Object.fromEntries(
    liveMeters(usage()).map((meter) => [meter.label, meter]),
  );
  const day = by['Calls a day from your server'];
  assert.equal(day.tone, 'near');
  assert.equal(day.note, 'Almost full. It starts again at 01:00.');
  const hour = by['Payments started an hour'];
  assert.equal(hour.tone, 'full');
  assert.equal(
    hour.note,
    'Full. New ones are refused until an hour has passed.',
  );
  // Holding all the webhooks a plan allows is not a problem to warn about.
  assert.equal(by['Live webhooks'].note, null);
  assert.equal(by['Calls a minute'].used, 9);
  assert.equal(
    liveMeters(usage({ today: { secret: 5000, publishable: 0 } }))[1].note,
    'Full. New calls are refused until 01:00.',
  );
});

test('a count that couldn’t be read is said, never shown as none', () => {
  const [minute, day] = liveMeters(usage({ thisMinute: null, today: null }));
  assert.equal(minute.used, null);
  assert.equal(minute.tone, '');
  assert.equal(day.used, null);
});

test('test mode counts its own two limits', () => {
  assert.deepEqual(
    testMeters(usage({ mode: 'test', webhookEndpoints: 2 })).map((m) => [
      m.label,
      m.used,
      m.cap,
    ]),
    [
      ['Calls a minute', 9, 60],
      ['Test webhooks', 2, 5],
    ],
  );
});

test('the plan table holds every limit the server has', () => {
  assert.deepEqual(
    limitRows.map(([name]) => name).sort(),
    Object.keys(limits()).sort(),
  );
});

test('what a webhook is told about', () => {
  assert.equal(toldAbout(['*']), 'Everything');
  assert.equal(toldAbout(['tip.paid']), 'A tip arrived');
  assert.equal(toldAbout(['tip.paid', 'tip.refunded']), '2 things');
});

test('a server’s answer in words', () => {
  assert.equal(answerWords({ lastStatusCode: 500, lastError: null }), '500');
  assert.equal(
    answerWords({ lastStatusCode: null, lastError: 'timeout' }),
    'No answer in 10 seconds',
  );
  assert.equal(
    answerWords({ lastStatusCode: null, lastError: null }),
    'Not yet',
  );
});

test('an app’s review step, and its tag', () => {
  const app = (reviewState, over = {}) => ({
    reviewState,
    pendingRevision: null,
    rejectedRevision: null,
    ...over,
  });
  assert.equal(reviewStep(app('draft')), 'draft');
  assert.equal(
    reviewStep(app('reviewed', { pendingRevision: { sentAt: 'x' } })),
    'changed',
  );
  assert.equal(reviewStep(app('reviewed')), 'reviewed');
  for (const step of [
    'draft',
    'under',
    'reviewed',
    'changed',
    'rejected',
    'suspended',
  ])
    assert.ok(REVIEW_TAG[step].words);
});

test('a time in the middle of a sentence has no capital', () => {
  assert.equal(lowerWhen('Today, 14:58'), 'today, 14:58');
  assert.equal(lowerWhen('25 Dec 2026, 18:23'), '25 Dec 2026, 18:23');
});
