import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  currentStep,
  directGetPaidSteps,
} from '../src/lib/direct-get-paid-steps.ts';
import { ownerAttention } from '../src/lib/owner-attention.ts';
import { firstDayLede } from '../src/lib/first-day-lede.ts';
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
const { PaymentAccountConfirm, PaymentAccountSetup } =
  await import('../src/app/dashboard/settings/payment-account-card.tsx');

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
  for (const status of ['CREATING', 'UNKNOWN']) {
    const steps = directGetPaidSteps({
      account: account(status),
      bank: 'none',
    });
    assert.deepEqual(states(steps), ['waiting', 'todo', 'later']);
    assert.equal(steps[2].after, 1);
  }
});

// Review I1: step 3 was "To do" with no action while the account was still being made.
test('the account is being made, bank saved: confirm who you are waits for step 1', () => {
  for (const status of ['CREATING', 'UNKNOWN'])
    for (const bank of ['usable', 'pending_review']) {
      const steps = directGetPaidSteps({ account: account(status), bank });
      assert.deepEqual(states(steps), [
        'waiting',
        bank === 'usable' ? 'done' : 'waiting',
        'later',
      ]);
      assert.equal(steps[2].after, 1);
      assert.equal(currentStep(steps), undefined);
    }
});

// Review I2: an account that exists always keeps its Continue setup in sight.
test('back from the partner’s page with no bank: step 2 is current, step 3 stays open', () => {
  const steps = directGetPaidSteps({
    account: account('ONBOARDING', {
      requirementsDue: ['payout_destination', 'individual.id_number'],
    }),
    bank: 'none',
  });
  assert.deepEqual(states(steps), ['done', 'todo', 'todo']);
  assert.equal(currentStep(steps)?.n, 2);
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
    ['done', 'checking', 'waiting'],
  );
});

