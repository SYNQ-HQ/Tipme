import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNT_RESET_REFUSALS } from '@tipme/contracts';
import {
  RESET_LINK_KEY,
  RESET_RETURN_PATH,
  RESET_COULD_NOT_DECLINE,
  RESET_COULD_NOT_RESET,
  RESET_TOO_MANY_TRIES,
  clearResetToken,
  resetViewOf,
  screenAfterFailedConfirm,
  screenAfterFailedDecline,
  screenAfterPreview,
  takeResetToken,
  tokenFromHash,
} from '../src/lib/account-reset-flow.ts';
import { PERSON_RESET_REFUSAL_WORDS } from '../src/lib/account-reset-words.ts';
import { readProfileAnswer } from '../src/lib/public-profile-answer.ts';
import {
  freeUsernameChangeOffered,
  homeSetup,
  resetSetupSteps,
} from '../src/lib/reset-setup.ts';
import { bankFormMessage } from '../src/lib/bank-form-words.ts';

// 32 random bytes in base64url: 43 characters, as the API makes them.
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';
assert.equal(TOKEN.length, 43);

/** Every string a view would put on screen, however deep. */
const texts = (value) =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(texts)
      : value && typeof value === 'object'
        ? Object.entries(value)
            .filter(([key]) => key !== 'kind' && key !== 'href')
            .flatMap(([, inner]) => texts(inner))
        : [];

const plainWords = (view) => {
  for (const text of texts(view)) {
    assert.ok(!/\bbachs\b/i.test(text), `provider named: ${text}`);
    assert.ok(!/\b[A-Z][A-Z_]{3,}\b/.test(text), `a code shown: ${text}`);
    assert.ok(!text.includes(TOKEN), `the token shown: ${text}`);
  }
};

test('tokenFromHash reads only a whole #r= token of 43 base64url characters', () => {
  assert.equal(tokenFromHash(`#r=${TOKEN}`), TOKEN);
  assert.equal(tokenFromHash(`#r=${TOKEN.slice(0, 42)}`), null);
  assert.equal(tokenFromHash(`#r=${TOKEN}A`), null);
  assert.equal(tokenFromHash(`#v=${TOKEN}`), null);
  assert.equal(tokenFromHash(`#r=${TOKEN.slice(0, 42)}+`), null);
  assert.equal(tokenFromHash(`#r=${TOKEN.slice(0, 42)}=`), null);
  assert.equal(tokenFromHash(''), null);
  assert.equal(tokenFromHash('#'), null);
});

/** A browser tab: its address, history and storage, for the hand-over through sign-in. */
function fakeTab(href) {
  const url = new URL(href);
  const store = new Map();
  const replaced = [];
  globalThis.location = {
    get hash() {
      return url.hash;
    },
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
  };
  globalThis.history = {
    replaceState: (_state, _title, next) => {
      replaced.push(next);
      const moved = new URL(next, url);
      url.hash = moved.hash;
      url.search = moved.search;
      url.pathname = moved.pathname;
    },
  };
  globalThis.sessionStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  return {
    url,
    store,
    replaced,
    /** The same tab going somewhere else and back (sign-in): storage stays, the address changes. */
    visit(next) {
      const moved = new URL(next, url);
      url.pathname = moved.pathname;
      url.search = moved.search;
      url.hash = moved.hash;
    },
  };
}

