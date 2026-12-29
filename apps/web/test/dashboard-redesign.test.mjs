import assert from 'node:assert/strict';
import { createRequire, register } from 'node:module';
import { test } from 'node:test';
import {
  dashboardRedesignOn,
  drawsRedesign,
  isRebuilt,
  parseLook,
  redesignPreview,
} from '../src/lib/dashboard-redesign.ts';
import { links, moreLinks, posterTabs } from '../src/lib/dashboard-nav.ts';

// The redesigned dashboard (owner, 24 Dec 2026): its own switch, dashboard_redesign. Off, or on a
// screen that is not rebuilt yet, every page is exactly as it is today.

register('./tsx-alias-loader.mjs', import.meta.url);
const require = createRequire(import.meta.url);
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { RedesignFrameView } =
  await import('../src/components/dashboard-redesign/frame-view.tsx');

test('the switch is on only when the release says true; anything unreadable is off', () => {
  assert.equal(dashboardRedesignOn({ dashboardRedesign: true }), true);
  for (const value of [
    { dashboardRedesign: 'true' },
    { dashboardRedesign: false },
    { dashboardPoster: true },
    {},
    null,
    undefined,
    'x',
  ])
    assert.equal(dashboardRedesignOn(value), false);
});

test('the test preview needs the server’s own setting and the browser’s cookie, both', () => {
  assert.equal(redesignPreview('1', '1'), true);
  assert.equal(redesignPreview(undefined, '1'), false);
  assert.equal(redesignPreview('', '1'), false);
  assert.equal(redesignPreview('1', undefined), false);
  assert.equal(redesignPreview('true', '1'), false);
  assert.equal(redesignPreview('1', 'yes'), false);
});

test('only a rebuilt screen is drawn new, and only with the switch on', () => {
  const rebuilt = [(path) => path === '/dashboard/tips'];
  const draws = (on, pathname, hasPage = true) =>
    drawsRedesign({ on, pathname, hasPage }, rebuilt);
  assert.equal(draws(true, '/dashboard/tips'), true);
  assert.equal(draws(false, '/dashboard/tips'), false);
  assert.equal(draws(true, '/dashboard/earnings'), false);
  // A login with only a business has none of these screens: it keeps today's shell.
  assert.equal(draws(true, '/dashboard/tips', false), false);
});

test('a login with no page gets the new Business, Work and Settings, and nothing else new', () => {
  const draws = (pathname, on = true) =>
    drawsRedesign({ on, pathname, hasPage: false });
  assert.equal(draws('/dashboard/business'), true);
  assert.equal(draws('/dashboard/work'), true);
  assert.equal(draws('/dashboard/business/apply'), true);
  assert.equal(draws('/dashboard/business/codes/print'), true);
  assert.equal(draws('/dashboard/settings'), true);
  assert.equal(draws('/dashboard/business', false), false);
  assert.equal(draws('/dashboard/settings', false), false);
  for (const path of ['/dashboard', '/dashboard/studio', '/dashboard/tips'])
    assert.equal(draws(path), false, path);
});

test('the Pro page is rebuilt (batch 3)', () => {
  assert.equal(isRebuilt('/dashboard/pro'), true);
  assert.equal(isRebuilt('/dashboard/pro/other'), false);
});

test('Settings is rebuilt (batch 3)', () => {
  assert.equal(isRebuilt('/dashboard/settings'), true);
  assert.equal(isRebuilt('/dashboard/settings/other'), false);
});

test('Design my page is rebuilt (batch 3)', () => {
  assert.equal(isRebuilt('/dashboard/studio'), true);
  assert.equal(isRebuilt('/dashboard/studio/other'), false);
});

test('every Developers screen is rebuilt', () => {
  for (const path of [
    '',
    '/keys',
    '/webhooks',
    '/log',
    '/usage',
    '/button',
    '/apps',
    '/apps/new',
    '/apps/app_1',
  ])
    assert.equal(isRebuilt(`/dashboard/developers${path}`), true, path);
});

