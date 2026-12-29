import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  cachedReferralConfig,
  checkReferralCode,
  loadPendingCode,
  loadReferralConfig,
  referralCallInit,
  referralLinkThrough,
  settleCheck,
  settlePending,
  referralVerifyFields,
  REFERRAL_CALL_TIMEOUT_MS,
  referralQuestion,
  forgetReferral,
  runReferralVisit,
} from '../src/lib/referral-flow.ts';

// The field's view is TSX: transpiled with the project's TypeScript into a cache folder inside the
// app (so `react` and `@tipme/ui` resolve as they do for the app), then rendered to HTML.
const require = createRequire(import.meta.url);
const ts = require('typescript');
const out = new URL(
  '../node_modules/.cache/referral-field-test/',
  import.meta.url,
);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('view.mjs', out),
  ts.transpileModule(
    readFileSync(
      new URL(
        '../src/components/account/referral-field-view.tsx',
        import.meta.url,
      ),
      'utf8',
    ),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
);
const { ReferralFieldView } = await import(new URL('view.mjs', out));
const { renderToStaticMarkup } = require('react-dom/server');
const { createElement } = require('react');
const html = (props) =>
  renderToStaticMarkup(
    createElement(ReferralFieldView, { id: 'ref', ...props }),
  );

const ok = (data) => ({ ok: true, status: 200, data });
const fail = (status, code = 'X') => ({ ok: false, status, code });
function recorder(answers) {
  const calls = [];
  const api = async (path, init = {}) => {
    calls.push({ path, method: init.method ?? 'GET', body: init.body });
    const answer = answers[path];
    return typeof answer === 'function' ? answer(init) : (answer ?? fail(404));
  };
  return { api, calls };
}
const SIGNALS = {
  userAgent: 'UA',
  screen: '1x1',
  timezone: 'Africa/Lagos',
  canvasHash: 'ab',
};
const collect = async () => SIGNALS;

// ---- the field -------------------------------------------------------------------------------

test('with a code from a link the field is read-only and says where it came from', () => {
  const markup = html({ locked: true, value: 'K7M3PQ2' });
  assert.match(markup, /<label[^>]*>Referral code<\/label>/);
  assert.match(markup, /value="K7M3PQ2"/);
  assert.match(markup, /readOnly=""|readonly=""/i);
  assert.match(markup, /From a referral link/);
});

test('with no code the field is editable, optional, and has no link note', () => {
  const markup = html({ locked: false, value: '' });
  assert.match(markup, /<label[^>]*>Referral code<\/label>/);
  assert.doesNotMatch(markup, /readOnly|readonly/i);
  assert.doesNotMatch(markup, /From a referral link/);
  assert.match(markup, /Optional/);
});

test('a code we could not find is said once, as an alert, and does not disable the field', () => {
  const markup = html({
    locked: false,
    value: 'NOPE123',
    error: 'We couldn’t find that code',
  });
  assert.match(markup, /role="alert"[^>]*>We couldn’t find that code</);
  assert.doesNotMatch(markup, /disabled/);
});

test('ReferralField renders nothing until the config says on, then holds the frame while the code loads', () => {
  // While the config or the pending code is on its way the frame is there at its final size:
  // read-only, empty, one-line hint.
  const markup = html({ locked: true, loading: true, value: '' });
  assert.match(markup, /<label[^>]*>Referral code<\/label>/);
  assert.match(markup, /readOnly=""|readonly=""/i);
  assert.match(markup, /Checking for a referral link…/);
  assert.match(markup, /aria-busy="true"/);
  assert.doesNotMatch(markup, /From a referral link|Optional/);
  // The component itself: nothing while the config is unknown or off (a switched-off site never
  // shows or shifts a frame); once on, the frame until the remembered code settles.
  const source = readFileSync(
    new URL('../src/components/account/referral-field.tsx', import.meta.url),
    'utf8',
  );
  assert.match(source, /if \(!ready \|\| !config\) return null/);
  assert.match(source, /loading=\{!state\.loaded\}/);
  assert.doesNotMatch(source, /ready && !config/);
});

// ---- the calls -------------------------------------------------------------------------------

test('config: on gives deviceMatch; only a 404 is off; an error or a bad answer is failed', async () => {
  assert.deepEqual(
    await loadReferralConfig(
      recorder({ '/v1/referrals/config': ok({ deviceMatch: true }) }).api,
    ),
    { state: 'on', config: { deviceMatch: true } },
  );
  assert.deepEqual(
    await loadReferralConfig(
      recorder({ '/v1/referrals/config': ok({ deviceMatch: false }) }).api,
    ),
    { state: 'on', config: { deviceMatch: false } },
  );
  assert.deepEqual(await loadReferralConfig(recorder({}).api), {
    state: 'off',
  });
  for (const answer of [fail(0, 'NETWORK'), fail(429), fail(503), ok(null)])
    assert.deepEqual(
      await loadReferralConfig(
        recorder({ '/v1/referrals/config': answer }).api,
      ),
      { state: 'failed' },
      JSON.stringify(answer),
    );
  assert.deepEqual(
    await loadReferralConfig(async () => {
      throw new Error('boom');
    }),
    { state: 'failed' },
  );
});

