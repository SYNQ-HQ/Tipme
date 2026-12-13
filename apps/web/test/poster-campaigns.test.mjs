import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  campaignsPhase,
  fullReason,
  madeOn,
  placesChip,
  resultWords,
  rowSub,
  tapeItems,
  totalVisits,
} from '../src/lib/poster-campaigns.ts';

// The poster Campaigns' decisions as pure functions (the reference's #/campaigns). Counts and
// amounts come from the API; none is made up here.

const row = (over = {}) => ({
  id: 'c1',
  name: 'Office desk',
  slug: 'office',
  createdAt: '2026-10-12T09:00:00.000Z',
  stoppedAt: null,
  visits: 4,
  tips: 5,
  receivedNetMinor: '900000',
  ...over,
});
const list = (over = {}) => ({
  handle: 'ada',
  limit: 20,
  used: 1,
  since: '2026-11-13',
  campaigns: [row()],
  pageLink: { visits: 10, tips: 3, receivedNetMinor: '100000' },
  ...over,
});

test('placesChip says the days and the places used, from the API', () => {
  assert.equal(placesChip(3, 20), 'Last 30 days · 3 of 20 places used');
  assert.equal(placesChip(1, 1), 'Last 30 days · 1 of 1 places used');
});

test('totalVisits adds every counted row and the page link; null when nothing is counted', () => {
  assert.equal(totalVisits(list()), 14);
  assert.equal(
    totalVisits(
      list({
        campaigns: [row({ visits: null }), row({ id: 'c2', visits: 2 })],
      }),
    ),
    12,
  );
  assert.equal(
    totalVisits(
      list({
        campaigns: [row({ visits: null })],
        pageLink: { visits: null, tips: 0, receivedNetMinor: '0' },
      }),
    ),
    null,
  );
  assert.equal(
    totalVisits(
      list({
        campaigns: [],
        pageLink: { visits: 0, tips: 0, receivedNetMinor: '0' },
      }),
    ),
    0,
  );
});

test('resultWords: under 3 tips says "Fewer than 3" in both cells and shows no amount', () => {
  assert.deepEqual(
    resultWords({ visits: 7, tips: null, receivedNetMinor: null }),
    { visits: '7', tips: 'Fewer than 3', receivedMinor: null, few: true },
  );
  assert.deepEqual(
    resultWords({ visits: null, tips: 3, receivedNetMinor: '600000' }),
    {
      visits: 'Not counted yet',
      tips: '3',
      receivedMinor: '600000',
      few: false,
    },
  );
  assert.deepEqual(resultWords({ visits: 0, tips: 0, receivedNetMinor: '0' }), {
    visits: '0',
    tips: '0',
    receivedMinor: '0',
    few: false,
  });
});

test('tapeItems: the page link first, then the running campaigns; stopped ones stay off the tape', () => {
  const items = tapeItems(
    list({
      campaigns: [
        row(),
        row({ id: 'c2', name: 'Old', stoppedAt: '2026-11-01T00:00:00.000Z' }),
        row({ id: 'c3', name: 'Bio', visits: null }),
      ],
    }),
  );
  assert.deepEqual(
    items.map((i) => [i.id, i.name, i.visits]),
    [
      ['page', 'Your page link', 10],
      ['c1', 'Office desk', 4],
      ['c3', 'Bio', null],
    ],
  );
});

test('campaignsPhase: failed first read, then loading, then the list', () => {
  assert.equal(campaignsPhase({ failed: true, list: null }), 'failed');
  assert.equal(campaignsPhase({ failed: false, list: null }), 'loading');
  assert.equal(campaignsPhase({ failed: false, list: list() }), 'list');
  // A failed refresh keeps what is on screen.
  assert.equal(campaignsPhase({ failed: true, list: list() }), 'list');
});

test('fullReason: why the New campaign pill is off, as today says it', () => {
  assert.equal(
    fullReason(1),
    'Free pages have 1 campaign. Stop it to make another, or get up to 20 with TipMe Pro.',
  );
  assert.equal(
    fullReason(20),
    'You’ve used all your campaigns. Stop one to make another.',
  );
});

test('madeOn is the Lagos day; rowSub says made and stopped days', () => {
  assert.equal(madeOn('2026-10-12T09:00:00.000Z'), '12 Oct');
  assert.equal(madeOn('2026-10-12T23:30:00.000Z'), '13 Oct');
  assert.equal(rowSub(row()), 'Made 12 Oct');
  assert.equal(
    rowSub(row({ stoppedAt: '2026-11-03T08:00:00.000Z' })),
    'Made 12 Oct · Stopped 3 Nov',
  );
});

// The New campaign sheet's focus and double-submit guards (source checks: no DOM runner here).
test('the New campaign sheet focuses the name field in an effect and never submits twice', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(
    new URL(
      '../src/components/dashboard-poster/campaigns/new-campaign-sheet.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(src, /field\.current\?\.focus\(\)/);
  assert.doesNotMatch(src, /setAttribute\('autofocus'/);
  assert.match(src, /disabled=\{busy \|\| done \|\| !name\.trim\(\)\}/);
  assert.match(src, /if \(busy \|\| done\)/);
  assert.match(src, /setDone\(true\)/);
});
