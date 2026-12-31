import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  APP_LINK_FILES,
  androidLinks,
  appleLinks,
} from '../src/lib/app-links.ts';
import { gateDecision } from '../src/lib/preview-gate.ts';
import { launchDecision } from '../src/lib/production-launch.ts';

const TEAM = 'ABCDE12345';
const PRINT = Array.from({ length: 32 }, () => 'AB').join(':');

/** Apple's own rule: the first component that matches decides (Applinks.Details.Components). */
function opensApp(address) {
  const url = new URL(address, 'https://www.usetipme.xyz');
  const like = (pattern, value) =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\?/g, '.')
        .replace(/\*/g, '.*')}$`,
    ).test(value);
  const { components } = appleLinks({ APP_LINKS_APPLE_TEAM_ID: TEAM }).applinks
    .details[0];
  for (const part of components) {
    if (part['/'] && !like(part['/'], url.pathname)) continue;
    if (part['#'] && !like(part['#'], url.hash.slice(1))) continue;
    if (
      part['?'] &&
      !Object.entries(part['?']).every(([name, value]) =>
        like(value, url.searchParams.get(name) ?? ''),
      )
    )
      continue;
    return !part.exclude;
  }
  return false;
}

test('nobody’s app is named until its identity is set, and a wrong one counts as none', () => {
  for (const value of [undefined, '', 'short', 'abcde12345', 'ABCDE123456'])
    assert.equal(appleLinks({ APP_LINKS_APPLE_TEAM_ID: value }), null);
  for (const value of [undefined, '', 'AB:CD', PRINT.toLowerCase() + 'x'])
    assert.equal(androidLinks({ APP_LINKS_ANDROID_CERTS: value }), null);
  // One bad fingerprint among good ones is a typing mistake to notice, not to skip.
  assert.equal(
    androidLinks({ APP_LINKS_ANDROID_CERTS: `${PRINT},nope` }),
    null,
  );
});

test('iPhone: our app, by its team', () => {
  assert.deepEqual(
    appleLinks({ APP_LINKS_APPLE_TEAM_ID: TEAM }).applinks.details[0].appIDs,
    [`${TEAM}.xyz.usetipme.app`],
  );
});

test('Android: our app, by every key it is signed with', () => {
  const second = PRINT.replaceAll('AB', 'CD');
  assert.deepEqual(
    androidLinks({ APP_LINKS_ANDROID_CERTS: `${PRINT}, ${second}` }),
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'xyz.usetipme.app',
          sha256_cert_fingerprints: [PRINT, second],
        },
      },
    ],
  );
});

test('what our emails link to opens the app', () => {
  for (const address of [
    '/dashboard',
    '/dashboard/withdraw',
    '/dashboard/tips/0b7e3a52-6a1c-4c53-9a3e-1f2d4b6c8e90',
    '/dashboard/reports/2026-W52',
    '/dashboard/settings#get-paid',
    '/dashboard/giving?org=1',
    '/dashboard/giving#join=ABCDEFGHIJKLMNOP',
    '/dashboard/work#join=ABCDEFGHIJKLMNOP',
    '/dashboard/business?business=1#business-bank',
    '/sign-up/claim#claim=ABCDEFGHIJKLMNOP',
  ])
    assert.equal(opensApp(address), true, address);
});

test('what the app does not have, and what holds a sign-in, stays on the website', () => {
  for (const address of [
    '/',
    '/@ada',
    '/tip/1',
    '/pay/1',
    '/give/church',
    '/gift/1#t=x',
    '/r/ADA',
    '/ops/switches',
    '/oauth/authorize?client_id=1',
    '/sign-in?next=/oauth/authorize',
    '/sign-up?handle=ada',
    '/recover#r=token',
    '/account/reset#r=token',
    '/verify-email#v=token',
    '/legal/terms',
    '/dashboardx',
  ])
    assert.equal(opensApp(address), false, address);
});

// Started in the phone's browser, a payment or a bank set-up must come back to that browser: the app
// may hold another login, or none.
test('coming back from paying or connecting a bank on the website stays on the website', () => {
  for (const address of [
    '/dashboard/settings#plan',
    '/dashboard/giving?org=1#plan',
    '/dashboard/business?business=1#plan',
    '/dashboard/business?business=1#money',
    '/dashboard/settings?payment-account=return',
    '/dashboard/giving?org=1&direct-account=return#route',
  ])
    assert.equal(opensApp(address), false, address);
});

test('Apple and Google read both files with no password and before a launch', () => {
  const password = 'staging-preview-password-for-tests-only!';
  for (const path of APP_LINK_FILES) {
    assert.equal(
      gateDecision({ path, ticket: undefined, password }),
      'exempt',
      path,
    );
    assert.equal(launchDecision({ path, target: 2, now: 1 }), 'exempt', path);
    assert.equal(
      gateDecision({ path: `${path}/x`, ticket: undefined, password }),
      'login',
    );
  }
});

// Prerendered, they would answer the build's settings for ever, and the image is built with none.
test('both files are answered from the running server’s settings', () => {
  for (const path of APP_LINK_FILES)
    assert.match(
      readFileSync(
        new URL(`../src/app${path}/route.ts`, import.meta.url),
        'utf8',
      ),
      /await connection\(\)/,
    );
});
