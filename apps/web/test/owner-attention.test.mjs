import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  attentionHere,
  collectBankSaved,
  homeReminders,
  isPaymentAttention,
  ownerAttention,
  requirementWords,
  shouldReadCollect,
} from '../src/lib/owner-attention.ts';

const ready = { emailVerified: true, pageState: 'live', suspended: false };
const payments = (status, extra = {}) => ({
  enabled: true,
  status,
  chargesEnabled: status === 'ACTIVE',
  requirementsDue: [],
  ...extra,
});
const ids = (items) => items.map((item) => item.id);

test('a ready owner has nothing to do', () => {
  assert.deepEqual(
    ownerAttention({ profile: ready, payments: payments('ACTIVE') }),
    [],
  );
});

test('without a payment account, the owner is told supporters cannot tip yet and where to fix it', () => {
  const [item] = ownerAttention({ profile: ready, payments: payments(null) });
  assert.equal(item.id, 'set_up_payments');
  assert.match(item.body, /can’t tip you/);
  assert.deepEqual(item.action, {
    href: '/dashboard/settings#payments',
    label: 'Set up payments',
  });
  assert.equal(item.navHref, '/dashboard/settings');
  // A failed setup is the same next step: start again.
  assert.deepEqual(
    ids(ownerAttention({ profile: ready, payments: payments('FAILED') })),
    ['set_up_payments'],
  );
});

test('an unverified email comes first, because payment setup needs it', () => {
  const [item] = ownerAttention({
    profile: { ...ready, emailVerified: false },
    payments: payments(null),
  });
  assert.equal(item.id, 'verify_email');
  assert.equal(item.action.href, '/dashboard/settings#contact');
});

test('a started setup asks the owner to finish it and says how much is left', () => {
  const [item] = ownerAttention({
    profile: ready,
    payments: payments('ONBOARDING', { requirementsDue: ['a', 'b', 'c'] }),
  });
  assert.equal(item.id, 'finish_payments');
  assert.match(item.body, /3 more details/);
  assert.equal(item.action.label, 'Continue setup');
  for (const state of [
    payments('RESTRICTED'),
    payments('ACTIVE', { chargesEnabled: false }),
  ])
    assert.deepEqual(ids(ownerAttention({ profile: ready, payments: state })), [
      'finish_payments',
    ]);
});

// G2 #4 (owner, 18 Dec 2026): a payment reminder is named after the Getting paid step it opens.
test('the payment reminders carry the Getting paid steps’ names', () => {
  const title = (state) =>
    ownerAttention({ profile: ready, payments: state })[0].title;
  assert.equal(title(payments(null)), 'Set up your payment account');
  assert.equal(title(payments('FAILED')), 'Set up your payment account');
  for (const state of [
    payments('ONBOARDING', { requirementsDue: ['individual.id_number'] }),
    payments('RESTRICTED'),
    payments('ACTIVE', { chargesEnabled: false }),
  ])
    assert.equal(title(state), 'Confirm who you are');
  // Only the bank is left: the reminder opens step 2, so it carries step 2's name.
  assert.equal(
    title(
      payments('ONBOARDING', {
        requirementsDue: ['payout_destination'],
      }),
    ),
    'Add your bank account',
  );
});

test('while TipMe checks an uncertain setup, the owner is told to wait, not to start again', () => {
  for (const status of ['CREATING', 'UNKNOWN']) {
    const [item] = ownerAttention({
      profile: ready,
      payments: payments(status),
    });
    assert.equal(item.id, 'payments_checking');
    assert.equal(item.action, undefined);
  }
});

test('an offline page is flagged, unless TipMe paused it (the shell already says so)', () => {
  const offline = { ...ready, pageState: 'not_live' };
  assert.deepEqual(
    ids(ownerAttention({ profile: offline, payments: payments('ACTIVE') })),
    ['page_offline'],
  );
  assert.deepEqual(
    ownerAttention({
      profile: { ...offline, suspended: true },
      payments: payments('ACTIVE'),
    }),
    [],
  );
});

