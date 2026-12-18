import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { directGetPaidSteps } from '../src/lib/direct-get-paid-steps.ts';
import {
  NEW_TAPE,
  OFFLINE_PROMPT,
  PUT_ONLINE,
  newTape,
} from '../src/lib/poster-home.ts';

// PR E of the flow fixes (owner, 17–18 Dec 2026): audit findings #13, #17 and #23.
const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { DirectSteps } =
  await import('../src/app/dashboard/settings/direct-steps.tsx');
const { HandleHint } = await import('../src/app/sign-up/handle-hint.tsx');

// ---- #13 direct accounts: one numbered flow ---------------------------------------------------
const account = (status, extra = {}) => ({
  enabled: true,
  status,
  chargesEnabled: status === 'ACTIVE',
  requirementsDue: [],
  ...extra,
});
const states = (steps) => steps.map((step) => step.state);

test('the three steps have the plain names, in order', () => {
  const steps = directGetPaidSteps({ account: account(null), bank: 'none' });
  assert.deepEqual(
    steps.map((step) => step.title),
    [
      'Set up your payment account',
      'Add your bank account',
      'Confirm who you are',
    ],
  );
  assert.deepEqual(
    steps.map((step) => step.n),
    [1, 2, 3],
  );
});

test('no payment account yet: step 1 is to do, the others wait for it', () => {
  const steps = directGetPaidSteps({ account: account(null), bank: 'none' });
  assert.deepEqual(states(steps), ['todo', 'later', 'later']);
  assert.equal(steps[1].after, 1);
  assert.equal(steps[2].after, 1);
  // A failed setup is step 1 again.
  assert.deepEqual(
    states(directGetPaidSteps({ account: account('FAILED'), bank: 'none' })),
    ['todo', 'later', 'later'],
  );
});

test('a bank already saved is done even before step 1', () => {
  assert.deepEqual(
    states(directGetPaidSteps({ account: account(null), bank: 'usable' })),
    ['todo', 'done', 'later'],
  );
});

test('the account is being made: step 1 waits, and the bank can be added meanwhile', () => {
  for (const status of ['CREATING', 'UNKNOWN'])
    assert.deepEqual(
      states(directGetPaidSteps({ account: account(status), bank: 'none' })),
      ['waiting', 'todo', 'later'],
    );
});

test('back from the partner’s page with no bank: step 2 is to do, step 3 after it', () => {
  const steps = directGetPaidSteps({
    account: account('ONBOARDING', {
      requirementsDue: ['payout_destination', 'individual.id_number'],
    }),
    bank: 'none',
  });
  assert.deepEqual(states(steps), ['done', 'todo', 'later']);
  assert.equal(steps[2].after, 2);
});

test('bank saved, details still due: confirm who you are is to do', () => {
  for (const bank of ['usable', 'pending_review'])
    assert.deepEqual(
      states(
        directGetPaidSteps({
          account: account('RESTRICTED', {
            requirementsDue: ['individual.id_number'],
          }),
          bank,
        }),
      ),
      ['done', bank === 'usable' ? 'done' : 'waiting', 'todo'],
    );
});

test('a rejected bank is to do again', () => {
  assert.deepEqual(
    states(
      directGetPaidSteps({ account: account('ONBOARDING'), bank: 'rejected' }),
    ),
    ['done', 'todo', 'later'],
  );
});

test('nothing left to give but not active yet: step 3 waits', () => {
  assert.deepEqual(
    states(
      directGetPaidSteps({ account: account('ONBOARDING'), bank: 'usable' }),
    ),
    ['done', 'done', 'waiting'],
  );
});

test('an active account with a bank: all done', () => {
  assert.deepEqual(
    states(directGetPaidSteps({ account: account('ACTIVE'), bank: 'usable' })),
    ['done', 'done', 'done'],
  );
  // Active without a bank: only the bank is left.
  assert.deepEqual(
    states(directGetPaidSteps({ account: account('ACTIVE'), bank: 'none' })),
    ['done', 'todo', 'done'],
  );
});

test('while the bank is not read yet, step 2 says nothing it can’t know', () => {
  assert.deepEqual(
    states(directGetPaidSteps({ account: account('ONBOARDING'), bank: null })),
    ['done', 'checking', 'later'],
  );
});

const draw = (steps, bodies = {}) =>
  renderToStaticMarkup(
    createElement(DirectSteps, {
      steps,
      body: (step) =>
        bodies[step.n] ?? createElement('p', null, `body ${step.n}`),
    }),
  );