test('signed out, the link survives sign-in', () => {
  const tab = fakeTab(`https://tipme.test/account/reset#r=${TOKEN}`);
  try {
    // Read once: kept in this tab only, and gone from the address bar at once.
    assert.equal(takeResetToken(), TOKEN);
    assert.equal(tab.url.hash, '');
    assert.equal(tab.url.pathname, RESET_RETURN_PATH);
    assert.deepEqual(tab.replaced, ['/account/reset']);
    assert.equal(tab.store.get(RESET_LINK_KEY), TOKEN);

    // Signed out: sign in, then come back here, with the link still there.
    const signIn = resetViewOf(null, false);
    assert.equal(signIn.kind, 'sign_in');
    assert.equal(signIn.returnTo, '/account/reset');
    assert.ok(!signIn.returnTo.includes(TOKEN));
    plainWords(signIn);

    tab.visit('/sign-in');
    tab.visit(signIn.returnTo);
    assert.equal(takeResetToken(), TOKEN);

    // The preview read after sign-in opens the page's choice.
    const open = resetViewOf(
      {
        state: 'open',
        handle: 'kemi',
        expiresAt: '2026-12-04T09:00:00.000Z',
        paymentSetup: 'clear',
      },
      true,
    );
    assert.equal(open.kind, 'open');
    assert.equal(open.heading, 'Reset your page?');

    clearResetToken();
    assert.equal(takeResetToken(), null);
  } finally {
    delete globalThis.location;
    delete globalThis.history;
    delete globalThis.sessionStorage;
  }
});

test('a new link in the address bar wins over a kept one, and a broken one is forgotten', () => {
  const other = `${TOKEN.slice(0, 42)}Z`;
  const tab = fakeTab(`https://tipme.test/account/reset#r=${TOKEN}`);
  try {
    assert.equal(takeResetToken(), TOKEN);
    tab.visit(`/account/reset#r=${other}`);
    assert.equal(takeResetToken(), other);
    tab.visit(`/account/reset#r=short`);
    assert.equal(takeResetToken(), null);
    assert.equal(tab.url.hash, '');
    assert.equal(tab.store.has(RESET_LINK_KEY), false);
  } finally {
    delete globalThis.location;
    delete globalThis.history;
    delete globalThis.sessionStorage;
  }
});

test('the open view lists what clears and keeps, with the payment line for their case', () => {
  const clear = resetViewOf(
    {
      state: 'open',
      handle: 'kemi',
      expiresAt: '2026-12-04T09:00:00.000Z',
      paymentSetup: 'clear',
    },
    true,
  );
  assert.deepEqual(clear, {
    kind: 'open',
    heading: 'Reset your page?',
    lede: 'Our support team started a reset of your page @kemi, as you asked. Nothing changes until you confirm.',
    clearsHeading: 'This will clear',
    clears: [
      'your name, bio, photo and cover',
      'your links',
      'your page style and designs',
      'your tip amounts and thank-you message',
      'your campaigns, monthly recaps and the supporters who chose to be recognised',
      'your bank details and your link to our payment partner',
    ],
    keepsHeading: 'This keeps',
    keeps: [
      'your sign-in',
      'your email',
      'your username @kemi (you can change it once for free while you set up)',
      'your Pro',
      'your business roles',
      'all your tips, withdrawals and statements',
    ],
    alarm: {
      title: "This can't be undone.",
      text: "Once you confirm, what's listed above is gone for good.",
    },
    confirm: 'Reset my page',
    decline: "Don't reset",
  });
  const keep = resetViewOf(
    {
      state: 'open',
      handle: 'kemi',
      expiresAt: '2026-12-04T09:00:00.000Z',
      paymentSetup: 'keep',
    },
    true,
  );
  assert.equal(keep.clears.length, 5);
  assert.ok(!keep.clears.some((line) => /bank/.test(line)));
  assert.equal(
    keep.keeps.at(-1),
    'your bank details and payment setup, because money has already been paid through them. You can change your bank details as usual from your settings.',
  );
  // Owner, 3 Dec 2026 (P-6): no Giving line in "This keeps".
  assert.ok(!keep.keeps.some((line) => /giving|organisation/i.test(line)));
  plainWords(clear);
  plainWords(keep);
});