test('the config is kept for the page only when it is a definite answer; a failed read is asked again', async () => {
  const answers = [
    { state: 'failed' },
    { state: 'on', config: { deviceMatch: false } },
  ];
  let reads = 0;
  const get = cachedReferralConfig(async () => answers[reads++]);
  assert.equal(await get(), null);
  assert.deepEqual(await get(), { deviceMatch: false });
  assert.deepEqual(await get(), { deviceMatch: false });
  assert.equal(reads, 2);

  let offReads = 0;
  const off = cachedReferralConfig(async () => {
    offReads += 1;
    return { state: 'off' };
  });
  assert.equal(await off(), null);
  assert.equal(await off(), null);
  assert.equal(offReads, 1);
});

test('pending: posts to /pending, with signals in the body only when device matching is on', async () => {
  const on = recorder({ '/v1/referrals/pending': ok({ code: 'K7M3PQ2' }) });
  assert.equal(
    await loadPendingCode({
      api: on.api,
      config: { deviceMatch: true },
      collect,
    }),
    'K7M3PQ2',
  );
  assert.deepEqual(on.calls, [
    {
      path: '/v1/referrals/pending',
      method: 'POST',
      body: { signals: SIGNALS },
    },
  ]);
  const off = recorder({ '/v1/referrals/pending': ok({ code: null }) });
  assert.equal(
    await loadPendingCode({
      api: off.api,
      config: { deviceMatch: false },
      collect,
    }),
    null,
  );
  assert.deepEqual(off.calls[0].body, {});
  // Never in the address.
  for (const call of [...on.calls, ...off.calls])
    assert.equal(call.path.includes('?'), false);
  // An error is "no code": the field stays editable.
  assert.equal(
    await loadPendingCode({
      api: recorder({}).api,
      config: { deviceMatch: false },
      collect,
    }),
    null,
  );
});

test('typed code check: empty is not asked, bad shape is not found, answers map, errors stay quiet', async () => {
  const yes = recorder({ '/v1/referrals/check': ok({ valid: true }) });
  assert.equal(await checkReferralCode(yes.api, '  '), 'empty');
  assert.equal(await checkReferralCode(yes.api, 'a!'), 'invalid');
  assert.equal(yes.calls.length, 0);
  assert.equal(await checkReferralCode(yes.api, ' k7m3pq2 '), 'valid');
  assert.deepEqual(yes.calls, [
    { path: '/v1/referrals/check', method: 'POST', body: { code: 'K7M3PQ2' } },
  ]);
  const no = recorder({ '/v1/referrals/check': ok({ valid: false }) });
  assert.equal(await checkReferralCode(no.api, 'K7M3PQ2'), 'invalid');
  assert.equal(await checkReferralCode(recorder({}).api, 'K7M3PQ2'), 'unknown');
});

test('verify fields: typed code only, signals only with device matching, nothing when off', async () => {
  const typed = { code: 'K7M3PQ2', locked: false };
  assert.deepEqual(
    await referralVerifyFields({
      config: { deviceMatch: true },
      field: typed,
      collect,
    }),
    { referralCode: 'K7M3PQ2', deviceSignals: SIGNALS },
  );
  assert.deepEqual(
    await referralVerifyFields({
      config: { deviceMatch: false },
      field: typed,
      collect,
    }),
    { referralCode: 'K7M3PQ2' },
  );
  // A code that came from a link is never sent back as typed.
  assert.deepEqual(
    await referralVerifyFields({
      config: { deviceMatch: true },
      field: { code: 'K7M3PQ2', locked: true },
      collect,
    }),
    { deviceSignals: SIGNALS },
  );
  // Sign-in has no field.
  assert.deepEqual(
    await referralVerifyFields({
      config: { deviceMatch: true },
      field: null,
      collect,
    }),
    { deviceSignals: SIGNALS },
  );
  assert.deepEqual(
    await referralVerifyFields({
      config: { deviceMatch: true },
      field: { code: '  ', locked: false },
      collect,
    }),
    { deviceSignals: SIGNALS },
  );
  // Config off or unknown: no field, no signals.
  assert.deepEqual(
    await referralVerifyFields({ config: null, field: typed, collect }),
    {},
  );
});

// ---- the /r page -----------------------------------------------------------------------------

const THROUGH = 'https://api.example/v1/referrals/r/K7M3PQ2?next=%2Fpro';

