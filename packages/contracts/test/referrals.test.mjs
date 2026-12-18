import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REFERRAL_BASES,
  REFERRAL_CODE_ALPHABET,
  REFERRAL_CODE_LENGTH,
  REFERRAL_FLAG_KINDS,
  REFERRAL_NOTICE_COPY,
  REFERRAL_NOTIFICATION_KINDS,
  REFERRAL_STAGES,
  REFERRAL_WINDOW_DAYS,
  deviceSignalsSchema,
  normaliseReferralCode,
  referralWho,
  opsMakeBrmSchema,
  referralCheckSchema,
  referralPendingSchema,
  referralVisitSchema,
  safeNextPath,
  usableDeviceSignals,
  signInVerifySchema,
} from '../dist/index.js';

test('constants', () => {
  assert.equal(REFERRAL_CODE_ALPHABET, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
  assert.equal(REFERRAL_CODE_LENGTH, 7);
  assert.equal(REFERRAL_WINDOW_DAYS, 30);
  assert.deepEqual(
    [...REFERRAL_STAGES],
    ['signed_up', 'page_live', 'first_tip', 'qualified'],
  );
  assert.deepEqual([...REFERRAL_BASES], ['cookie', 'device', 'typed']);
  assert.equal(REFERRAL_FLAG_KINDS.length, 8);
  assert.ok(REFERRAL_FLAG_KINDS.includes('joined_business'));
});

test('normaliseReferralCode', () => {
  assert.equal(normaliseReferralCode(' ab2cd3e '), 'AB2CD3E');
  assert.equal(normaliseReferralCode('ab0cd3e'), 'AB0CD3E');
  assert.equal(normaliseReferralCode('my-brand'), 'MY-BRAND');
  assert.equal(normaliseReferralCode('a'), null);
  assert.equal(normaliseReferralCode('x'.repeat(21)), null);
  assert.equal(normaliseReferralCode('bad code'), null);
});

test('deviceSignalsSchema', () => {
  assert.ok(
    deviceSignalsSchema.safeParse({
      userAgent: 'x',
      pixelRatio: 2,
      languages: ['en'],
    }).success,
  );
  assert.ok(deviceSignalsSchema.safeParse({}).success);
  assert.equal(deviceSignalsSchema.safeParse({ extra: 1 }).success, false);
  assert.equal(
    deviceSignalsSchema.safeParse({ userAgent: 'x'.repeat(513) }).success,
    false,
  );
  const big = { languages: Array.from({ length: 12 }, () => 'y'.repeat(500)) };
  assert.equal(deviceSignalsSchema.safeParse(big).success, false);
});

test('request schemas', () => {
  assert.ok(referralVisitSchema.safeParse({ code: 'AB2CD3E' }).success);
  assert.ok(
    referralVisitSchema.safeParse({
      code: 'AB2CD3E',
      signals: { platform: 'p' },
    }).success,
  );
  assert.ok(referralPendingSchema.safeParse({}).success);
  assert.ok(referralCheckSchema.safeParse({ code: 'AB2CD3E' }).success);
  assert.equal(referralCheckSchema.safeParse({}).success, false);
});

test('signInVerifySchema accepts a referral code, and device signals of any shape', () => {
  const base = { email: 'a@b.co', code: '123456', deviceLabel: 'Mac' };
  assert.ok(
    signInVerifySchema.safeParse({ ...base, referralCode: 'AB2CD3E' }).success,
  );
  assert.ok(
    signInVerifySchema.safeParse({ ...base, deviceSignals: { platform: 'p' } })
      .success,
  );
  // A set the API can't use is checked there (deviceSignalsSchema) and dropped: it must never
  // refuse the sign-in itself.
  for (const odd of [{ nope: 1 }, 'text', 42, { userAgent: 'x'.repeat(600) }])
    assert.ok(
      signInVerifySchema.safeParse({ ...base, deviceSignals: odd }).success,
      JSON.stringify(odd),
    );
  assert.equal(
    signInVerifySchema.safeParse({ ...base, somethingElse: 1 }).success,
    false,
  );
});

test('safeNextPath', () => {
  assert.equal(safeNextPath('/pro'), '/pro');
  assert.equal(safeNextPath('/a/b?c=1'), '/a/b?c=1');
  for (const bad of [
    '//evil.example',
    '/\\evil.example',
    'https://x',
    '/a\nb',
    '',
    undefined,
    null,
  ])
    assert.equal(safeNextPath(bad), '/', String(bad));
});

test('usableDeviceSignals: only a set with enough to tell devices apart is usable', () => {
  const full = {
    userAgent: 'agent',
    screen: '1x1',
    timezone: 'UTC',
    canvasHash: 'c',
  };
  assert.deepEqual(usableDeviceSignals(full), full);
  for (const hash of ['canvasHash', 'webglHash', 'audioHash']) {
    const { canvasHash: _drop, ...base } = full;
    assert.deepEqual(usableDeviceSignals({ ...base, [hash]: 'h' }), {
      ...base,
      [hash]: 'h',
    });
  }
  // Nothing, or too little.
  assert.equal(usableDeviceSignals(undefined), null);
  assert.equal(usableDeviceSignals(null), null);
  assert.equal(usableDeviceSignals({}), null);
  assert.equal(usableDeviceSignals({ userAgent: 'agent' }), null);
  // Each required field missing or blank, and no hash at all.
  for (const key of ['userAgent', 'screen', 'timezone', 'canvasHash']) {
    assert.equal(usableDeviceSignals({ ...full, [key]: undefined }), null, key);
    assert.equal(usableDeviceSignals({ ...full, [key]: '' }), null, key);
    assert.equal(usableDeviceSignals({ ...full, [key]: '   ' }), null, key);
  }
  const { canvasHash: _no, ...noHash } = full;
  assert.equal(usableDeviceSignals({ ...noHash, platform: 'p' }), null);
});

test('opsMakeBrmSchema: exactly one of email or accountId', () => {
  const rest = { displayName: 'Ada Brand', startsOn: '2026-01-01' };
  const accountId = '8d1f6a52-3b0e-4c57-9d61-0a4c1f7e2b90';
  assert.ok(
    opsMakeBrmSchema.safeParse({ ...rest, email: 'a@b.example' }).success,
  );
  assert.ok(opsMakeBrmSchema.safeParse({ ...rest, accountId }).success);
  assert.ok(
    !opsMakeBrmSchema.safeParse({ ...rest, email: 'a@b.example', accountId })
      .success,
  );
  assert.ok(!opsMakeBrmSchema.safeParse(rest).success);
  assert.ok(
    !opsMakeBrmSchema.safeParse({ ...rest, accountId: 'nope' }).success,
  );
  assert.ok(
    !opsMakeBrmSchema.safeParse({ ...rest, accountId, extra: 1 }).success,
  );
});

test('six referral notice kinds, in order', () => {
  assert.deepEqual(
    [...REFERRAL_NOTIFICATION_KINDS],
    [
      'referral_brm_made',
      'referral_brm_ended',
      'referral_signed_up',
      'referral_page_live',
      'referral_first_tip',
      'referral_qualified',
    ],
  );
});

test('the first-tip notice: "{handle} got their first tip", never an amount', () => {
  assert.equal(
    REFERRAL_NOTICE_COPY.firstTipTitle('@ada_okafor'),
    '@ada_okafor got their first tip',
  );
  assert.equal(
    REFERRAL_NOTICE_COPY.firstTipTitle(null),
    'Someone you referred got their first tip',
  );
  assert.doesNotMatch(REFERRAL_NOTICE_COPY.firstTipBody, /₦|\d/);
});

test('referralWho puts @ before a handle only', () => {
  assert.equal(referralWho('ada_okafor', 'person'), '@ada_okafor');
  assert.equal(referralWho('Grace Bakes', 'business'), 'Grace Bakes');
  assert.equal(referralWho(null, 'person'), null);
});

test('referral notice words name no reward, money, provider or flag', () => {
  const strings = [];
  for (const value of Object.values(REFERRAL_NOTICE_COPY)) {
    if (typeof value === 'string') {
      strings.push(value);
      continue;
    }
    for (const args of [
      [null],
      ['@ada'],
      ['12 Dec'],
      [true, '12 Dec'],
      [false, '12 Dec'],
    ]) {
      strings.push(value(...args));
    }
  }
  assert.ok(strings.length > 10);
  for (const text of strings) {
    assert.ok(
      !/reward|commission|payout|bonus|earn|paid|money|₦|naira|bachs|paystack|flutterwave|flag|exclud/i.test(
        text,
      ),
      text,
    );
    assert.ok(!/[–—]/.test(text), text);
    assert.ok(!text.includes("'"), text);
  }
});
