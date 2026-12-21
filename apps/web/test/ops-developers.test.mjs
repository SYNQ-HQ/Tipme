import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isBigCut,
  keySearchQuery,
  maskedKey,
  percentOf,
  readKeySearch,
} from '../src/lib/developers/ops-key-search.ts';

// Ops → Developers (public API step 10, boards O1–O4): the key lookup refuses anything shaped like
// a whole key before a request could carry it (decision 4), and the words the pages show.

const WHOLE = `tm_live_sk_${'A'.repeat(43)}abc123`;

test('a whole key, or most of one, is refused wherever it is typed', () => {
  for (const start of ['tm_live_sk_', 'tm_test_pk_', 'key_'])
    for (const text of [WHOLE, ` ${WHOLE} `, `my key ${WHOLE.slice(0, 22)}`])
      assert.equal(readKeySearch(start, text), 'whole_key', `${start} ${text}`);
});

test('a start and last four, or a key id, and nothing else is sent', () => {
  assert.deepEqual(readKeySearch('tm_live_sk_', 'x9Qa'), {
    start: 'tm_live_sk_',
    last4: 'x9Qa',
  });
  assert.equal(readKeySearch('tm_live_sk_', 'x9Q'), 'too_short');
  assert.equal(readKeySearch('tm_live_sk_', 'x9Qa1'), 'too_short');
  const id = 'key_abcdefghijklmnopqrstuvwx';
  assert.deepEqual(readKeySearch('key_', id), { keyId: id });
  assert.deepEqual(readKeySearch('key_', id.slice(4)), { keyId: id });
  assert.equal(readKeySearch('key_', 'key_short'), 'too_short');
  assert.equal(
    keySearchQuery({ start: 'tm_live_sk_', last4: 'x9Qa' }),
    'start=tm_live_sk_&last4=x9Qa',
  );
  assert.equal(keySearchQuery({ keyId: id }), `keyId=${id}`);
});

test('the words: masked keys, error rates and big cuts', () => {
  assert.equal(maskedKey('tm_live_sk_', 'x9Qa'), 'tm_live_sk_••••x9Qa');
  assert.equal(percentOf(420), '4.2%');
  assert.equal(percentOf(0), '0%');
  assert.equal(percentOf(10_000), '100%');
  assert.equal(isBigCut(600, 30), true);
  assert.equal(isBigCut(600, 300), false);
  assert.equal(isBigCut(60, 120), false);
});

// The pills under each Developers head (step 8's Apps, step 10's four): who may read each, Apps only
// while the oauth_apps switch is on, and Overview current on its own page only.
test('the Developers tabs: Overview, Key lookup, Limits, Leak alerts, App fees, then Apps while it is on', async () => {
  const { developersTabs, developersTabCurrent } =
    await import('../src/lib/developers/ops-developers-tabs.ts');
  const labels = (permissions, oauthApps) =>
    developersTabs(permissions, oauthApps).map((tab) => tab.label);
  assert.deepEqual(labels(['developers.view'], false), [
    'Overview',
    'Key lookup',
    'Limits',
    'Leak alerts',
    'App fees',
  ]);
  assert.deepEqual(labels(['developers.manage'], true), [
    'Overview',
    'Key lookup',
    'Limits',
    'Leak alerts',
    'App fees',
    'Apps',
  ]);
  assert.deepEqual(labels(['issues.view'], true), []);
  assert.equal(
    developersTabCurrent('/ops/developers', '/ops/developers'),
    true,
  );
  assert.equal(
    developersTabCurrent('/ops/developers', '/ops/developers/keys'),
    false,
  );
  assert.equal(
    developersTabCurrent('/ops/developers/apps', '/ops/developers/apps/x'),
    true,
  );
});

// Fix round 1: the board's links and counted words.
test('round 1: People link by handle, paused words by count, the newest revoked alert', async () => {
  const { peopleHref, pausedWords, newestRevokedAlert } =
    await import('../src/lib/developers/ops-key-search.ts');
  assert.equal(peopleHref('ada'), '/ops/users?q=ada');
  assert.equal(peopleHref('kemi.studio'), '/ops/users?q=kemi.studio');
  assert.equal(peopleHref(null), '/ops/users');
  assert.equal(pausedWords(1), 'One key is paused for failed payments.');
  assert.equal(pausedWords(3), '3 keys are paused for failed payments.');
  const a = (id, outcome, handledAt = null, mode = 'live') => ({
    id,
    outcome,
    handledAt,
    key: { mode },
  });
  assert.equal(
    newestRevokedAlert([
      a('1', 'kept_test'),
      a('2', 'revoked', '2026-12-20T10:00:00Z'),
      a('3', 'revoked'),
      a('4', 'revoked'),
    ])?.id,
    '3',
  );
  assert.equal(newestRevokedAlert([a('1', 'refused_browser')]), null);
});

test('round 1: a limit change waiting for you says who wants what', async () => {
  const { waitingSay } =
    await import('../src/lib/developers/ops-key-search.ts');
  const w = {
    plan: 'free',
    name: 'requests_per_minute',
    to: 120,
    requestedBy: 's•••@tipme.test',
  };
  assert.deepEqual(waitingSay(w), {
    text: 's•••@tipme.test wants Free calls a minute (live) at 120.',
    highlight: '120',
  });
  assert.equal(
    waitingSay({ ...w, requestedBy: '', to: 1200 }).text,
    'Staff wants Free calls a minute (live) at 1,200.',
  );
});