test('each state maps to its heading and words', () => {
  const cases = [
    [
      { state: 'done', handle: 'kemi' },
      'done',
      'Your page is ready to set up again',
    ],
    [{ state: 'expired' }, 'expired', 'This link has expired.'],
    [{ state: 'cancelled' }, 'cancelled', 'This reset was cancelled.'],
    [{ state: 'declined' }, 'declined', 'Nothing on your page changed.'],
    [{ state: 'invalid' }, 'invalid', "This link doesn't work."],
    [
      { state: 'refused', refusal: 'HAS_BALANCE' },
      'refused',
      "We can't reset your page yet",
    ],
  ];
  for (const [answer, kind, heading] of cases) {
    const view = resetViewOf(answer, true);
    assert.equal(view.kind, kind, answer.state);
    assert.equal(view.heading, heading, answer.state);
    plainWords(view);
  }
  const words = (state) =>
    (({ heading, text }) => [heading, text].filter(Boolean).join(' '))(
      resetViewOf({ state }, true),
    );
  assert.equal(
    words('expired'),
    'This link has expired. Ask our support team for a new one.',
  );
  assert.equal(
    words('cancelled'),
    'This reset was cancelled. Nothing on your page changed.',
  );
  assert.equal(words('declined'), 'Nothing on your page changed.');
  assert.equal(
    words('invalid'),
    "This link doesn't work. Check that you're signed in to the account the email was sent to, or ask our support team for a new link.",
  );
  assert.deepEqual(
    resetViewOf({ state: 'done', handle: 'kemi' }, true).action,
    {
      label: 'Set up your page',
      href: '/dashboard',
    },
  );
  // Signed in, but no answer to read: the one neutral message.
  assert.equal(resetViewOf(null, true).kind, 'invalid');
});

test("refused uses the person's words, from a confirm or from the preview", () => {
  for (const refusal of ACCOUNT_RESET_REFUSALS) {
    const confirmed = resetViewOf({ state: 'refused', refusal }, true);
    assert.equal(confirmed.text, PERSON_RESET_REFUSAL_WORDS[refusal]);
    plainWords(confirmed);
    // An open link that a confirm would refuse now says so before they press anything.
    const previewed = resetViewOf(
      {
        state: 'open',
        handle: 'kemi',
        expiresAt: '2026-12-04T09:00:00.000Z',
        paymentSetup: 'keep',
        refusal,
      },
      true,
    );
    assert.equal(previewed.kind, 'refused');
    assert.equal(previewed.text, PERSON_RESET_REFUSAL_WORDS[refusal]);
  }
  // A code this screen doesn't know yet is still words, never the code.
  const unknown = resetViewOf(
    { state: 'refused', refusal: 'SOMETHING_NEW' },
    true,
  );
  assert.equal(unknown.text, PERSON_RESET_REFUSAL_WORDS.WITHDRAWAL_HOLD);
  plainWords(unknown);
});

test('FORBIDDEN stays neutral: the person reads the same words as any other support case', () => {
  const view = resetViewOf({ state: 'refused', refusal: 'FORBIDDEN' }, true);
  assert.equal(view.text, PERSON_RESET_REFUSAL_WORDS.RECOVERY_OPEN);
  assert.doesNotMatch(view.text, /staff|permission|access|sent the link/i);
});

const answer = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('getPublicProfile: a PAGE_NOT_SET_UP 404 is "not set up", a plain 404 is nothing', async () => {
  assert.deepEqual(
    await readProfileAnswer(
      answer(404, { error: { code: 'PAGE_NOT_SET_UP', message: 'x' } }),
    ),
    { notSetUp: true },
  );
  assert.equal(
    await readProfileAnswer(answer(404, { error: { code: 'NOT_FOUND' } })),
    null,
  );
  assert.equal(
    await readProfileAnswer(new Response('nope', { status: 404 })),
    null,
  );
  assert.deepEqual(
    await readProfileAnswer(answer(308, { data: { movedTo: 'kemi_new' } })),
    { movedTo: 'kemi_new' },
  );
  assert.equal(
    await readProfileAnswer(answer(308, { data: { movedTo: '../evil' } })),
    null,
  );
  assert.deepEqual(
    await readProfileAnswer(
      answer(200, { data: { handle: 'kemi', displayName: 'Kemi' } }),
    ),
    { handle: 'kemi', displayName: 'Kemi' },
  );
  await assert.rejects(readProfileAnswer(answer(500, {})), /500/);
});

