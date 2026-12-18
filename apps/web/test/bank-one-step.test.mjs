import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { links } from '../src/lib/dashboard-nav.ts';
import { ownerAttention } from '../src/lib/owner-attention.ts';
import {
  welcomeBankNext,
  welcomeSetupNext,
} from '../src/lib/welcome-bank-next.ts';

// PR B (owner, 17 Dec 2026): adding a bank account is one clearly named step, in one place:
// /dashboard/withdraw. These tests read each place that points at it.
const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { CollectBankCard } =
  await import('../src/components/account/collect-bank-card.tsx');

// ---- #7 the old menu -------------------------------------------------------------------------
test('the old menu has Withdraw, after Tips, going to /dashboard/withdraw', () => {
  const all = links('ada', { business: false, work: false });
  const labels = all.map((link) => link.label);
  assert.equal(labels.indexOf('Withdraw'), labels.indexOf('Tips') + 1);
  assert.equal(
    all.find((link) => link.label === 'Withdraw')?.href,
    '/dashboard/withdraw',
  );
});

// ---- #3 sign-up promise ----------------------------------------------------------------------
const PROMISE = 'You’ll add your bank account before your first withdrawal';

test('sign-up says the bank account comes before the first withdrawal, in both flows', () => {
  for (const file of [
    'src/components/account-poster/account-poster.tsx',
    'src/app/sign-up/sign-up-flow.tsx',
  ]) {
    const source = read(file);
    assert.ok(source.includes(PROMISE), `${file} has the promise`);
    assert.ok(
      source.includes('No card or bank account to start'),
      `${file} names it the bank account`,
    );
    assert.ok(!source.includes('bank details'), `${file} has no bank details`);
  }
});

// ---- #4 welcome done -------------------------------------------------------------------------
test('welcome done: a You collect page with no bank gets the next step as the main action', () => {
  const next = welcomeBankNext(true);
  assert.equal(
    next?.line,
    'Next: add your bank account so you can withdraw your tips.',
  );
  assert.deepEqual(next?.action, {
    label: 'Add bank account',
    href: '/dashboard/withdraw',
  });
  assert.equal(welcomeBankNext(false), null);
});

