import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  apiDownload,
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

test('the retry waits exactly Retry-After (no jitter drawn), not a moment less', async (t) => {
  const { tick, settle } = clock(t, 0);
  const calls = answers(refused('1'), [200, { data: 1 }]);
  const pending = apiFetch('/v1/me/payout-destination');
  await settle();
  assert.equal(calls.length, 1);
  tick(999);
  await settle();
  assert.equal(calls.length, 1, 'still waiting at 999 ms');
  tick(1);
  await settle();
  assert.equal(calls.length, 2, 'retried at 1,000 ms');
  assert.equal((await pending).ok, true);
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
 * Mocked setTimeout and Date (node:test mock.timers), so waits are checked by ticking the clock,
 * never by wall time; Math.random is fixed. settle() lets fetch's promises run between ticks.
 */
function clock(t, random = 0) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  t.mock.method(Math, 'random', () => random);
  return {
    tick: (ms) => t.mock.timers.tick(ms),
    settle: async () => {
      for (let i = 0; i < 20; i += 1)
        await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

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

test('a cancel during the wait ends the read at once, with no second fetch', async (t) => {
  const { tick, settle } = clock(t);
  const calls = answers(refused('1'), [200, { data: 1 }]);
  const cancel = new AbortController();
  let done = false;
  const pending = apiFetch('/v1/me/collect', { signal: cancel.signal }).then(
    (result) => ((done = true), result),
  );
  await settle();
  assert.equal(calls.length, 1);
  // Mid-wait, with the clock stopped: the cancel alone ends it, no timer needed.
  tick(500);
  cancel.abort();
  // Checked without waiting on the read, so a wait that ignores the cancel fails here, not hangs.
  await settle();
  assert.equal(done, true, 'ended by the cancel, with the clock stopped');
  assert.deepEqual(await pending, { ok: false, status: 0, code: 'NETWORK' });
  tick(10_000);
  await settle();
  assert.equal(
    calls.length,
    1,
    'no second fetch, even after the wait would have ended',
  );
});

test('a read with a time limit skips a retry it has no time for (429 and 503)', async (t) => {
  clock(t);
  // 1.5 s limit, a 1 s wait: less than wait + 1 s is left, so the first 429 is the answer.
  let calls = answers(refused('1'), [200, { data: 1 }]);
  assert.equal(
    (await apiFetch('/v1/me/collect', { timeoutMs: 1500 })).status,
    429,
  );
  assert.equal(calls.length, 1);
  // The 503 retry keeps to the same limit: a 400 ms wait + 1 s doesn't fit in 1 s.
  calls = answers(busy, [200, { data: 1 }]);
  assert.equal(
    (await apiFetch('/v1/me/collect', { timeoutMs: 1000 })).status,
    503,
  );
  assert.equal(calls.length, 1);
});

test('a retry gets only what is left of the time limit, not a fresh one', async (t) => {
  const { tick, settle } = clock(t);
  let answerFirst;
  let fetches = 0;
  globalThis.fetch = (url, init) => {
    fetches += 1;
    if (fetches === 1)
      return new Promise((resolve) => {
        answerFirst = () =>
          resolve(
            new Response(JSON.stringify({ error: { code: 'RATE_LIMITED' } }), {
              status: 429,
              headers: { 'retry-after': '0' },
            }),
          );
      });
    return new Promise((_resolve, reject) =>
      init.signal.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      ),
    );
  };
  let done = false;
  const pending = apiFetch('/v1/me/collect', { timeoutMs: 2000 }).then(
    (result) => ((done = true), result),
  );
  await settle();
  // The first answer takes 500 ms: 1,500 ms left; the wait is 250 ms (the floor, no jitter).
  tick(500);
  answerFirst();
  await settle();
  assert.equal(fetches, 1);
  tick(250);
  await settle();
  assert.equal(fetches, 2, 'retried after the 250 ms wait');
  // The retry has 1,250 ms: still going at 1,249, cut off at 1,250 (a fresh limit would be 2,000).
  tick(1249);
  await settle();
  assert.equal(done, false);
  tick(1);
  await settle();
  assert.equal(done, true);
  assert.deepEqual(await pending, { ok: false, status: 0, code: 'NETWORK' });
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

test('a file cut off part way is a failed download, not one that never ends', async () => {
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([80, 75]));
          controller.error(new TypeError('network error'));
        },
      }),
    );
  assert.deepEqual(await apiDownload('/v1/file', 'file.pdf'), {
    ok: false,
    status: 0,
    code: 'NETWORK',
  });
});

/** A server that takes the request and never answers; it ends only when the call is given up. */
function silent(t) {
  const calls = [];
  globalThis.fetch = (url, init) => {
    calls.push(init);
    return new Promise((_, reject) => {
      if (init.signal?.aborted) return reject(new Error('gave up'));
      init.signal?.addEventListener('abort', () =>
        reject(new Error('gave up')),
      );
    });
  };
  const limits = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    limits.push(ms);
    return AbortSignal.abort();
  });
  return { calls, limits };
}

test('a read the server never answers is given up after 15 seconds, once (28 Dec 2026)', async (t) => {
  const { calls, limits } = silent(t);
  assert.deepEqual(await apiFetch('/v1/me/profile'), {
    ok: false,
    status: 0,
    code: 'NETWORK',
  });
  assert.deepEqual(limits, [15_000]);
  assert.equal(calls.length, 1);
});

test('a write has no time limit of its own: giving up would hide whether it happened', async (t) => {
  const { limits } = silent(t);
  void apiFetch('/v1/me/withdrawals', { method: 'POST', body: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(limits, []);
});

test('a read with its own time limit keeps that one', async (t) => {
  const { limits } = silent(t);
  assert.equal((await apiFetch('/v1/me/collect', { timeoutMs: 20 })).status, 0);
  assert.deepEqual(limits, []);
});
