import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giftStartSchema } from '@tipme/contracts';
import {
  giftStartBody,
  giveDeviceKey,
  giveRefusal,
  givingClosedWords,
  refusalStep,
} from '../src/lib/giving/give-api.ts';

// TipMe Giving, Task 18: what the give form sends to `POST /v1/gifts`, by the same rules the API
// checks (the shared contract and `purposeAsked`), and the giver's words for each refusal.

const OFFERING = { slug: 'offering', name: 'Offering', icon: 'gift' };
const OTHER = { slug: 'other', name: 'Other', icon: 'dots' };
const page = (over = {}) => ({
  organisation: {
    slug: 'grace-assembly',
    name: 'Grace Assembly',
    logoPath: null,
    coverPath: null,
    verified: true,
    takingGifts: true,
    look: { style: 'classic', accent: null },
  },
  branch: null,
  branches: null,
  category: null,
  categories: [OFFERING, OTHER],
  askName: false,
  asksPurpose: false,
  quickPicksMinor: ['200000', '500000', '1000000'],
  minMinor: '200000',
  maxMinor: null,
  canonicalPath: '/give/grace-assembly',
  ...over,
});
const draft = (over = {}) => ({
  branchSlug: null,
  categorySlug: 'offering',
  amountMinor: 500_000n,
  name: '',
  email: '',
  shareContact: false,
  note: '',
  purposeNote: '',
  source: 'qr',
  ...over,
});
const KEY = '7b0c1e2a-3f4d-4a5b-8c6d-7e8f9a0b1c2d';

test('only what was typed, trimmed; the contract accepts it', () => {
  const body = giftStartBody(
    draft({ email: ' giver@example.com ', note: '  For the choir ' }),
    page(),
    KEY,
  );
  assert.deepEqual(body, {
    organisation: 'grace-assembly',
    category: 'offering',
    amountMinor: '500000',
    totalMinor: '500000',
    email: 'giver@example.com',
    shareContact: false,
    note: 'For the choir',
    source: 'qr',
    idempotencyKey: KEY,
  });
  assert.equal(giftStartSchema.safeParse(body).success, true);
});

test('a name only when the organisation asks; a purpose only for Other with the question on', () => {
  const typed = { name: 'Example Giver', purposeNote: 'Choir robes' };
  const off = giftStartBody(draft(typed), page(), KEY);
  assert.equal('name' in off, false);
  assert.equal('purposeNote' in off, false);
  const notOther = giftStartBody(
    draft(typed),
    page({ askName: true, asksPurpose: true }),
    KEY,
  );
  assert.equal(notOther.name, 'Example Giver');
  assert.equal('purposeNote' in notOther, false);
  const other = giftStartBody(
    draft({ ...typed, categorySlug: 'other' }),
    page({ askName: true, asksPurpose: true }),
    KEY,
  );
  assert.equal(other.purposeNote, 'Choir robes');
  assert.equal(giftStartSchema.safeParse(other).success, true);
});

test('the branch the page resolved goes with it', () => {
  const ikeja = { slug: 'ikeja', name: 'Ikeja', city: 'Lagos' };
  const body = giftStartBody(
    draft({ branchSlug: 'ikeja' }),
    page({ branch: ikeja }),
    KEY,
  );
  assert.equal(body.branch, 'ikeja');
});

// The start sends the total the summary showed, which is the amount: the server refuses any other
// (GIVING_TOTAL_CHANGED), as the giver pays no fee (P2-5).
test('the start carries the summary’s total: the amount', () => {
  const body = giftStartBody(draft(), page(), KEY);
  assert.equal(body.amountMinor, '500000');
  assert.equal(body.totalMinor, '500000');
  assert.equal(giftStartSchema.safeParse(body).success, true);
});

test('the device key: kept for the tab, made once, nothing without storage', () => {
  const store = new Map();
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  const first = giveDeviceKey(storage);
  assert.match(first, /^[A-Za-z0-9_-]{16,64}$/);
  assert.equal(giveDeviceKey(storage), first);
  assert.equal(
    giveDeviceKey({
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    }),
    undefined,
  );
});

