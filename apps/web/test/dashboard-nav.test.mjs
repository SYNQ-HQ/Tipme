import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isCurrent,
  links,
  moreLinks,
  posterTabs,
  sceneFor,
  themeFor,
} from '../src/lib/dashboard-nav.ts';

// The dashboard's navigation (plan 2026-12-12-dashboard-home-fidelity, Task 1): today's links, and
// the poster frame's split of them into the reference's seven top-row tabs and everything else.

const everything = links('ada', {
  business: true,
  work: false,
  giving: true,
  referrals: true,
});

test('posterTabs keeps the reference’s seven in order, Giving before Settings for those who run an organisation', () => {
  const tabs = posterTabs(everything);
  // Giving board Q4 (owner, 15 Dec 2026): Giving in the desktop tabs, only for people who help run
  // an organisation.
  assert.deepEqual(
    tabs.map((link) => link.label),
    [
      'Home',
      'Tips',
      'Earnings',
      'Withdraw',
      'Campaigns',
      'My QR',
      'Giving',
      'Settings',
    ],
  );
  assert.deepEqual(
    posterTabs(
      links('ada', { business: true, work: false, giving: false }),
    ).map((link) => link.label),
    ['Home', 'Tips', 'Earnings', 'Withdraw', 'Campaigns', 'My QR', 'Settings'],
  );
  assert.equal(
    tabs.find((link) => link.label === 'Withdraw')?.href,
    '/dashboard/withdraw',
  );
});

test('moreLinks: every page the tab bar lacks, as the reference’s moreSheet() (review C1)', () => {
  // The phone tab bar holds Home, Tips, My QR and Withdraw; More holds the rest, Earnings and
  // Campaigns first and Settings (with its recovery-email dot) before What's new and Get help.
  assert.deepEqual(
    moreLinks(everything).map((link) => link.label),
    [
      'Earnings',
      'Campaigns',
      'My page',
      'Referrals',
      'TipMe Pro',
      'Business',
      'Giving',
      'Settings',
      'What’s new',
      'Get help',
    ],
  );
  const noReferrals = links('ada', {
    business: true,
    work: false,
    giving: true,
    referrals: false,
  });
  assert.ok(
    !moreLinks(noReferrals).some((link) => link.label === 'Referrals'),
    'no Referrals while the switch is off',
  );
});

test('sceneFor: purple on Home, Withdraw, a week and Pro, lilac on Tips, a tip, My QR and Page Studio, ink on Earnings, Campaigns, New campaign, a month and Business, cream elsewhere', () => {
  assert.equal(sceneFor('/dashboard/studio'), 'lilac');
  assert.equal(sceneFor('/dashboard/studio/x'), null);
  assert.equal(sceneFor('/dashboard'), 'purple');
  assert.equal(sceneFor('/dashboard/withdraw'), 'purple');
  assert.equal(sceneFor('/dashboard/tips'), 'lilac');
  assert.equal(sceneFor('/dashboard/tips/abc'), 'lilac');
  assert.equal(sceneFor('/dashboard/qr'), 'lilac');
  // The print page is today's page (formats, the print dialog): it keeps the cream.
  assert.equal(sceneFor('/dashboard/qr/print'), null);
  assert.equal(sceneFor('/dashboard/earnings'), 'ink');
  assert.equal(sceneFor('/dashboard/campaigns'), 'ink');
  assert.equal(sceneFor('/dashboard/campaigns/new'), 'ink');
  // A campaign's own page is not remade (the reference has none): today's page on the cream.
  assert.equal(sceneFor('/dashboard/campaigns/abc'), null);
  assert.equal(sceneFor('/dashboard/whats-new'), 'purple');
  assert.equal(sceneFor('/dashboard/help'), null);
  assert.equal(sceneFor('/dashboard/pro'), 'purple');
  // Settings is L1 on the frame's own base scene (SCREENS.md §8).
  assert.equal(sceneFor('/dashboard/settings'), null);
  assert.equal(sceneFor('/dashboard/reports/2026-W49'), 'purple');
  assert.equal(sceneFor('/dashboard/reports/month/2026-11'), 'ink');
  assert.equal(sceneFor('/dashboard/reports/month'), null);
  assert.equal(sceneFor('/dashboard/reports'), null);
  assert.equal(sceneFor('/dashboard/business'), 'ink');
  assert.equal(sceneFor('/dashboard/business/apply'), 'ink');
  assert.equal(sceneFor('/dashboard/business/codes/print'), null);
  // The Giving home is ink (Giving board Q1); its other pages are not remade yet.
  assert.equal(sceneFor('/dashboard/giving'), 'ink');
  assert.equal(sceneFor('/dashboard/giving/'), 'ink');
  // Transactions (G3) is the calm base scene, light or dark; the rest are not remade yet.
  assert.equal(sceneFor('/dashboard/giving/transactions'), null);
  // Settlement (G6) is purple, its withdraw sheet on the theme's colours (Giving board Q1).
  assert.equal(sceneFor('/dashboard/giving/settlement'), 'purple');
  assert.equal(sceneFor('/dashboard/giving/settlement/'), 'purple');
  // Reports (G5) is purple, the same in light and dark (Giving board Q1), as the ink Giving home.
  assert.equal(sceneFor('/dashboard/giving/reports'), 'purple');
  assert.equal(sceneFor('/dashboard/giving/reports/'), 'purple');
  assert.equal(sceneFor('/dashboard/giving/register'), null);
  // A gift (G4) is the calm base scene, light or dark.
  assert.equal(sceneFor('/dashboard/giving/gifts/abc'), null);
  // A gift's receipt (G7) is the calm base scene, light or dark.
  assert.equal(sceneFor('/dashboard/giving/gifts/abc/receipt'), null);
});

