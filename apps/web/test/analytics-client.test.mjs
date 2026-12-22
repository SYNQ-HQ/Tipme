import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deviceIsMobile,
  referrerChannel,
  shouldReportWebVitals,
  shouldTrack,
} from '../src/lib/analytics-core.ts';

test('the arrival channel comes from the QR tag or the referrer, never the URL itself', () => {
  assert.equal(referrerChannel('', '?src=qr'), 'qr');
  assert.equal(
    referrerChannel('https://l.instagram.com/?u=x', ''),
    'instagram',
  );
  assert.equal(referrerChannel('https://www.instagram.com/', ''), 'instagram');
  assert.equal(referrerChannel('https://t.co/abc', ''), 'x');
  assert.equal(referrerChannel('https://x.com/someone', ''), 'x');
  assert.equal(referrerChannel('https://m.facebook.com/', ''), 'facebook');
  assert.equal(referrerChannel('https://l.facebook.com/l.php', ''), 'facebook');
  assert.equal(referrerChannel('https://web.whatsapp.com/', ''), 'whatsapp');
  assert.equal(referrerChannel('https://www.google.com/', ''), 'search');
  assert.equal(
    referrerChannel('https://www.bing.com/search?q=x', ''),
    'search',
  );
  assert.equal(referrerChannel('https://duckduckgo.com/', ''), 'search');
  assert.equal(referrerChannel('', ''), 'direct');
  assert.equal(referrerChannel('https://someblog.example/post', ''), 'link');
  assert.equal(referrerChannel('not a url', ''), 'other');
});

test('nothing is sent when the browser asks not to be tracked', () => {
  assert.equal(shouldTrack({ globalPrivacyControl: true }), false);
  assert.equal(shouldTrack({ doNotTrack: '1' }), false);
  assert.equal(shouldTrack({ doNotTrack: null }), true);
  assert.equal(shouldTrack({}), true);
});

test('the production holding page does not send web vitals as the preserved route', () => {
  assert.equal(shouldReportWebVitals(true), false);
  assert.equal(shouldReportWebVitals(false), true);
});

test('device class only, from the user agent', () => {
  assert.equal(
    deviceIsMobile('Mozilla/5.0 (Linux; Android 14) Mobile Safari'),
    true,
  );
  assert.equal(
    deviceIsMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)'),
    true,
  );
  assert.equal(
    deviceIsMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X)'),
    false,
  );
});

test('web vitals name only the kind of page, and staff or developer pages send nothing', async () => {
  const { vitalPage, vitalPayload } =
    await import('../src/lib/analytics-core.ts');
  assert.equal(vitalPage('/'), 'home');
  assert.equal(vitalPage('/how-it-works'), 'marketing');
  assert.equal(vitalPage('/legal/terms'), 'marketing');
  assert.equal(vitalPage('/people/ada'), 'profile');
  assert.equal(vitalPage('/@ada'), 'profile');
  assert.equal(vitalPage('/mock-checkout/abc'), 'checkout');
  assert.equal(vitalPage('/tip/abc'), 'status');
  assert.equal(vitalPage('/dashboard/tips/123'), 'dashboard');
  assert.equal(vitalPage('/sign-in'), 'account');
  for (const path of [
    '/ops',
    '/ops/issues',
    '/dev/inbox',
    '/design-system',
    '/preview-login',
    '/unknown',
  ])
    assert.equal(vitalPage(path), null, path);
  assert.deepEqual(vitalPayload({ name: 'LCP', value: 1834.6 }, 'profile'), {
    metric: 'LCP',
    value: 1835,
    page: 'profile',
  });
  assert.deepEqual(vitalPayload({ name: 'CLS', value: 0.01234 }, 'home'), {
    metric: 'CLS',
    value: 0.012,
    page: 'home',
  });
  assert.equal(vitalPayload({ name: 'FID', value: 3 }, 'home'), null);
});

// The sending side (analytics.ts) against a pretend browser: what would leave, and with what.
async function browser({ search = '', doNotTrack = null } = {}) {
  const sent = [];
  const url = `https://tipme.test/@ada${search}`;
  const nav = { doNotTrack };
  const globals = {
    window: { localStorage: null, sessionStorage: null },
    navigator: nav,
    document: { referrer: '' },
    location: new URL(url),
    history: { state: null, replaceState: () => undefined },
    fetch: async (_url, init) => void sent.push(JSON.parse(init.body)),
  };
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  // A module of its own per test: the flow id and the visit live in its memory.
  const analytics = await import(`../src/lib/analytics.ts?${Math.random()}`);
  return { ...analytics, sent, nav };
}

test('the channel survives removing ?src=qr', async () => {
  const { profileViewed, visitChannel } = await browser({ search: '?src=qr' });
  profileViewed('ada');
  // The address is cleaned, and an effect may run again on the cleaned one: still a scan.
  globalThis.location = new URL('https://tipme.test/@ada');
  profileViewed('ada');
  assert.equal(visitChannel('ada'), 'qr');
  assert.equal(visitChannel('Ada'), 'qr');
  assert.equal(visitChannel('bola'), undefined);
});

test('a share cannot be joined to a visit', async () => {
  const { track, trackOwnPage, sent } = await browser();
  track('tip_cta_clicked', { handle: 'ada' });
  trackOwnPage('recipient_shared_link', { handle: 'ada', surface: 'qr' });
  trackOwnPage('qr_downloaded', { handle: 'ada' });
  assert.equal(new Set(sent.map((event) => event.flowId)).size, 3);
  assert.deepEqual(
    { ...sent[1], flowId: 'any' },
    {
      name: 'recipient_shared_link',
      flowId: 'any',
      handle: 'ada',
      surface: 'qr',
    },
  );
});

test('Do Not Track sends neither', async () => {
  const off = await browser({ doNotTrack: '1' });
  off.profileViewed('ada');
  off.trackOwnPage('qr_printed', { handle: 'ada' });
  assert.deepEqual(off.sent, []);
  assert.equal(off.visitChannel('ada'), undefined);
  // Switched on after the page was counted: the channel is no longer given out.
  const later = await browser();
  later.profileViewed('ada');
  later.nav.doNotTrack = '1';
  assert.equal(later.visitChannel('ada'), undefined);
});