test('the API link is the same one the no-script fallback uses, with next cleaned', () => {
  assert.equal(
    referralLinkThrough('https://api.example', 'K7M3PQ2', '/pro'),
    THROUGH,
  );
  assert.equal(
    referralLinkThrough('https://api.example', 'a b/c', '//evil.example'),
    'https://api.example/v1/referrals/r/a%20b%2Fc?next=%2F',
  );
});

test('/r with the feature off (a real 404) just goes on: no visit, no signals', async () => {
  const { api, calls } = recorder({});
  const went = [];
  await runReferralVisit({
    code: 'K7M3PQ2',
    next: '/pro',
    through: THROUGH,
    api,
    collect,
    replace: (to) => went.push(to),
  });
  assert.deepEqual(went, ['/pro']);
  assert.deepEqual(
    calls.map((call) => call.path),
    ['/v1/referrals/config'],
  );
});

test('/r posts the visit (signals only with device matching), then goes on once it answered ok', async () => {
  for (const [deviceMatch, expected] of [
    [true, { code: 'K7M3PQ2', signals: SIGNALS }],
    [false, { code: 'K7M3PQ2' }],
  ]) {
    const { api, calls } = recorder({
      '/v1/referrals/config': ok({ deviceMatch }),
      '/v1/referrals/visit': ok({ ok: true }),
    });
    const went = [];
    await runReferralVisit({
      code: 'K7M3PQ2',
      next: '/pro',
      through: THROUGH,
      api,
      collect,
      replace: (to) => went.push(to),
    });
    assert.deepEqual(calls.at(-1), {
      path: '/v1/referrals/visit',
      method: 'POST',
      body: expected,
    });
    assert.deepEqual(went, ['/pro']);
  }
});

test('/r goes through the API link when the config read failed, so the cookie is still set', async () => {
  for (const answer of [fail(0, 'NETWORK'), fail(429), fail(503), ok(null)]) {
    const { api, calls } = recorder({ '/v1/referrals/config': answer });
    const went = [];
    await runReferralVisit({
      code: 'K7M3PQ2',
      next: '/pro',
      through: THROUGH,
      api,
      collect,
      replace: (to) => went.push(to),
    });
    assert.deepEqual(went, [THROUGH], JSON.stringify(answer));
    assert.deepEqual(
      calls.map((call) => call.path),
      ['/v1/referrals/config'],
    );
  }
});

test('/r goes through the API link when the visit did not answer ok, whatever the code', async () => {
  for (const visit of [fail(0, 'NETWORK'), fail(429), fail(400)]) {
    const { api } = recorder({
      '/v1/referrals/config': ok({ deviceMatch: false }),
      '/v1/referrals/visit': visit,
    });
    const went = [];
    await runReferralVisit({
      code: 'whatever',
      next: null,
      through: THROUGH,
      api,
      collect,
      replace: (to) => went.push(to),
    });
    assert.deepEqual(went, [THROUGH], JSON.stringify(visit));
  }
  const went = [];
  await runReferralVisit({
    code: 'x',
    next: '/a',
    through: THROUGH,
    api: async () => {
      throw new Error('boom');
    },
    collect,
    replace: (to) => went.push(to),
  });
  assert.deepEqual(went, [THROUGH]);
});

test('/r never leaves the site: a bad next lands on /', async () => {
  for (const next of [
    '//evil.example',
    'https://evil.example',
    '/\\evil',
    '/a//b',
    '',
  ]) {
    const { api } = recorder({
      '/v1/referrals/config': ok({ deviceMatch: false }),
      '/v1/referrals/visit': ok({ ok: true }),
    });
    const went = [];
    await runReferralVisit({
      code: 'K7M3PQ2',
      next,
      through: THROUGH,
      api,
      collect,
      replace: (to) => went.push(to),
    });
    assert.deepEqual(went, ['/'], next);
  }
});

// Approved 27 Dec 2026 (board batch 16): the redesigned page asks before anything is saved.
test('/r asks unless referrals are off or a link is already saved', async () => {
  const asked = async (answer) => {
    const { api, calls } = recorder({ '/v1/referrals/config': answer });
    const found = await referralQuestion(api);
    // Reading what is on is all it does before the answer: no visit, no signals.
    assert.deepEqual(
      calls.map((call) => call.path),
      ['/v1/referrals/config'],
    );
    return found;
  };
  assert.deepEqual(await asked(ok({ deviceMatch: false })), {
    ask: true,
    config: { state: 'on', config: { deviceMatch: false } },
  });
  assert.equal((await asked(ok({ deviceMatch: true }))).ask, true);
  assert.equal((await asked(fail(404))).ask, false);
  assert.equal(
    (await asked(ok({ deviceMatch: true, savedUntil: '2027-01-26T10:00:00Z' })))
      .ask,
    false,
  );
  // Not known: asked all the same, and Yes then goes through the API's own link.
  const unknown = await asked(fail(0, 'NETWORK'));
  assert.equal(unknown.ask, true);
  assert.deepEqual(unknown.config, { state: 'failed' });
});

