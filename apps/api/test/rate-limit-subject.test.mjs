import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  rateLimitSubject,
  rateLimitWideSubject,
} from '../dist/checkout/rate-limit.guard.js';

test('rate limit subjects: IPv4 as is, IPv6 by /64, IPv4-mapped as IPv4', () => {
  assert.equal(rateLimitSubject('203.0.113.7'), '203.0.113.7');
  assert.equal(rateLimitSubject('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(rateLimitSubject('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.equal(
    rateLimitSubject('2001:0db8:0001:0002:ffff::9'),
    '2001:db8:1:2::/64',
  );
  assert.equal(rateLimitSubject('::1'), '0:0:0:0::/64');
  assert.equal(rateLimitSubject(undefined), 'unknown');
  assert.equal(rateLimitSubject('not an ip'), 'unknown');
});

test('the wider subject: an IPv6 /48 for sign-in codes; IPv4 and IPv4-mapped have none', () => {
  assert.equal(
    rateLimitWideSubject('2001:db8:abcd:12::1'),
    '2001:db8:abcd::/48',
  );
  assert.equal(
    rateLimitWideSubject('2001:0db8:abcd:ffff:1::9'),
    '2001:db8:abcd::/48',
  );
  assert.equal(rateLimitWideSubject('203.0.113.7'), null);
  assert.equal(rateLimitWideSubject('::ffff:203.0.113.7'), null);
  assert.equal(rateLimitWideSubject(undefined), null);
  assert.equal(rateLimitWideSubject('not an ip'), null);
});
