import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giftStartSchema } from '@tipme/contracts';
import {
  feeAfterTotalChanged,
  giftStartBody,
  giveDeviceKey,
  giveRefusal,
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
    0n,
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
  const off = giftStartBody(draft(typed), page(), KEY, 0n);
  assert.equal('name' in off, false);
  assert.equal('purposeNote' in off, false);
  const notOther = giftStartBody(
    draft(typed),
    page({ askName: true, asksPurpose: true }),
    KEY,
    0n,
  );
  assert.equal(notOther.name, 'Example Giver');
  assert.equal('purposeNote' in notOther, false);
  const other = giftStartBody(
    draft({ ...typed, categorySlug: 'other' }),
    page({ askName: true, asksPurpose: true }),
    KEY,
    0n,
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
    0n,
  );
  assert.equal(body.branch, 'ikeja');
});

// Task 19: the total the summary showed goes with the start, so the server refuses a gift it would
// price otherwise (GIVING_TOTAL_CHANGED). Until O2 the giver's fee is 0 on every gift, waived or not.
test('the start carries the summary’s total: the amount plus the giver’s fee', () => {
  assert.equal(giftStartBody(draft(), page(), KEY, 0n).totalMinor, '500000');
  const withFee = giftStartBody(draft(), page(), KEY, 7_500n);
  assert.equal(withFee.amountMinor, '500000');
  assert.equal(withFee.totalMinor, '507500');
  assert.equal(giftStartSchema.safeParse(withFee).success, true);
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

// Review minor 1: GIVING_TOTAL_CHANGED carries the total the server charges now. The summary shows it
// (its fee line from the difference) so the next Give sends it, instead of the giver going round in a
// loop on a total the server won't charge.
test('after GIVING_TOTAL_CHANGED the summary takes the server’s total: the fee is its difference', () => {
  assert.equal(feeAfterTotalChanged(500_000n, '507500'), 7_500n);
  assert.equal(feeAfterTotalChanged(500_000n, '500000'), 0n);
  // Nothing usable: keep the summary as it is.
  assert.equal(feeAfterTotalChanged(500_000n, undefined), null);
  assert.equal(feeAfterTotalChanged(500_000n, '499999'), null);
  assert.equal(feeAfterTotalChanged(500_000n, '5e5'), null);
});

test('every refusal reads in the giver’s words, never the partner’s name', () => {
  const name = 'Grace Assembly';
  const codes = [
    'NETWORK',
    'RATE_LIMITED',
    'GIVING_NOT_TAKING_GIFTS',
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
