import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  apiFetch,
  rateLimitWaitMs,
  readWorthRetrying,
} from '../src/lib/session-client.ts';
import { readPanel } from '../src/lib/panel-read.ts';
import { nextPanelState } from '../src/components/dashboard/panel-state.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answers(...replies) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, at: Date.now() });
    const [status, body, headers] =
      replies[Math.min(calls.length, replies.length) - 1];
    return new Response(body === null ? 'no json' : JSON.stringify(body), {
      status,
      ...(headers ? { headers } : {}),
    });
  };
  return calls;
}
// The API's refusal, with the wait it asks for (0 s here, so the tests stay quick).
const refused = (wait = '0') => [
  429,
  { error: { code: 'RATE_LIMITED' } },
  wait === null ? undefined : { 'retry-after': wait },
];
const busy = [503, { error: { code: 'DEPENDENCY_UNAVAILABLE' } }];

test('a read answered 503 is tried once more, quietly', async () => {
  const calls = answers(busy, [200, { data: { n: 1 } }]);
  const result = await apiFetch('/v1/me/dashboard');
  assert.deepEqual(result, { ok: true, status: 200, data: { n: 1 } });
  assert.equal(calls.length, 2);
});

test('the edge’s bare 503 counts too', async () => {
  const calls = answers([503, null], [200, { data: 1 }]);
  assert.equal((await apiFetch('/v1/me/activity')).ok, true);
  assert.equal(calls.length, 2);
});

test('only once: a second 503 is the answer', async () => {
  const calls = answers(busy);
  const result = await apiFetch('/v1/me/dashboard');
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(calls.length, 2);
});

test('a write is never repeated', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const calls = answers(busy);
    const result = await apiFetch('/v1/me/withdrawals', { method, body: {} });
    assert.equal(result.status, 503);
    assert.equal(calls.length, 1, method);
  }
});

test('other failures are not retried', async () => {
  for (const reply of [
    [500, { error: { code: 'INTERNAL_ERROR' } }],
    [404, { error: { code: 'NOT_FOUND' } }],
    [503, { error: { code: 'PAYOUT_PROVIDER_UNAVAILABLE' } }],
    [503, { error: { code: 'PROVIDER_OUTCOME_UNKNOWN' } }],
  ]) {
    const calls = answers(reply);
    await apiFetch('/v1/me/dashboard');
    assert.equal(calls.length, 1, JSON.stringify(reply));
  }
  assert.equal(
    readWorthRetrying('GET', { ok: false, status: 0, code: 'NETWORK' }),
    false,
  );
});

test('a caller’s cancel reaches the request, and ends it as a network failure', async () => {
  let seen;
  globalThis.fetch = (url, init) => {
    seen = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      );
    });
  };
  const cancel = new AbortController();
  const pending = apiFetch('/v1/handles/kemi/availability', {
    signal: cancel.signal,
  });
  cancel.abort();
  assert.deepEqual(await pending, { ok: false, status: 0, code: 'NETWORK' });
  assert.equal(seen.aborted, true);
});

