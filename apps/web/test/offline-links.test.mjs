import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leavesPage } from '../src/lib/offline-links.ts';

// Offline, a tapped link replaced TipMe with the browser's own "no internet" page (28 Dec 2026).
const HERE = 'https://www.usetipme.xyz/dashboard?a=1#top';
const tap = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
};
const link = (href, rest = {}) => ({
  href: new URL(href, HERE).href,
  target: '',
  download: false,
  ...rest,
});

test('a tap on a link to another page would leave this one', () => {
  for (const href of ['/dashboard/tips', '/dashboard', 'https://example.com/'])
    assert.equal(leavesPage(tap, link(href), HERE), true, href);
});

test('a link to a part of this page works without a connection', () => {
  assert.equal(leavesPage(tap, link('#security'), HERE), false);
  assert.equal(leavesPage(tap, link('?a=1#paid'), HERE), false);
});

test('email, phone and saved files are not pages', () => {
  assert.equal(
    leavesPage(tap, link('mailto:support@usetipme.xyz'), HERE),
    false,
  );
  assert.equal(leavesPage(tap, link('blob:https://x/1'), HERE), false);
  assert.equal(
    leavesPage(tap, link('/a.csv', { download: true }), HERE),
    false,
  );
});

test('a new tab leaves this page where it is', () => {
  assert.equal(
    leavesPage(tap, link('/@ada', { target: '_blank' }), HERE),
    false,
  );
  for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'])
    assert.equal(
      leavesPage({ ...tap, [key]: true }, link('/x'), HERE),
      false,
      key,
    );
  assert.equal(leavesPage({ ...tap, button: 1 }, link('/x'), HERE), false);
});