const PROFILE = {
  handle: 'kemi',
  displayName: 'kemi',
  avatarPath: null,
  plan: 'free',
  tipAmounts: {
    presetsMinor: ['200000', '500000', '1000000'],
    minMinor: '50000',
  },
  pageState: 'not_live',
};

test('the dashboard shows the reset steps when afterReset is set, even with tips', () => {
  assert.equal(
    homeSetup({ afterReset: { freeRename: true }, firstDay: false }),
    'reset',
  );
  assert.equal(
    homeSetup({ afterReset: { freeRename: false }, firstDay: true }),
    'reset',
  );
  assert.equal(homeSetup({ afterReset: null, firstDay: true }), 'first-day');
  assert.equal(homeSetup({ afterReset: undefined, firstDay: false }), 'none');
});

test('the reset steps, in order, and when each is done', () => {
  const free = resetSetupSteps({
    ...PROFILE,
    afterReset: { freeRename: true },
  });
  assert.deepEqual(
    free.map((step) => step.title),
    ['Add your name', 'Change your username (free, once)', 'Add a photo'],
  );
  assert.ok(free.every((step) => !step.done));
  assert.equal(free[1].href, '/dashboard/settings#handle');

  const pro = resetSetupSteps({
    ...PROFILE,
    plan: 'pro',
    displayName: 'Kemi Adé',
    avatarPath: '/v1/avatars/p/1.webp',
    afterReset: { freeRename: false },
  });
  assert.deepEqual(
    pro.map((step) => [step.title, step.done]),
    [
      ['Add your name', true],
      ['Add a photo', true],
      ['Choose your tip amounts', false],
    ],
  );
  const chosen = resetSetupSteps({
    ...PROFILE,
    plan: 'pro',
    tipAmounts: { presetsMinor: ['100000', '300000'], minMinor: '50000' },
    afterReset: { freeRename: false },
  });
  assert.equal(chosen.at(-1).done, true);
  for (const step of [...free, ...pro]) plainWords(step);
});

test('settings offers the free change after a reset as it offers the handover one', () => {
  assert.equal(
    freeUsernameChangeOffered({ afterReset: { freeRename: true } }),
    true,
  );
  assert.equal(
    freeUsernameChangeOffered({ afterReset: { freeRename: false } }),
    false,
  );
  assert.equal(freeUsernameChangeOffered({ afterReset: null }), false);
  assert.equal(
    freeUsernameChangeOffered({
      usernameFreeChange: { until: 'x', assignedHandle: 'a', old: 'b' },
    }),
    true,
  );
  // A take-back of the current name wins, as today.
  assert.equal(
    freeUsernameChangeOffered({
      afterReset: { freeRename: true },
      usernameTakeBack: { kind: 'current' },
    }),
    false,
  );
});

test('the bank forms have words for ACCOUNT_CHANGED', () => {
  assert.equal(
    bankFormMessage('ACCOUNT_CHANGED'),
    'Your payment setup changed while you were saving. Please add your bank details again.',
  );
  // Unchanged: the fallback.
  assert.equal(
    bankFormMessage('SOMETHING_ELSE'),
    'We couldn’t reach our payment partner. Please try again in a moment.',
  );
});

const OPEN = {
  state: 'open',
  handle: 'kemi',
  expiresAt: '2026-12-04T09:00:00.000Z',
  paymentSetup: 'clear',
};
const read = (preview) => ({ ok: true, preview });
const failed = (status) => ({ ok: false, status });

test('an open preview without a handle is the neutral invalid view, never a bare "@"', () => {
  const noHandle = { ...OPEN };
  delete noHandle.handle;
  for (const answer of [noHandle, { ...OPEN, handle: '' }]) {
    const view = resetViewOf(answer, true);
    assert.equal(view.kind, 'invalid');
    assert.ok(!texts(view).some((text) => /@(?![A-Za-z0-9_])/.test(text)));
  }
});