test('with test payments (no provider setup) or an unreadable account, no payment notice is invented', () => {
  assert.deepEqual(
    ownerAttention({
      profile: ready,
      payments: { ...payments(null), enabled: false },
    }),
    [],
  );
  assert.deepEqual(ownerAttention({ profile: ready, payments: null }), []);
});

test('payments come before the page, so the most urgent fix is first', () => {
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: { ...ready, pageState: 'not_live' },
        payments: payments(null),
      }),
    ),
    ['set_up_payments', 'page_offline'],
  );
});

test('no recovery email asks for one, after anything stopping tips', () => {
  const items = ownerAttention({
    profile: ready,
    payments: payments(null),
    needsRecoveryEmail: true,
  });
  assert.deepEqual(ids(items), ['set_up_payments', 'add_recovery_email']);
  assert.equal(items[1].action.href, '/dashboard/settings#recovery');
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments('ACTIVE'),
        needsRecoveryEmail: false,
      }),
    ),
    [],
  );
});

test('fix: the recovery email reminder is not a payment problem', () => {
  const items = ownerAttention({
    profile: ready,
    payments: payments('ACTIVE'),
    needsRecoveryEmail: true,
  });
  assert.equal(items.find(isPaymentAttention), undefined);
  assert.ok(
    ownerAttention({ profile: ready, payments: payments(null) }).find(
      isPaymentAttention,
    ),
  );
});

test('a bank account still due is never counted as a detail, and leads to Get paid', () => {
  const [item] = ownerAttention({
    profile: ready,
    payments: payments('ONBOARDING', {
      requirementsDue: ['payout_destination'],
    }),
  });
  assert.equal(item.action.href, '/dashboard/settings#get-paid');
  assert.doesNotMatch(JSON.stringify(item), /payout_destination|detail/);

  const [mixed] = ownerAttention({
    profile: ready,
    payments: payments('ONBOARDING', {
      requirementsDue: ['payout_destination', 'individual.id_number'],
    }),
  });
  assert.match(mixed.body, /1 more detail\./);
  assert.equal(mixed.action.href, '/dashboard/settings#payments');
});

test("requirements read as plain words, never as the provider's field names", () => {
  assert.deepEqual(
    requirementWords([
      'individual.id_number',
      'individual.first_name',
      'individual.last_name',
      'individual.dob.year',
      'individual.dob.month',
      'business_profile.mcc',
      'payout_destination',
    ]),
    ['your ID number', 'your name', 'your date of birth', 'business details'],
  );
  assert.deepEqual(requirementWords(['some.unknown_field']), ['other details']);
  assert.deepEqual(requirementWords(['payout_destination']), []);
});

test("a business name is a business detail, not the person's name", () => {
  assert.deepEqual(requirementWords(['business_name']), ['business details']);
  assert.deepEqual(requirementWords(['company.name']), ['business details']);
  assert.deepEqual(requirementWords(['individual.first_name']), ['your name']);
});

test('the recovery reminder shows on Home and Settings only; the rest show everywhere', () => {
  const items = ownerAttention({
    profile: { emailVerified: true, pageState: 'not_live', suspended: false },
    payments: null,
    needsRecoveryEmail: true,
  });
  for (const path of ['/dashboard/settings', '/dashboard/settings/page'])
    assert.deepEqual(ids(attentionHere(items, path)), [
      'page_offline',
      'add_recovery_email',
    ]);
  // UI-08: on Home the reminder sits under the balance (Home draws it), not above the greeting.
  assert.deepEqual(ids(attentionHere(items, '/dashboard')), ['page_offline']);
  assert.deepEqual(ids(homeReminders(items)), ['add_recovery_email']);
  assert.deepEqual(homeReminders(null), []);
  for (const path of [
    '/dashboard',
    '/dashboard/withdraw',
    '/dashboard/tips',
    '/dashboard/tips/t1',
    '/dashboard/reports/2026-W44',
    '/dashboard/qr',
    '/dashboard/settingsx',
  ])
    assert.deepEqual(ids(attentionHere(items, path)), ['page_offline']);
  assert.equal(attentionHere(null, '/dashboard'), null);
});