test('the steps render numbered, with their state, and later steps show no body', () => {
  const html = draw(
    directGetPaidSteps({ account: account(null), bank: 'none' }),
  );
  assert.match(html, /^<ol[^>]*id="payments"/);
  assert.match(html, /aria-label="Get paid in three steps"/);
  assert.match(html, /Set up your payment account/);
  assert.match(html, /To do/);
  assert.equal(html.match(/After step 1/g)?.length, 2);
  assert.match(html, /body 1/);
  // Later steps' bodies are drawn hidden (the bank card keeps its read), never shown.
  assert.match(
    html,
    /<div class="direct-step__body" hidden="">\s*<p>body 2<\/p>/,
  );
  assert.match(
    html,
    /<div class="direct-step__body" hidden="">\s*<p>body 3<\/p>/,
  );
  assert.equal(html.match(/aria-current="step"/g)?.length, 1);
});

test('done and waiting steps say so and keep their body', () => {
  const html = draw(
    directGetPaidSteps({
      account: account('ONBOARDING'),
      bank: 'pending_review',
    }),
  );
  assert.match(html, /Done/);
  assert.match(html, /Waiting/);
  assert.match(html, /body 1/);
  assert.match(html, /body 2/);
  assert.match(html, /body 3/);
});

test('Settings draws the direct steps instead of two loose cards', () => {
  const section = read('src/app/dashboard/settings/sections/getting-paid.tsx');
  assert.match(section, /<DirectGetPaidSteps/);
  assert.doesNotMatch(section, /<PaymentAccountCard/);
  const steps = read('src/app/dashboard/settings/direct-get-paid-steps.tsx');
  // The existing cards and their logic, reused.
  assert.match(steps, /<GetPaidCard/);
  assert.match(steps, /usePaymentAccount\(/);
  // The ids old links use.
  assert.match(
    read('src/components/account/get-paid-card.tsx'),
    /anchor = 'get-paid'/,
  );
});

// ---- #17 a page that was never online --------------------------------------------------------
test('the offline pill never says "back online" (no signal says it ever was online)', () => {
  assert.equal(PUT_ONLINE, 'Put my page online');
  const home = read('src/app/dashboard/poster-home.tsx');
  assert.doesNotMatch(home, /Put my page back online/);
  assert.match(home, /\{PUT_ONLINE\}/);
});

test('offline, the first-day prompt is to go online, not to share', () => {
  assert.equal(OFFLINE_PROMPT, 'Put your page online to start getting tips.');
  const home = read('src/app/dashboard/poster-home.tsx');
  assert.match(home, /OFFLINE_PROMPT/);
  // The new page's tape drops its share lines while offline.
  assert.deepEqual(newTape(false), NEW_TAPE);
  assert.ok(!newTape(true).some((line) => /share|QR/i.test(line)));
  assert.ok(newTape(true).length > 0);
});

test('offline, the old Home hides Share link and says to go online', () => {
  const home = read('src/app/dashboard/home-view.tsx');
  assert.match(home, /OFFLINE_PROMPT/);
  assert.match(home, /\{PUT_ONLINE\}/);
  assert.match(
    home,
    /!offline \? \(\s*<Button variant="secondary" onClick=\{\(\) => void share\(\)\}>/,
  );
});

test('offline, the poster tip list hides its share button', () => {
  const list = read('src/components/dashboard-poster/lower/tip-list.tsx');
  assert.match(list, /offline/);
  assert.match(
    read('src/components/dashboard-poster/lower/index.tsx'),
    /offline=\{/,
  );
});

// ---- #23 the old sign-up shows the handle ----------------------------------------------------
test('the handle line reads as the poster’s: host/@handle', () => {
  const html = renderToStaticMarkup(
    createElement(HandleHint, { host: 'usetipme.xyz', handle: 'ada' }),
  );
  assert.match(html, /usetipme\.xyz\/@/);
  assert.match(html, /ada/);
  assert.match(html, /class="auth-handle-link"/);
});

test('the old sign-up shows it during the email and code steps, like the poster', () => {
  const flow = read('src/app/sign-up/sign-up-flow.tsx');
  assert.match(flow, /hint && !business && step === 'email'/);
  assert.match(flow, /<HandleHint/);
  assert.match(
    read('src/components/account/auth-stage.tsx'),
    /after\?: ReactNode/,
  );
});