test('every refusal reads in the giver’s words, never the partner’s name', () => {
  const name = 'Grace Assembly';
  const codes = [
    'NETWORK',
    'RATE_LIMITED',
    'GIVING_NOT_TAKING_GIFTS',
    'GIVING_NOT_OPEN',
    'GIVING_AMOUNT_TOO_SMALL',
    'GIVING_AMOUNT_TOO_LARGE',
    'GIVING_COLLECTION_NOT_CHOSEN',
    'GIVING_TOTAL_CHANGED',
    'GIVING_CATEGORY_NOT_FOUND',
    'INTERNAL_ERROR',
  ];
  const words = codes.map((code) => giveRefusal(code, name, page()));
  for (const text of words) {
    assert.ok(text.length > 10, text);
    assert.doesNotMatch(text, /bachs|licen|regulat|approv|insur|protect/i);
  }
  // Each its own words (a closed category no longer falls back to "try again", minor 2).
  assert.equal(new Set(words).size, words.length);
  assert.match(
    giveRefusal('GIVING_NOT_TAKING_GIFTS', name, page()),
    /Grace Assembly/,
  );
  // The live payments hold blames nobody: general words, never the organisation's name.
  assert.equal(
    giveRefusal('GIVING_NOT_OPEN', name, page()),
    'Paying online opens here soon.',
  );
  assert.equal(
    giveRefusal('GIVING_TOTAL_CHANGED', name, page()),
    'The total for this gift changed. No money was taken. Check the new total, then give again.',
  );
});

// Final review B minor 1: crypto.randomUUID is missing on older Safari/Chrome and in non-secure
// contexts. The device key falls back as the tip form's newUuid does, never to no key at all.
test('the device key is made where crypto.randomUUID is missing', () => {
  // randomUUID lives on Crypto.prototype: an own property hides it, as an older browser lacks it.
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: undefined,
    configurable: true,
  });
  try {
    const store = new Map();
    const key = giveDeviceKey({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    });
    assert.match(key ?? '', /^[0-9a-f]{32}$/);
  } finally {
    delete globalThis.crypto.randomUUID;
  }
  assert.equal(typeof globalThis.crypto.randomUUID, 'function');
});

// And nothing in the give flow calls crypto.randomUUID itself (the gift key too, in give-form.tsx).
test('the give flow makes its keys with newUuid', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const file of [
    '../src/lib/giving/give-api.ts',
    '../src/components/giving/give-form.tsx',
  ]) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    assert.ok(!/crypto\.randomUUID\(/.test(source), file);
  }
});

// Final review B minor 2: refusals that can never succeed on retry don't say "try again". A
// category closed while the page was open sends the giver back to choose another; an organisation
// gone or switched off reads as not taking gifts.
test('refusals that a retry can’t fix say what to do instead', () => {
  const name = 'Grace Assembly';
  assert.equal(
    giveRefusal('GIVING_CATEGORY_NOT_FOUND', name, page()),
    'This is no longer open, and no money was taken. Choose another.',
  );
  assert.equal(refusalStep('GIVING_CATEGORY_NOT_FOUND'), 'category');
  for (const code of ['GIVING_ORGANISATION_NOT_FOUND', 'NOT_FOUND']) {
    assert.equal(
      giveRefusal(code, name, page()),
      'Grace Assembly isn’t taking gifts yet.',
      code,
    );
    assert.equal(refusalStep(code), null, code);
  }
  for (const code of ['NETWORK', 'INTERNAL_ERROR', 'GIVING_TOTAL_CHANGED'])
    assert.equal(refusalStep(code), null, code);
});

// Review item 2: a page closed by the live payments hold blames nobody: the general "opens soon"
// words, never "<organisation> isn't taking gifts", which stays for the organisation's own state.
test('a page closed by the hold reads opens soon; one closed for the organisation keeps its words', () => {
  const name = 'Grace Assembly';
  assert.deepEqual(givingClosedWords({ name, paymentsHeld: true }), {
    title: 'Paying online opens here soon.',
    lead: 'Please check back here later.',
  });
  const own = givingClosedWords({ name });
  assert.match(own.title, /Grace Assembly/);
  assert.equal(own.lead, 'Please check back here later.');
});