test('Giving is rebuilt, and a login that only runs an organisation has it too', () => {
  for (const hasPage of [true, false])
    for (const path of [
      '',
      '/settlement',
      '/transactions',
      '/gifts/abc',
      '/gifts/abc/receipt',
      '/register',
      '/codes/print',
      '/reports',
      '/audit',
    ])
      assert.equal(
        drawsRedesign({
          on: true,
          pathname: `/dashboard/giving${path}`,
          hasPage,
        }),
        true,
        path,
      );
});

test('screens nobody has approved are never on the rebuilt list', () => {
  for (const path of [
    '/dashboard/business/other',
    '/dashboard/business/codes',
    '/dashboard/giving/gifts',
    '/dashboard/giving/codes',
    '/dashboard/giving/register/other',
    '/dashboard/developers/other',
    '/dashboard/welcome/other',
  ])
    assert.equal(isRebuilt(path), false, path);
});

test('the look is purple unless a known one was saved', () => {
  assert.equal(parseLook('light'), 'light');
  assert.equal(parseLook('dark'), 'dark');
  for (const value of ['purple', null, '', 'blue'])
    assert.equal(parseLook(value), 'purple');
});

const nav = links('ada', { business: false, work: false, referrals: true });
const view = (over = {}) =>
  renderToStaticMarkup(
    createElement(
      RedesignFrameView,
      {
        pathname: '/dashboard/tips',
        tabs: posterTabs(nav),
        needsFix: new Set(),
        who: {
          name: 'Adaeze Okafor',
          handle: 'ada',
          pro: false,
          avatarPath: null,
        },
        bell: createElement('i', { id: 'bell' }),
        online: true,
        banners: null,
        moreOpen: false,
        onMore: () => {},
        ...over,
      },
      createElement('p', null, 'The page'),
    ),
  );

test('the top menu has the seven approved pages in order, with the current one marked', () => {
  const html = view();
  const menu = /<nav class="dr-menu"[\s\S]*?<\/nav>/.exec(html)[0];
  assert.deepEqual(
    [...menu.matchAll(/<a[^>]*>([^<]+)/g)].map((m) => m[1]),
    ['Home', 'Tips', 'Earnings', 'Withdraw', 'Campaigns', 'My QR', 'Settings'],
  );
  assert.equal([...menu.matchAll(/aria-current="page"/g)].length, 1);
  assert.match(menu, /aria-current="page"[^>]*>Tips/);
});

test('the phone menu is Home, Tips, My QR, Withdraw and More', () => {
  const bottom = /<nav class="dr-bottom"[\s\S]*?<\/nav>/.exec(view())[0];
  assert.deepEqual(
    [...bottom.matchAll(/<\/svg>([^<]+)/g)].map((m) => m[1]),
    ['Home', 'Tips', 'My QR', 'Withdraw', 'More'],
  );
  assert.match(bottom, /<button[^>]*aria-haspopup="dialog"/);
});

test('the two menus have different names, and the logo and account button are named', () => {
  const html = view();
  assert.match(html, /<nav class="dr-menu" aria-label="Main"/);
  assert.match(html, /<nav class="dr-bottom" aria-label="Main, bottom"/);
  assert.match(html, /aria-label="TipMe, home"/);
  assert.match(html, /aria-label="Your account and more pages"/);
});

test('a page that needs fixing has its dot and its words; one under More marks More', () => {
  assert.match(
    view({ needsFix: new Set(['/dashboard/withdraw']) }),
    /Withdraw<i class="dr-dot"><span class="sr-only"> \(needs your attention\)/,
  );
  const more = view({ needsFix: new Set(['/dashboard/settings']) });
  const bottom = /<nav class="dr-bottom"[\s\S]*?<\/nav>/.exec(more)[0];
  assert.match(bottom, /More<i class="dr-dot">/);
});

test('offline says so above the page; online says nothing', () => {
  assert.doesNotMatch(view(), /offline/);
  assert.match(
    view({ online: false }),
    /role="status"[\s\S]*You’re offline\. Showing what we last had\./,
  );
});