// Review M4: a failed bank read is said by the card itself, and blocks nothing.
test('a failed bank read shows as failed and never blocks step 3', () => {
  const steps = directGetPaidSteps({
    account: account('RESTRICTED', {
      requirementsDue: ['individual.id_number'],
    }),
    bank: 'failed',
  });
  assert.deepEqual(states(steps), ['done', 'failed', 'todo']);
  assert.equal(currentStep(steps)?.n, 3);
  assert.deepEqual(
    states(directGetPaidSteps({ account: account(null), bank: 'failed' })),
    ['todo', 'failed', 'later'],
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

const payment = {
  busy: false,
  error: '',
  start() {},
  country: 'NG',
  entityType: 'individual',
  setCountry() {},
  setEntityType() {},
};
const confirm = (status, requirementsDue, props = {}) =>
  renderToStaticMarkup(
    createElement(PaymentAccountConfirm, {
      payment,
      account: {
        ...account(status, { requirementsDue }),
        environment: 'live',
      },
      waiting: false,
      primary: true,
      ...props,
    }),
  );

// Review I2: Home’s "Confirm who you are" reminder sends to #payments; it must find the button.
test('every reminder that sends to #payments reaches a visible Continue setup', () => {
  for (const requirementsDue of [
    [],
    ['individual.id_number'],
    ['individual.id_number', 'payout_destination'],
  ])
    for (const status of ['ONBOARDING', 'RESTRICTED'])
      for (const bank of ['none', 'usable', 'pending_review', 'rejected']) {
        const acct = account(status, { requirementsDue });
        const [item] = ownerAttention({
          profile: { emailVerified: true, pageState: 'live', suspended: false },
          payments: acct,
        });
        if (item.action?.href !== '/dashboard/settings#payments') continue;
        const step = directGetPaidSteps({ account: acct, bank })[2];
        // A later step 3 (waiting for the bank) still keeps its body, and so the button, out.
        assert.ok(
          step.state !== 'later' || step.keepOpen,
          `${status} ${requirementsDue} ${bank}`,
        );
        const html = confirm(status, requirementsDue, {
          waiting: step.state === 'waiting',
        });
        assert.match(html, /<button[^>]*>Continue setup<\/button>/);
      }
});

// G2 #3 (owner, 18 Dec 2026): nothing left to give but the bank, step 3 says it waits for step 2,
// not "Waiting", and keeps its Continue setup (secondary: step 2 is the current one).
test('only the bank is missing: step 3 is after step 2 and stays open', () => {
  for (const bank of ['none', 'rejected', 'pending_review'])
    for (const requirementsDue of [[], ['payout_destination']]) {
      const steps = directGetPaidSteps({
        account: account('ONBOARDING', { requirementsDue }),
        bank,
      });
      assert.equal(steps[2].state, 'later', `${bank} ${requirementsDue}`);
      assert.equal(steps[2].after, 2);
      assert.equal(steps[2].keepOpen, true);
    }
  // Step 1's own wait keeps its "After step 1", closed.
  const early = directGetPaidSteps({
    account: account('CREATING'),
    bank: 'none',
  });
  assert.equal(early[2].after, 1);
  assert.equal(early[2].keepOpen, undefined);
  // With the bank done (or not known yet), step 3 is the partner's check: Waiting.
  for (const bank of ['usable', null, 'failed'])
    assert.equal(
      directGetPaidSteps({ account: account('ONBOARDING'), bank })[2].state,
      'waiting',
    );
  const html = draw(
    directGetPaidSteps({ account: account('ONBOARDING'), bank: 'none' }),
  );
  assert.match(html, /After step 2/);
  assert.doesNotMatch(html, />Waiting</);
  assert.match(html, /<div class="direct-step__body">\s*<p>body 3<\/p>/);
  // The card behind it: Continue setup, secondary.
  assert.match(
    read('src/app/dashboard/settings/direct-get-paid-steps.tsx'),
    /primary=\{current\?\.n === 3\}/,
  );
  assert.match(
    confirm('ONBOARDING', [], { waiting: false, primary: false }),
    /tm-button--secondary[^>]*>Continue setup/,
  );
});

test('Continue setup is primary only on the current step', () => {
  assert.match(
    confirm('RESTRICTED', ['individual.id_number']),
    /tm-button--primary[^>]*>Continue setup/,
  );
  assert.match(
    confirm('ONBOARDING', [], { waiting: true, primary: false }),
    /tm-button--secondary[^>]*>Continue setup/,
  );
});

// Review M3 and M3b: no promise nothing keeps, no new "Our payment partner…" sentences.
test('step 3 uses the existing intro wording and promises nothing it can’t keep', () => {
  const todo = confirm('RESTRICTED', ['individual.id_number']);
  assert.match(
    todo,
    /You’ll finish setting it up on our payment partner’s secure page/,
  );
  assert.match(todo, /Still needed: your ID number/);
  const waiting = confirm('ONBOARDING', [], { waiting: true, primary: false });
  assert.match(waiting, /This page updates when it’s done\./);
  for (const html of [todo, waiting]) {
    assert.doesNotMatch(html, /Our payment partner/);
    assert.doesNotMatch(html, /We’ll tell you/);
  }
});

test('step 1 done drops the intro about the partner’s page', () => {
  const setup = (status) =>
    renderToStaticMarkup(
      createElement(PaymentAccountSetup, {
        payment,
        account: { ...account(status), environment: 'live' },
      }),
    );
  assert.match(setup(null), /secure page/);
  assert.doesNotMatch(setup('ONBOARDING'), /secure page/);
  assert.match(setup('ONBOARDING'), /Your payment account is set up\./);
});

// G2 #3 (owner, 18 Dec 2026): the test-mode line belongs to step 1, not "Confirm who you are".
test('in test mode, the sandbox line is in step 1 and never in step 3', () => {
  const sandbox = (status, props = {}) => ({
    payment,
    account: { ...account(status), environment: 'sandbox' },
    ...props,
  });
  for (const waiting of [false, true]) {
    const three = renderToStaticMarkup(
      createElement(
        PaymentAccountConfirm,
        sandbox('ONBOARDING', { waiting, primary: !waiting }),
      ),
    );
    assert.doesNotMatch(three, /Sandbox only|no real money/i);
    assert.match(three, /Continue setup/);
  }
  assert.match(
    renderToStaticMarkup(
      createElement(
        PaymentAccountConfirm,
        sandbox('RESTRICTED', { waiting: false, primary: true }),
      ),
    ),
    /You’ll finish setting it up on our payment partner’s secure page\./,
  );
  // Step 1 says it, before and after the account is set up.
  for (const status of [null, 'ONBOARDING'])
    assert.match(
      renderToStaticMarkup(createElement(PaymentAccountSetup, sandbox(status))),
      /Sandbox only: no real money moves\./,
      String(status),
    );
  // A live account's step 1 never does.
  assert.doesNotMatch(
    renderToStaticMarkup(
      createElement(PaymentAccountSetup, {
        payment,
        account: { ...account('ONBOARDING'), environment: 'live' },
      }),
    ),
    /Sandbox|test/i,
  );
});

// Review M6: a #get-paid link opens the bank card even before step 1.
test('a later step can be shown open, and then its body is not hidden', () => {
  const steps = directGetPaidSteps({ account: account(null), bank: 'none' });
  const html = renderToStaticMarkup(
    createElement(DirectSteps, {
      steps,
      open: (step) => step.n === 2,
      body: (step) => createElement('p', null, `body ${step.n}`),
    }),
  );
  assert.match(html, /<div class="direct-step__body">\s*<p>body 2<\/p>/);
  assert.match(
    html,
    /<div class="direct-step__body" hidden="">\s*<p>body 3<\/p>/,
  );
  assert.match(
    read('src/app/dashboard/settings/direct-get-paid-steps.tsx'),
    /#get-paid/,
  );
});

// Review M5: the bank card never moves in the tree, whatever the account read does.
test('the steps keep one place for the bank card in every mode', () => {
  const plain = renderToStaticMarkup(
    createElement(DirectSteps, {
      steps: directGetPaidSteps({ account: account(null), bank: 'none' }),
      plain: true,
      body: (step) => createElement('p', null, `body ${step.n}`),
    }),
  );
  // Plain (account loading, failed or not needed): no heads, no list semantics, no #payments.
  assert.doesNotMatch(plain, /direct-step__head/);
  assert.doesNotMatch(plain, /id="payments"/);
  assert.match(plain, /role="none"/);
  assert.match(plain, /body 2/);
  const source = read('src/app/dashboard/settings/direct-get-paid-steps.tsx');
  assert.equal(source.match(/<GetPaidCard/g)?.length, 1);
  assert.match(source, /<DirectSteps/);
  assert.equal(source.match(/<DirectSteps/g)?.length, 1);
  // A failed refresh keeps the last good account.
  assert.match(
    read('src/app/dashboard/settings/payment-account-card.tsx'),
    /prev\.kind === 'ready'/,
  );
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

// Review M1, then CI on a15cf131d: once C raised the first-day list beside the Home sentence, the
// prompt showed twice. It is said once, in the Home sentence; the list's lede gives way.
test('offline, the poster first-day lede gives way to the Home sentence', () => {
  assert.equal(firstDayLede({ pageReady: false, offline: true }), null);
  assert.equal(
    firstDayLede({ pageReady: false, offline: false }),
    'Set up the page supporters will see, then share your link or QR code.',
  );
  assert.equal(
    firstDayLede({ pageReady: true, offline: false }),
    'Your page is live. Share your link or QR code so supporters can find you.',
  );
  const steps = read('src/components/dashboard-poster/lower/setup-steps.tsx');
  assert.doesNotMatch(steps, /OFFLINE_PROMPT/);
  assert.match(steps, /firstDayLede\(/);
});

test('the offline poster Home says the prompt exactly once', () => {
  const home = read('src/app/dashboard/poster-home.tsx');
  // Once, in the sentence (dp-say); nowhere else on Home's head.
  assert.equal(home.match(/OFFLINE_PROMPT/g)?.length, 2); // the import and the sentence
  assert.match(home, /\{ text: OFFLINE_PROMPT, highlight: 'online' \}/);
  // The tip list's prompt is only drawn after the first day, when the sentence isn't the new one.
  const lower = read('src/components/dashboard-poster/lower/index.tsx');
  assert.match(
    lower,
    /showNumbers\(setup\) && \([\s\S]*<TipList[\s\S]*offline=/,
  );
});

test('the old Home says it once too: the first-day card and the balance card never show together', () => {
  const home = read('src/app/dashboard/home-view.tsx');
  const uses = [...home.matchAll(/\{?OFFLINE_PROMPT\}?/g)].map((m) => m.index);
  // The import, the first-day lede, the balance card's line.
  assert.equal(uses.length, 3);
  const firstDay = home.indexOf("setup === 'first-day' ? (");
  const greeting = home.indexOf('<header className="dashboard-greeting">');
  assert.ok(firstDay > 0 && greeting > firstDay);
  assert.ok(
    uses[1] > firstDay && uses[1] < greeting,
    'lede in the first-day branch',
  );
  assert.ok(uses[2] > greeting, 'line in the other branch');
});

// Review M2: Show QR is a share action too.
test('offline, both Homes hide Show QR', () => {
  assert.match(
    read('src/app/dashboard/poster-home.tsx'),
    /\{!offline && \(\s*<Pill tone="outline" icon="qr"/,
  );
  assert.match(
    read('src/app/dashboard/home-view.tsx'),
    /\{!offline && \(\s*<Link\s+className="tm-button tm-button--secondary"\s+href="\/dashboard\/qr"/,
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
  assert.match(html, /class="auth-lede"/);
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