// Batch 50 (1 Jan 2027): the page that replaces the older account never asks for its next step above it.
test('the move to You collect isn’t headed by the older account’s own steps', () => {
  for (const status of [null, 'CREATING', 'ONBOARDING', 'RESTRICTED']) {
    const items = ownerAttention({
      profile: ready,
      payments: payments(status),
    });
    assert.ok(items.some(isPaymentAttention), String(status));
    assert.equal(attentionHere(items, '/dashboard/tips').length, 1);
    assert.deepEqual(attentionHere(items, '/dashboard/collecting'), []);
  }
  const email = ownerAttention({
    profile: { ...ready, emailVerified: false },
    payments: payments(null),
  });
  assert.deepEqual(ids(attentionHere(email, '/dashboard/collecting')), [
    'verify_email',
  ]);
});

test('while supporters can’t tip yet, the owner hears how often the page was opened today', () => {
  const [item] = ownerAttention({
    profile: ready,
    payments: payments(null),
    visitsToday: 3,
  });
  assert.equal(
    item.body,
    'Your page was opened 3 times today, but nobody could tip you yet. It takes a few minutes to set up.',
  );
  const [once] = ownerAttention({
    profile: ready,
    payments: payments('ONBOARDING'),
    visitsToday: 1,
  });
  assert.match(
    once.body,
    /^Your page was opened once today, but nobody could tip you yet\./,
  );
  // No visits, analytics off (null) or nothing blocking tips: the usual words, no number.
  for (const visitsToday of [0, null, undefined])
    assert.doesNotMatch(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        visitsToday,
      })[0].body,
      /opened/,
    );
  assert.doesNotMatch(
    ownerAttention({
      profile: { ...ready, pageState: 'not_live' },
      payments: payments('ACTIVE'),
      visitsToday: 4,
    })[0].body,
    /opened/,
  );
});

test('You collect: a collect recipient is never told to set up payments; nothing is said about them until the mode is known', () => {
  const offline = { ...ready, pageState: 'not_live' };
  for (const account of [
    payments(null),
    payments('FAILED'),
    payments('CREATING'),
    // After a bank: the receive-only account takes no charges of its own.
    payments('ACTIVE', { chargesEnabled: false }),
    payments('ONBOARDING', { requirementsDue: ['individual.id_number'] }),
  ]) {
    assert.deepEqual(
      ids(
        ownerAttention({ profile: offline, payments: account, collect: true }),
      ),
      ['page_offline'],
    );
    // Not known yet (the read is on its way, or failed): no payment notice either way.
    assert.deepEqual(
      ids(
        ownerAttention({ profile: offline, payments: account, collect: null }),
      ),
      ['page_offline'],
    );
  }
  // A direct recipient: as today.
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        collect: false,
      }),
    ),
    ['set_up_payments'],
  );
  assert.deepEqual(
    ids(ownerAttention({ profile: ready, payments: payments(null) })),
    ['set_up_payments'],
  );
});

test('You collect: the add-bank to-do shows only when it is known that no bank is saved', () => {
  const [item] = ownerAttention({
    profile: ready,
    payments: payments('ACTIVE'),
    collect: true,
    bankSaved: false,
  });
  assert.equal(item.id, 'add_bank');
  assert.equal(item.title, 'Add your bank account');
  assert.equal(
    item.body,
    'Add the bank account you want your tips paid to, so you can withdraw as soon as they arrive.',
  );
  assert.deepEqual(item.action, {
    href: '/dashboard/withdraw',
    label: 'Add bank account',
  });
  assert.equal(item.navHref, '/dashboard/settings');
  // A bank saved: gone.
  assert.deepEqual(
    ownerAttention({
      profile: ready,
      payments: payments('ACTIVE'),
      collect: true,
      bankSaved: true,
    }),
    [],
  );
  // Loading, failed or never passed: nothing, never a false "add your bank".
  for (const bankSaved of [null, undefined])
    assert.deepEqual(
      ownerAttention({
        profile: ready,
        payments: payments('ACTIVE'),
        collect: true,
        bankSaved,
      }),
      [],
    );
  // Mode not known, or direct: unchanged (direct has its own payment notices).
  for (const collect of [null, false, undefined])
    assert.deepEqual(
      ids(
        ownerAttention({
          profile: ready,
          payments: payments('ACTIVE'),
          collect,
          bankSaved: false,
        }),
      ),
      [],
    );
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        collect: false,
        bankSaved: false,
      }),
    ),
    ['set_up_payments'],
  );
});