test('both welcome-done screens use it, and "Go to my dashboard" gives way to it', () => {
  for (const file of [
    'src/app/dashboard/welcome/welcome-view.tsx',
    'src/app/dashboard/welcome/poster-welcome.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /nextStep/, `${file} reads the next step`);
    assert.match(source, /nextStep\.action\.href/, `${file} links to it`);
  }
});

// S4 gap 1 (owner, 18 Dec 2026): while You collect sign-ups are paused a new page is direct, so the
// done screen offers the step it will actually use: the direct setup, in its existing words.
test('welcome done: a direct page with no payment account gets "Set up payments" as the main action', () => {
  const ready = { emailVerified: true, pageState: 'live', suspended: false };
  const account = (status) => ({
    enabled: true,
    status,
    chargesEnabled: status === 'ACTIVE',
    requirementsDue: [],
  });
  const next = welcomeSetupNext(
    ownerAttention({ profile: ready, payments: account(null), collect: false }),
  );
  assert.equal(next?.line, 'Next: set up payments to start receiving tips.');
  assert.deepEqual(next?.action, {
    href: '/dashboard/settings#payments',
    label: 'Set up payments',
  });
  // On You collect, set up already, or not known yet: no setup step.
  assert.equal(
    welcomeSetupNext(
      ownerAttention({
        profile: ready,
        payments: account(null),
        collect: true,
      }),
    ),
    null,
  );
  assert.equal(
    welcomeSetupNext(
      ownerAttention({
        profile: ready,
        payments: account('ACTIVE'),
        collect: false,
      }),
    ),
    null,
  );
  assert.equal(welcomeSetupNext(null), null);
});

test('the welcome offers the setup step from the shell’s attention, and waits for it before drawing actions', () => {
  const source = read('src/app/dashboard/welcome/use-welcome.ts');
  assert.match(source, /welcomeSetupNext\(attention\)/);
  assert.match(source, /attention !== null \|\| gaveUp/);
});

// ---- #2 the deadline on Home -----------------------------------------------------------------
const base = {
  profile: { emailVerified: true, pageState: 'live', suspended: false },
  payments: null,
  collect: true,
  bankSaved: false,
};
const body = (extra) =>
  ownerAttention({ ...base, ...extra }).find((i) => i.id === 'add_bank');

test('the to-do says the date the page pauses, on the Lagos calendar, once a tip is held', () => {
  const item = body({ pausesOn: '2026-12-20T10:00:00.000Z' });
  assert.equal(item?.title, 'Add your bank account');
  assert.equal(
    item?.body,
    'Add your bank account by 20 December, or your page will pause new tips.',
  );
  assert.equal(item?.body, COLLECT_COPY.reminderLast('20 December'));
  assert.equal(item?.action?.label, 'Add bank account');
  assert.equal(item?.action?.href, '/dashboard/withdraw');
  // 23:30 UTC is already the next day in Lagos, as in the last reminder.
  assert.match(
    body({ pausesOn: '2026-12-20T23:30:00.000Z' })?.body ?? '',
    /by 21 December,/,
  );
});

test('with no date the to-do keeps its words, and a paused page’s to-do says it has paused (S4)', () => {
  const plain =
    'Add the bank account you want your tips paid to, so you can withdraw as soon as they arrive.';
  assert.equal(body({})?.body, plain);
  assert.equal(body({ pausesOn: null })?.body, plain);
  assert.equal(body({ pausesOn: 'not a date' })?.body, plain);
  assert.equal(
    body({ pausesOn: '2026-12-20T10:00:00.000Z', collectPaused: true })?.body,
    'Your page has paused tips. Add your bank account to start them again.',
  );
});

test('the shell hands the read’s pauseOn to the to-do', () => {
  assert.match(
    read('src/app/dashboard/dashboard-shell.tsx'),
    /pausesOn: collectRead\.collect\?\.pauseOn/,
  );
});

// ---- #6 one destination ----------------------------------------------------------------------
test('Home’s add-bank pill goes to Withdraw for You collect, and stays on Settings for a direct page', () => {
  const source = read('src/app/dashboard/poster-home.tsx');
  assert.match(source, /href=\{collect \? WITHDRAW : /);
});

test('Settings with no bank links to Withdraw instead of showing a second form', () => {
  const html = renderToStaticMarkup(
    createElement(CollectBankCard, {
      collect: { verified: false, readdBank: false, bank: null },
      reload: async () => {},
    }),
  );
  assert.match(html, /The bank account your withdrawals go to\./);
  assert.match(
    html,
    /<a [^>]*href="\/dashboard\/withdraw"[^>]*>Add bank account<\/a>/,
  );
  assert.doesNotMatch(html, /First name|Account number|<form/);
  assert.match(html, /id="get-paid"/);
});

test('Settings with a bank being checked still shows the form’s state', () => {
  const html = renderToStaticMarkup(
    createElement(CollectBankCard, {
      collect: {
        verified: false,
        readdBank: false,
        bank: { state: 'checking', last4: '5629', bankName: 'Opay' },
      },
      reload: async () => {},
    }),
  );
  assert.doesNotMatch(html, /href="\/dashboard\/withdraw"/);
});

// ---- #18 the sheet's heading and the bank list follow-ups ------------------------------------
const { CollectBankForm } =
  await import('../src/app/dashboard/withdraw/collect-bank-form.tsx');
const form = (props) =>
  renderToStaticMarkup(
    createElement(CollectBankForm, {
      bank: null,
      read: {},
      bankList: { banks: null, failed: false, retrying: false },
      onRetryBanks() {},
      onAdded() {},
      onCheckAgain: async () => {},
      ...props,
    }),
  );

test('the form’s own heading is there on a page and hidden in the sheet, which has its title', () => {
  assert.match(form({}), /<h2 id="[^"]+">Add bank account<\/h2>/);
  const hidden = form({ hideTitle: true });
  assert.match(hidden, /<h2 id="[^"]+" hidden="">Add bank account<\/h2>/);
  // Still the form's name for a screen reader.
  assert.match(hidden, /aria-labelledby="([^"]+)"/);
  assert.match(
    read('src/components/dashboard-poster/withdraw/add-bank-sheet.tsx'),
    /hideTitle/,
  );
});

test('a bank list that failed keeps the "Bank" label above our words', () => {
  const html = form({
    bankList: { banks: null, failed: true, retrying: false },
  });
  const label = html.indexOf('>Bank</');
  const words = html.indexOf('We couldn’t load the list of banks.');
  assert.ok(label > -1 && words > label, 'Bank, then the message');
  assert.match(html, /role="group" aria-labelledby="[^"]+"/);
});

test('a retry that fails again is announced again: the alert is a new element after the retry', () => {
  const idle = form({
    bankList: { banks: null, failed: true, retrying: false },
  });
  const busy = form({
    bankList: { banks: null, failed: true, retrying: true },
  });
  assert.match(idle, /<p role="alert"/);
  // While the new read is awaited the words stay, as plain text: nothing is announced twice.
  assert.doesNotMatch(busy, /role="alert"/);
  assert.match(busy, /We couldn’t load the list of banks\./);
  const source = read('src/components/account/bank-list-failed.tsx');
  assert.match(source, /key="retrying"[\s\S]*key="failed"/);
});

// ---- fix round 1 -----------------------------------------------------------------------------
test('Settings with a bank to add again after a name change links to Withdraw too, never its own form', () => {
  const html = renderToStaticMarkup(
    createElement(CollectBankCard, {
      collect: {
        verified: true,
        readdBank: true,
        bank: { state: 'verified', bankName: 'Opay', last4: '5629' },
      },
      reload: async () => {},
    }),
  );
  assert.match(html, /href="\/dashboard\/withdraw"[^>]*>Add bank account</);
  assert.doesNotMatch(html, /First name|<form/);
});

test('Settings has one heading for the bank account: the section’s, not a second one on the card', () => {
  const html = renderToStaticMarkup(
    createElement(CollectBankCard, {
      collect: { verified: false, readdBank: false, bank: null },
      reload: async () => {},
    }),
  );
  assert.doesNotMatch(html, /<h3/);
  // A direct page's bank card sits in step 2 of the numbered steps (PR E, audit #13), still
  // without a heading of its own.
  assert.match(
    read('src/app/dashboard/settings/direct-get-paid-steps.tsx'),
    /title=\{null\}/,
  );
  assert.doesNotMatch(
    read('src/app/dashboard/settings/sections/getting-paid.tsx'),
    /<h3/,
  );
});

test('the welcome shares the shell’s one collect read (Home and welcome only) and holds its actions until it answers', () => {
  for (const file of [
    'src/app/dashboard/welcome/use-welcome.ts',
    'src/app/dashboard/welcome/welcome-view.tsx',
    'src/app/dashboard/welcome/poster-welcome.tsx',
  ])
    assert.doesNotMatch(read(file), /useCollectStatus/, file);
  assert.match(
    read('src/app/dashboard/welcome/use-welcome.ts'),
    /collectKnown || collectFailed || gaveUp/,
  );
  for (const file of [
    'src/app/dashboard/welcome/welcome-view.tsx',
    'src/app/dashboard/welcome/poster-welcome.tsx',
  ])
    assert.match(read(file), /!actionsReady \?/, file);
});

test('the tip email’s kept line is the contracts’ balance note, word for word', () => {
  assert.ok(
    read('../../packages/mail/src/templates/types/tip-received.ts').includes(
      `'${COLLECT_COPY.balanceNote}'`,
    ),
  );
});

test('the refused-bank and name-recheck emails send the button to Withdraw', () => {
  for (const file of ['collect-bank-refused', 'collect-name-recheck'])
    assert.match(
      read(`../../packages/mail/src/templates/types/${file}.ts`),
      /mailLink\(ctx, '\/dashboard\/withdraw'/,
      file,
    );
});

test('the shell hands the welcome its collect read’s failure, so a failed read ends the wait at once', () => {
  assert.match(
    read('src/app/dashboard/dashboard-shell.tsx'),
    /collectFailed: collectRead\.failed/,
  );
});

test('skipping the templates while the welcome waits for the collect read keeps focus: the heading when no action is drawn yet', () => {
  for (const file of [
    'src/app/dashboard/welcome/welcome-view.tsx',
    'src/app/dashboard/welcome/poster-welcome.tsx',
  ])
    assert.match(
      read(file),
      /\(dashboardLink\.current \?\? heading\.current\)\?\.focus\(\)/,
      file,
    );
});
