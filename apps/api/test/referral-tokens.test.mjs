import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deviceHashOf,
  readReferralCookie,
  referralKeys,
  signReferralCookie,
} from '../dist/referrals/referral-tokens.js';

const secret = 'a'.repeat(32);
const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 8);

test('a signed referral cookie reads back its code and first-seen time', () => {
  const { cookieKey } = referralKeys(secret);
  const value = signReferralCookie(cookieKey, {
    code: 'ABC2345',
    firstSeenMs: now - DAY,
  });
  assert.match(value, /^[A-Za-z0-9_.-]+$/);
  assert.deepEqual(readReferralCookie(cookieKey, value, now), {
    code: 'ABC2345',
    firstSeenMs: now - DAY,
  });
});

test('a changed code, a changed time, a bad signature or garbage reads as nothing', () => {
  const { cookieKey } = referralKeys(secret);
  const value = signReferralCookie(cookieKey, {
    code: 'ABC2345',
    firstSeenMs: now,
  });
  const other = signReferralCookie(cookieKey, {
    code: 'ZZZ2345',
    firstSeenMs: now,
  });
  const [body] = value.split('.');
  const [otherBody] = other.split('.');
  assert.equal(
    readReferralCookie(cookieKey, `${otherBody}.${value.split('.')[1]}`, now),
    null,
  );
  assert.equal(readReferralCookie(cookieKey, `${body}.AAAA`, now), null);
  assert.equal(readReferralCookie(cookieKey, body, now), null);
  assert.equal(readReferralCookie(cookieKey, '', now), null);
  assert.equal(readReferralCookie(cookieKey, 'not a cookie', now), null);
  assert.equal(
    readReferralCookie(referralKeys('b'.repeat(32)).cookieKey, value, now),
    null,
  );
});

test('a cookie is good for 30 days and no longer', () => {
  const { cookieKey } = referralKeys(secret);
  const sign = (age) =>
    signReferralCookie(cookieKey, { code: 'ABC2345', firstSeenMs: now - age });
  assert.notEqual(readReferralCookie(cookieKey, sign(29 * DAY), now), null);
  assert.equal(readReferralCookie(cookieKey, sign(31 * DAY), now), null);
});

test('a cookie dated in the future is not trusted', () => {
  const { cookieKey } = referralKeys(secret);
  const value = signReferralCookie(cookieKey, {
    code: 'ABC2345',
    firstSeenMs: now + DAY,
  });
  assert.equal(readReferralCookie(cookieKey, value, now), null);
});

test('the same signals in a different key order give the same device hash', () => {
  const { deviceKey } = referralKeys(secret);
  const a = deviceHashOf(deviceKey, {
    userAgent: 'x',
    platform: 'y',
    languages: ['en', 'fr'],
  });
  const b = deviceHashOf(deviceKey, {
    languages: ['en', 'fr'],
    platform: 'y',
    userAgent: 'x',
  });
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.notEqual(
    a,
    deviceHashOf(deviceKey, {
      userAgent: 'x',
      platform: 'z',
      languages: ['en', 'fr'],
    }),
  );
  assert.notEqual(
    a,
    deviceHashOf(deviceKey, {
      userAgent: 'x',
      platform: 'y',
      languages: ['fr', 'en'],
    }),
  );
});

test('another AUTH_CODE_SECRET gives other keys, and the two keys differ', () => {
  const one = referralKeys(secret);
  const two = referralKeys('b'.repeat(32));
  assert.equal(one.cookieKey.length, 32);
  assert.deepEqual(referralKeys(secret).cookieKey, one.cookieKey);
  assert.notDeepEqual(one.cookieKey, two.cookieKey);
  assert.notDeepEqual(one.deviceKey, two.deviceKey);
  assert.notDeepEqual(one.cookieKey, one.deviceKey);
  const signals = { userAgent: 'x' };
  assert.notEqual(
    deviceHashOf(one.deviceKey, signals),
    deviceHashOf(two.deviceKey, signals),
  );
});