test('the first read of the link: each answer to its screen', () => {
  assert.deepEqual(screenAfterPreview(read(OPEN)), {
    step: 'view',
    view: resetViewOf(OPEN, true),
  });
  assert.equal(screenAfterPreview(failed(401)).view.kind, 'sign_in');
  assert.equal(screenAfterPreview(failed(400)).view.kind, 'invalid');
  assert.deepEqual(screenAfterPreview(failed(429)), {
    step: 'unread',
    limited: true,
  });
  for (const status of [0, 500, 503])
    assert.deepEqual(screenAfterPreview(failed(status)), {
      step: 'unread',
      limited: false,
    });
});

test('a failed confirm: signed out, a bad link, or read the link again', () => {
  // Answered before it ran: no need to read the link again.
  assert.equal(screenAfterFailedConfirm(401).view.kind, 'sign_in');
  // A 400 is the link itself (M1): the invalid view, never "we couldn't tell".
  const bad = screenAfterFailedConfirm(400);
  assert.equal(bad.step, 'view');
  assert.equal(bad.view.kind, 'invalid');
  // Anything else: the outcome is unknown until the link is read again.
  for (const status of [0, 429, 500, 503])
    assert.equal(screenAfterFailedConfirm(status), 'reread');
});

test("a failed confirm, after reading the link again: claims nothing it can't prove", () => {
  // Still open: nothing changed, so say so and offer the choice again.
  assert.deepEqual(screenAfterFailedConfirm(500, read(OPEN)), {
    step: 'view',
    view: resetViewOf(OPEN, true),
    error: RESET_COULD_NOT_RESET,
  });
  assert.equal(
    screenAfterFailedConfirm(429, read(OPEN)).error,
    RESET_TOO_MANY_TRIES,
  );
  // Open but refused now: the refusal, with no extra error on top.
  const refused = screenAfterFailedConfirm(
    0,
    read({ ...OPEN, refusal: 'HAS_BALANCE' }),
  );
  assert.equal(refused.view.kind, 'refused');
  assert.equal(refused.error, undefined);
  // A used link reads as invalid, so the reset may have gone through: unknown.
  assert.deepEqual(screenAfterFailedConfirm(0, read({ state: 'invalid' })), {
    step: 'unknown',
  });
  // Expired or cancelled since: say so.
  assert.equal(
    screenAfterFailedConfirm(0, read({ state: 'expired' })).view.kind,
    'expired',
  );
  assert.equal(
    screenAfterFailedConfirm(0, read({ state: 'cancelled' })).view.kind,
    'cancelled',
  );
  // The second read failing too: signed out, a bad link, or still no answer.
  assert.equal(screenAfterFailedConfirm(0, failed(401)).view.kind, 'sign_in');
  assert.equal(screenAfterFailedConfirm(0, failed(400)).view.kind, 'invalid');
  for (const status of [0, 429, 500])
    assert.deepEqual(screenAfterFailedConfirm(0, failed(status)), {
      step: 'unknown',
    });
  for (const words of [RESET_COULD_NOT_RESET, RESET_TOO_MANY_TRIES])
    plainWords(words);
});

test('a failed decline: signed out, a bad link, or an error beside the choice', () => {
  assert.equal(screenAfterFailedDecline(401).screen.view.kind, 'sign_in');
  assert.equal(screenAfterFailedDecline(400).screen.view.kind, 'invalid');
  assert.deepEqual(screenAfterFailedDecline(429), {
    error: RESET_TOO_MANY_TRIES,
  });
  for (const status of [0, 500])
    assert.deepEqual(screenAfterFailedDecline(status), {
      error: RESET_COULD_NOT_DECLINE,
    });
  plainWords(RESET_COULD_NOT_DECLINE);
});