test('a refused publish carries the server’s design check issues', async () => {
  const issues = [
    {
      rule: 'long-word',
      severity: 'error',
      at: { row: '', block: 'blk00001' },
      message: 'A word is too long for a phone',
      fixes: [],
    },
  ];
  answers([
    422,
    { error: { code: 'STUDIO_DESIGN_CHECK_FAILED', reference: 'r', issues } },
  ]);
  const result = await apiFetch('/v1/me/studio/publish', {
    method: 'POST',
    body: { rev: 1 },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'STUDIO_DESIGN_CHECK_FAILED');
  assert.deepEqual(result.issues, issues);
});

// A framed cover upload's answer says the frames were used (addendum 28 Nov 2026, A3): the web
// reads `meta.framed` to know whether to send the band again.
test('an answer keeps its meta; one without has none', async () => {
  answers([200, { data: { n: 1 }, meta: { framed: true } }]);
  assert.deepEqual(await apiFetch('/v1/me/cover', { method: 'PUT' }), {
    ok: true,
    status: 200,
    data: { n: 1 },
    meta: { framed: true },
  });
  answers([200, { data: { n: 1 }, meta: 'framed' }]);
  assert.equal(
    'meta' in (await apiFetch('/v1/me/cover', { method: 'PUT' })),
    false,
  );
});

// Brief F (18 Dec 2026): a read refused by a rate limit (429) waits as the API asks, then tries
// once more, so a page loaded during a burst doesn't stay on its load error.
test('a read refused 429 waits, then is tried once more', async () => {
  const calls = answers(refused(), [200, { data: { n: 1 } }]);
  const result = await apiFetch('/v1/me/collect');
  assert.deepEqual(result, { ok: true, status: 200, data: { n: 1 } });
  assert.equal(calls.length, 2);
});

test('the retry waits for Retry-After', async () => {
  const calls = answers(refused('1'), [200, { data: 1 }]);
  assert.equal((await apiFetch('/v1/me/payout-destination')).ok, true);
  assert.equal(calls.length, 2);
  assert.ok(calls[1].at - calls[0].at >= 950, 'waited about a second');
});

test('only once: a second 429 is the answer', async () => {
  const calls = answers(refused());
  const result = await apiFetch('/v1/me/collect');
  assert.equal(result.ok, false);
  assert.equal(result.status, 429);
  assert.equal(result.code, 'RATE_LIMITED');
  assert.equal(calls.length, 2);
});

test('a write refused 429 is never repeated', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const calls = answers(refused());
    const result = await apiFetch('/v1/me/withdrawals', { method, body: {} });
    assert.equal(result.status, 429);
    assert.equal(calls.length, 1, method);
  }
});

test('the wait: Retry-After seconds up to 5 s, at least 250 ms, 2 s when missing; none past 5 s', () => {
  assert.equal(rateLimitWaitMs('1'), 1000);
  assert.equal(rateLimitWaitMs('3'), 3000);
  assert.equal(rateLimitWaitMs('5'), 5000);
  // Past 5 s the minute window can't reopen inside the cap: no retry at all (null).
  assert.equal(rateLimitWaitMs('6'), null);
  assert.equal(rateLimitWaitMs('42'), null);
  assert.equal(rateLimitWaitMs('0'), 250);
  assert.equal(rateLimitWaitMs(null), 2000);
  assert.equal(rateLimitWaitMs(''), 2000);
  assert.equal(rateLimitWaitMs('soon'), 2000);
  assert.equal(rateLimitWaitMs('-3'), 2000);
  assert.equal(
    rateLimitWaitMs(new Date(Date.now() + 60_000).toUTCString()),
    null,
  );
  assert.equal(rateLimitWaitMs(new Date(0).toUTCString()), 250);
});

/**
 * Timers run at once and are recorded; Math.random is fixed. Only for calls with no timeoutMs, so
 * the only timer apiFetch sets is the retry's wait.
 */
function fastTimers(t, random = 0) {
  const waits = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    waits.push(ms);
    setImmediate(fn);
    return 0;
  });
  t.mock.method(Math, 'random', () => random);
  return waits;
}

test('end to end: Retry-After up to 5 s waits that long plus up to 300 ms, then retries', async (t) => {
  for (const [header, low] of [
    ['5', 5000],
    ['1', 1000],
    ['0', 250],
    [null, 2000],
  ]) {
    const waits = fastTimers(t, 0.999);
    const calls = answers(refused(header), [200, { data: 1 }]);
    assert.equal((await apiFetch('/v1/me/collect')).ok, true, String(header));
    assert.equal(calls.length, 2, String(header));
    assert.equal(waits.length, 1, String(header));
    assert.ok(
      waits[0] >= low && waits[0] < low + 300,
      `${header}: ${waits[0]}`,
    );
    t.mock.restoreAll();
  }
});

test('end to end: Retry-After past 5 s answers the first 429 at once, with no wait', async (t) => {
  for (const header of [
    '6',
    '59',
    new Date(Date.now() + 60_000).toUTCString(),
  ]) {
    const waits = fastTimers(t);
    const calls = answers(refused(header), [200, { data: 1 }]);
    const result = await apiFetch('/v1/me/collect');
    assert.equal(result.status, 429, header);
    assert.equal(calls.length, 1, header);
    assert.deepEqual(waits, [], header);
    t.mock.restoreAll();
  }
});