test('the add-bank to-do comes after an offline page and before the recovery email', () => {
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: { ...ready, pageState: 'not_live' },
        payments: payments('ACTIVE'),
        collect: true,
        bankSaved: false,
        needsRecoveryEmail: true,
      }),
    ),
    ['page_offline', 'add_bank', 'add_recovery_email'],
  );
});

test('the add-bank to-do is drawn on Home only, is no payment problem, and lights the Settings tab', () => {
  const items = ownerAttention({
    profile: ready,
    payments: payments('ACTIVE'),
    collect: true,
    bankSaved: false,
    needsRecoveryEmail: true,
  });
  assert.deepEqual(ids(homeReminders(items)), [
    'add_bank',
    'add_recovery_email',
  ]);
  assert.equal(isPaymentAttention(items[0]), false);
  for (const path of [
    '/dashboard',
    '/dashboard/withdraw',
    '/dashboard/settings',
  ])
    assert.ok(!ids(attentionHere(items, path)).includes('add_bank'), path);
  // The nav dots keep the full list.
  assert.ok(items.some((item) => item.navHref === '/dashboard/settings'));
});

test('a collect bank counts as saved as Home’s passive line reads it: a bank (even being checked) or verified', () => {
  const bank = { state: 'checking', last4: '1234', bankName: 'B' };
  assert.equal(collectBankSaved({ bank, verified: false }), true);
  assert.equal(collectBankSaved({ bank: null, verified: true }), true);
  assert.equal(collectBankSaved({ bank: null, verified: false }), false);
});

// S4 gap 3 (owner, 18 Dec 2026): while the page is paused, the bank is the most urgent item.
// Fix round 1: one line everywhere (banner, to-do, notice, email).
const PAUSED_BODY =
  'Your page has paused tips. Add your bank account to start taking tips again.';

test('a paused collect page keeps the add-bank to-do, in paused words, first in the list', () => {
  const items = ownerAttention({
    profile: { ...ready, pageState: 'not_live' },
    payments: payments('ACTIVE'),
    collect: true,
    bankSaved: false,
    collectPaused: true,
    needsRecoveryEmail: true,
    pausesOn: '2026-12-20T10:00:00.000Z',
  });
  assert.deepEqual(ids(items), [
    'add_bank',
    'page_offline',
    'add_recovery_email',
  ]);
  const [item] = items;
  assert.equal(item.title, 'Add your bank account');
  assert.equal(item.body, PAUSED_BODY);
  assert.equal(item.paused, true);
  assert.deepEqual(item.action, {
    href: '/dashboard/withdraw',
    label: 'Add bank account',
  });
  // Fix round 1: its nav dot marks where the fix happens, Withdraw (the one place to add a bank).
  assert.equal(item.navHref, '/dashboard/withdraw');
  // It stops tips, so it holds back "your page is ready".
  assert.equal(isPaymentAttention(item), true);
  // A bank already saved (being checked): nothing to add.
  assert.deepEqual(
    ownerAttention({
      profile: ready,
      payments: payments('ACTIVE'),
      collect: true,
      bankSaved: true,
      collectPaused: true,
    }),
    [],
  );
  // Not paused: as before, after an offline page, with no paused flag.
  const calm = ownerAttention({
    profile: ready,
    payments: payments('ACTIVE'),
    collect: true,
    bankSaved: false,
    collectPaused: false,
  });
  assert.deepEqual(ids(calm), ['add_bank']);
  assert.equal(calm[0].paused, undefined);
  assert.equal(isPaymentAttention(calm[0]), false);
});