test('/r after Yes: the settings already read are used, not read again', async () => {
  const { api, calls } = recorder({ '/v1/referrals/visit': ok({ ok: true }) });
  const went = [];
  const yes = (config) =>
    runReferralVisit({
      code: 'K7M3PQ2',
      next: '/pro',
      through: THROUGH,
      config,
      api,
      collect,
      replace: (to) => went.push(to),
    });
  await yes({ state: 'on', config: { deviceMatch: true } });
  assert.deepEqual(calls, [
    {
      path: '/v1/referrals/visit',
      method: 'POST',
      body: { code: 'K7M3PQ2', signals: SIGNALS },
    },
  ]);
  await yes({ state: 'failed' });
  assert.equal(calls.length, 1);
  assert.deepEqual(went, ['/pro', THROUGH]);
});

test('removing it sends the signals only with device matching, and says when it failed', async () => {
  for (const [deviceMatch, body] of [
    [true, { signals: SIGNALS }],
    [false, {}],
  ]) {
    const { api, calls } = recorder({
      '/v1/referrals/forget': ok({ ok: true }),
    });
    assert.equal(
      await forgetReferral({ api, config: { deviceMatch }, collect }),
      true,
    );
    assert.deepEqual(calls, [
      { path: '/v1/referrals/forget', method: 'POST', body },
    ]);
  }
  const { api } = recorder({ '/v1/referrals/forget': fail(0, 'NETWORK') });
  assert.equal(
    await forgetReferral({ api, config: { deviceMatch: false }, collect }),
    false,
  );
});

test('every referral call carries a short time limit, whatever else it sends', () => {
  assert.equal(REFERRAL_CALL_TIMEOUT_MS, 1500);
  assert.deepEqual(referralCallInit(undefined), { timeoutMs: 1500 });
  assert.deepEqual(referralCallInit({ method: 'POST', body: { a: 1 } }), {
    method: 'POST',
    body: { a: 1 },
    timeoutMs: 1500,
  });
});

test('a /r visit whose calls never answer goes through the API link at its deadline', async () => {
  const hang = () => new Promise(() => {});
  const went = [];
  const started = Date.now();
  await runReferralVisit({
    code: 'ABC',
    next: '/pro',
    through: THROUGH,
    api: hang,
    collect: async () => ({}),
    replace: (to) => went.push(to),
    deadlineMs: 50,
  });
  assert.deepEqual(went, [THROUGH]);
  assert.ok(Date.now() - started < 1000);
});

test('a visit still on its way at the deadline goes through the API link, even if it answers ok later', async () => {
  let answerVisit;
  const api = async (path) =>
    path === '/v1/referrals/config'
      ? ok({ deviceMatch: false })
      : new Promise((resolve) => {
          answerVisit = () => resolve(ok({ ok: true }));
        });
  const went = [];
  await runReferralVisit({
    code: 'ABC',
    next: '/pro',
    through: THROUGH,
    api,
    collect,
    replace: (to) => went.push(to),
    deadlineMs: 30,
  });
  answerVisit();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(went, [THROUGH]);
});

test('a visit that answers in time moves on once, not again at the deadline', async () => {
  const went = [];
  await runReferralVisit({
    code: 'ABC',
    next: '/pro',
    through: THROUGH,
    api: async () => ({ ok: false }),
    collect: async () => ({}),
    replace: (to) => went.push(to),
    deadlineMs: 30,
  });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(went, [THROUGH]);
});

test('a pending-code answer never wipes what was typed while it was on its way', () => {
  const empty = { code: '', locked: false, loaded: false };
  assert.deepEqual(settlePending(empty, 'ABC'), {
    code: 'ABC',
    locked: true,
    loaded: true,
  });
  assert.deepEqual(settlePending(empty, null), {
    code: '',
    locked: false,
    loaded: true,
  });
  const typed = { code: 'XYZ', locked: false, loaded: false };
  assert.deepEqual(settlePending(typed, 'ABC'), { ...typed, loaded: true });
  assert.deepEqual(settlePending(typed, null), { ...typed, loaded: true });
});

test('a late check answer applies only to the text it checked', () => {
  const now = { code: 'ABCD', locked: false, loaded: true };
  assert.equal(settleCheck(now, 'ABC', 'invalid'), now);
  assert.deepEqual(settleCheck(now, 'ABCD', 'invalid'), {
    ...now,
    error: 'We couldn’t find that code',
  });
  assert.deepEqual(settleCheck({ ...now, error: 'x' }, 'ABCD', 'valid'), {
    ...now,
    error: undefined,
  });
});
