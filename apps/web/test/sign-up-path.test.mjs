import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  businessAskedWhileClosed,
  signUpPath,
} from '../src/lib/sign-up-path.ts';

// Business sign-up, Task D3: which path the sign-up card opens on.
const CODE = 'ABCDEFGHJKMNPQ23';

test('a link from home, the header or /for-businesses picks "For businesses"', () => {
  assert.equal(signUpPath('?for=business', ''), 'business');
});

test('an invitation link skips the question: staff always get a handle', () => {
  assert.equal(signUpPath('', `#join=${CODE}`), 'join');
  assert.equal(signUpPath('?for=business', `#join=${CODE}`), 'join');
});

test('the home claim field (a handle in the link) runs "Get tipped"', () => {
  assert.equal(signUpPath('?handle=kemi_cuts', ''), 'tipped');
});

// Someone invited to get a tip (28 Dec 2026): the invite already says which.
test('an invite to get a tip runs "Get tipped"', () => {
  assert.equal(signUpPath('?for=tips', ''), 'tipped');
  assert.equal(businessAskedWhileClosed('?for=tips'), false);
});

test('nothing in the link asks the question', () => {
  assert.equal(signUpPath('', ''), 'ask');
  assert.equal(signUpPath('?for=elsewhere', '#top'), 'ask');
});

test('a handle that breaks the rule is no hint, and a business link wins over a handle', () => {
  assert.equal(signUpPath('?handle=no', ''), 'ask');
  assert.equal(signUpPath('?for=business&handle=kemi', ''), 'business');
});

// Audit #16: with business sign-up off, a business link says so before the personal flow runs.
test('a business link while business sign-up is off is noted; nothing else is', () => {
  assert.equal(businessAskedWhileClosed('?for=business'), true);
  assert.equal(businessAskedWhileClosed('?for=business&handle=kemi'), true);
  assert.equal(businessAskedWhileClosed(''), false);
  assert.equal(businessAskedWhileClosed('?handle=kemi_cuts'), false);
  assert.equal(businessAskedWhileClosed('?for=elsewhere'), false);
});