test('the paused to-do shows above every dashboard page but Home and Withdraw, which draw their own paused warning', () => {
  const items = ownerAttention({
    profile: ready,
    payments: payments('ACTIVE'),
    collect: true,
    bankSaved: false,
    collectPaused: true,
  });
  for (const path of [
    '/dashboard/settings',
    '/dashboard/tips',
    '/dashboard/qr',
  ])
    assert.deepEqual(ids(attentionHere(items, path)), ['add_bank'], path);
  // One prompt: Home's paused warning, and Withdraw's (above the bank form), carry it there.
  assert.deepEqual(ids(attentionHere(items, '/dashboard')), []);
  assert.deepEqual(ids(attentionHere(items, '/dashboard/withdraw')), []);
  // Home's reminders under the balance leave it to Home's paused warning: one prompt on Home.
  assert.deepEqual(ids(homeReminders(items)), []);
});

// Owner, 18 Dec 2026 ("they should start from you collect"): during the sign-ups pause an undecided
// page is shown You collect (payment-account's `collecting`), never the direct setup, and is told
// plainly that tips start soon.
test('during the sign-ups pause an undecided page gets You collect’s steps and "tips start soon", never the direct setup', () => {
  const items = ownerAttention({
    profile: ready,
    payments: payments(null),
    collect: true,
    bankSaved: false,
    tipsStartSoon: true,
  });
  assert.deepEqual(ids(items), ['tips_start_soon', 'add_bank']);
  const [soon, bank] = items;
  assert.equal(soon.title, 'Tips start soon');
  assert.equal(
    soon.body,
    'Supporters can’t tip you yet. You can add your bank account now, so you’re ready when tips start.',
  );
  assert.equal(soon.action, undefined);
  assert.equal(soon.navHref, '/dashboard');
  // It holds back "your page is ready", and Home alone shows it, under the balance.
  assert.equal(isPaymentAttention(soon), true);
  assert.deepEqual(ids(homeReminders(items)), ['tips_start_soon', 'add_bank']);
  for (const path of ['/dashboard', '/dashboard/tips', '/dashboard/settings'])
    assert.equal(
      attentionHere(items, path).some((item) => item.id === 'tips_start_soon'),
      false,
      path,
    );
  assert.equal(bank.title, 'Add your bank account');
  assert.deepEqual(bank.action, {
    href: '/dashboard/withdraw',
    label: 'Add bank account',
  });
  // A bank saved: only "tips start soon" is left. The pause lifted: neither (as before).
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        collect: true,
        bankSaved: true,
        tipsStartSoon: true,
      }),
    ),
    ['tips_start_soon'],
  );
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        collect: true,
        bankSaved: false,
        tipsStartSoon: false,
      }),
    ),
    ['add_bank'],
  );
  // The switch off (collect false): today's direct setup, unchanged.
  assert.deepEqual(
    ids(
      ownerAttention({
        profile: ready,
        payments: payments(null),
        collect: false,
        tipsStartSoon: false,
      }),
    ),
    ['set_up_payments'],
  );
});

test('Home never says "You can take tips now" while tips start soon', () => {
  for (const file of [
    'src/app/dashboard/poster-home.tsx',
    'src/app/dashboard/home-view.tsx',
  ])
    assert.match(
      readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'),
      /item\.id === 'tips_start_soon'/,
      file,
    );
});

test('the collect status is read on Home and the welcome only, never on another page (the route is rate-limited)', () => {
  assert.equal(shouldReadCollect({ pathname: '/dashboard' }), true);
  // The welcome's last step asks for the bank account, from the shell's one read.
  assert.equal(shouldReadCollect({ pathname: '/dashboard/welcome' }), true);
  for (const pathname of [
    '/dashboard/settings',
    '/dashboard/withdraw',
    '/dashboard/tips',
    '/dashboard/tips/t1',
    '/dashboardx',
  ])
    assert.equal(shouldReadCollect({ pathname }), false, pathname);
});