test('only a rate limit 429 is retried: RATE_LIMITED or no body', async () => {
  let calls = answers(
    [429, { error: { code: 'LIVE_LIMIT' } }, { 'retry-after': '0' }],
    [200, { data: 1 }],
  );
  assert.equal((await apiFetch('/v1/me/collect')).status, 429);
  assert.equal(calls.length, 1);
  calls = answers([429, null, { 'retry-after': '0' }], [200, { data: 1 }]);
  assert.equal((await apiFetch('/v1/me/collect')).ok, true);
  assert.equal(calls.length, 2);
});

test('a 429 then a 503 sends no third request', async () => {
  const calls = answers(refused(), busy, [200, { data: 1 }]);
  const result = await apiFetch('/v1/me/collect');
  assert.equal(result.status, 503);
  assert.equal(calls.length, 2);
});

test('HEAD is never retried', async () => {
  for (const reply of [refused(), busy]) {
    const calls = answers(reply, [200, { data: 1 }]);
    await apiFetch('/v1/me/collect', { method: 'HEAD' });
    assert.equal(calls.length, 1);
  }
});

test('a cancel during the wait ends the read at once, with no second fetch', async () => {
  const calls = answers(refused('1'), [200, { data: 1 }]);
  const cancel = new AbortController();
  const started = Date.now();
  const pending = apiFetch('/v1/me/collect', { signal: cancel.signal });
  setTimeout(() => cancel.abort(), 50);
  assert.deepEqual(await pending, { ok: false, status: 0, code: 'NETWORK' });
  assert.ok(Date.now() - started < 600, 'did not sit out the wait');
  assert.equal(calls.length, 1);
});

test('a read with a time limit never retries past it, and the retry gets only the time left', async () => {
  // 1.5 s limit, a 1 s wait: less than wait + 1 s is left, so the first 429 is the answer.
  let calls = answers(refused('1'), [200, { data: 1 }]);
  assert.equal(
    (await apiFetch('/v1/me/collect', { timeoutMs: 1500 })).status,
    429,
  );
  assert.equal(calls.length, 1);
  // The 503 retry keeps to the same limit.
  calls = answers(busy, [200, { data: 1 }]);
  assert.equal(
    (await apiFetch('/v1/me/collect', { timeoutMs: 1000 })).status,
    503,
  );
  assert.equal(calls.length, 1);
  // Room to spare: the retry runs, and is cut off by what is left of the limit, not a fresh one.
  let second = 0;
  globalThis.fetch = async (url, init) => {
    second += 1;
    if (second === 1)
      return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), {
        status: 429,
        headers: { 'retry-after': '0' },
      });
    return new Promise((_resolve, reject) =>
      init.signal.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      ),
    );
  };
  const started = Date.now();
  const result = await apiFetch('/v1/me/collect', { timeoutMs: 2000 });
  const took = Date.now() - started;
  assert.deepEqual(result, { ok: false, status: 0, code: 'NETWORK' });
  assert.equal(second, 2);
  assert.ok(took >= 1900 && took < 2600, `took ${took} ms`);
});

test('a panel showing data keeps it when its refresh is refused twice', async () => {
  const at = new Date(1);
  answers([200, { data: { balance: '5000' } }]);
  const loaded = nextPanelState(
    { data: null, error: null, updatedAt: null },
    await readPanel('/v1/me/collect'),
    at,
  );
  const calls = answers(refused());
  const failed = nextPanelState(
    loaded,
    await readPanel('/v1/me/collect'),
    new Date(2),
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(failed, {
    data: { balance: '5000' },
    error: 'refresh',
    updatedAt: at,
  });
  // A page with nothing yet still shows its load error.
  answers(refused());
  assert.deepEqual(
    nextPanelState(
      { data: null, error: null, updatedAt: null },
      await readPanel('/v1/me/collect'),
      at,
    ),
    { data: null, error: 'load', updatedAt: null },
  );
});
