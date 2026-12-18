import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  links,
  moreLinks,
  posterTabs,
  sceneFor,
  themeFor,
} from '../src/lib/dashboard-nav.ts';
import {
  DEVELOPERS,
  developerHref,
  isDevelopersPath,
} from '../src/lib/developers/developer-paths.ts';

// Public API step 6b (owner's call 5, 18 Dec 2026): Developers sits in More and the account menu
// only while the API is open, never a main tab; its five screens are the base scene, light and dark.

const all = links('ada');

test('More holds Developers, before Settings, only while the API is open', () => {
  const open = moreLinks(all, { developers: true }).map((l) => l.href);
  assert.ok(open.includes(DEVELOPERS));
  assert.ok(open.indexOf(DEVELOPERS) < open.indexOf('/dashboard/settings'));
  const label = moreLinks(all, { developers: true }).find(
    (l) => l.href === DEVELOPERS,
  )?.label;
  assert.equal(label, 'Developers');
  assert.ok(
    !moreLinks(all, { developers: false }).some((l) => l.href === DEVELOPERS),
  );
  assert.ok(!moreLinks(all).some((l) => l.href === DEVELOPERS));
});

test('Developers is never a main tab or in the old bar’s links', () => {
  assert.ok(!posterTabs(all).some((l) => l.href === DEVELOPERS));
  assert.ok(!all.some((l) => l.href === DEVELOPERS));
});

test('every Developers screen is the base scene and follows the dark theme', () => {
  for (const path of [
    developerHref.home,
    developerHref.keys,
    developerHref.webhooks,
    developerHref.endpoint('we_000000000000000000000000'),
    developerHref.log,
    developerHref.usage,
  ]) {
    const bare = path.split('?')[0];
    assert.equal(sceneFor(bare), null, bare);
    assert.equal(themeFor(bare, 'dark'), 'dark', bare);
    assert.ok(isDevelopersPath(bare), bare);
  }
  assert.equal(isDevelopersPath('/dashboard/developersx'), false);
});

test('the board’s paths', () => {
  assert.equal(developerHref.home, '/dashboard/developers');
  assert.equal(developerHref.keys, '/dashboard/developers/keys');
  assert.equal(developerHref.webhooks, '/dashboard/developers/webhooks');
  assert.equal(
    developerHref.endpoint('we_abc'),
    '/dashboard/developers/webhooks?id=we_abc',
  );
  assert.equal(developerHref.log, '/dashboard/developers/log');
  assert.equal(developerHref.usage, '/dashboard/developers/usage');
});
