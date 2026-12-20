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
test('the Developers tabs: Overview, Key lookup, Limits, Leak alerts, then Apps while it is on', async () => {
  const { developersTabs, developersTabCurrent } =
    await import('../src/lib/developers/ops-developers-tabs.ts');
  const labels = (permissions, oauthApps) =>
    developersTabs(permissions, oauthApps).map((tab) => tab.label);
  assert.deepEqual(labels(['developers.view'], false), [
    'Overview',
    'Key lookup',
    'Limits',
    'Leak alerts',
  ]);
  assert.deepEqual(labels(['developers.manage'], true), [
    'Overview',
    'Key lookup',
    'Limits',
    'Leak alerts',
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