test('isCurrent unchanged', () => {
  assert.equal(isCurrent('/dashboard', '/dashboard'), true);
  assert.equal(isCurrent('/dashboard/tips', '/dashboard'), false);
  assert.equal(isCurrent('/dashboard/tips/abc', '/dashboard/tips'), true);
  assert.equal(isCurrent('/@ada', '/@ada'), false);
});

test("themeFor: Home, Withdraw, Tips, My QR, Earnings, Campaigns, What's new, Help, Pro, Settings, Page Studio, the reports and Business take the dark theme; every other page stays light (review C2)", () => {
  for (const page of [
    '/dashboard/studio',
    '/dashboard',
    '/dashboard/withdraw',
    '/dashboard/tips',
    '/dashboard/tips/abc',
    '/dashboard/qr',
    '/dashboard/earnings',
    '/dashboard/campaigns',
    '/dashboard/campaigns/new',
    '/dashboard/whats-new',
    '/dashboard/help',
    '/dashboard/pro',
    '/dashboard/settings',
    '/dashboard/reports/2026-W49',
    '/dashboard/reports/month/2026-11',
    '/dashboard/business',
    '/dashboard/business/apply',
    '/dashboard/giving/transactions',
    // Settlement (G6): purple, but its withdraw sheet follows the theme, as Withdraw's does.
    '/dashboard/giving/settlement',
    // A gift (the Giving board's G4) is built for light and dark.
    '/dashboard/giving/gifts/abc',
    '/dashboard/giving/gifts/abc/',
    // A gift's receipt (the Giving board's G7, drawn in dark too) is built for light and dark.
    '/dashboard/giving/gifts/abc/receipt',
    '/dashboard/giving/gifts/abc/receipt/',
  ]) {
    assert.equal(themeFor(page, 'dark'), 'dark', page);
    assert.equal(themeFor(page, 'light'), 'light', page);
  }
  for (const page of [
    '/dashboard/settings/other',
    '/dashboard/qr/print',
    '/dashboard/campaigns/abc',
    '/dashboard/business/codes/print',
    '/dashboard/giving/register',
    // A purple scene looks the same in both; the frame stays light, as on the ink Giving home.
    '/dashboard/giving/reports',
  ])
    assert.equal(themeFor(page, 'dark'), 'light', page);
});

test('moreLinks: TipMe Pro sits in the More sheet before Business, as the reference lists it; the bar itself is unchanged', () => {
  const labels = moreLinks(everything).map((link) => link.label);
  assert.equal(labels.indexOf('TipMe Pro'), labels.indexOf('Business') - 1);
  assert.ok(!everything.some((link) => link.label === 'TipMe Pro'));
  assert.equal(
    moreLinks(everything).find((link) => link.label === 'TipMe Pro')?.href,
    '/dashboard/pro',
  );
  // Without Business, Work or Giving it still comes before Settings.
  const plain = moreLinks(links('ada')).map((link) => link.label);
  assert.equal(plain.indexOf('TipMe Pro'), plain.indexOf('Settings') - 1);
});
