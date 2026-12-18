import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  STAGE_PICKS,
  furthestStage,
  opsStageSay,
  peopleNone,
  peopleSay,
  stageCounts,
  withStage,
} from '../src/lib/referral-stages.ts';

// The referral stage filter (owner approved 18 Dec 2026, board F1 and F2): each referral counts
// once, under the furthest stage it has reached, so the counts add up to All.

const at = '2026-12-01T09:00:00.000Z';
const row = (live, tip, qualified) => ({
  signedUpAt: at,
  pageLiveAt: live ? at : null,
  firstTipAt: tip ? at : null,
  qualifiedAt: qualified ? at : null,
});

test('the furthest stage: qualified, else first tip, else page live, else signed up', () => {
  assert.equal(furthestStage(row(false, false, false)), 'signed_up');
  assert.equal(furthestStage(row(true, false, false)), 'page_live');
  assert.equal(furthestStage(row(true, true, false)), 'first_tip');
  assert.equal(furthestStage(row(true, true, true)), 'qualified');
  // A later stage wins even when an earlier date is missing (a business verified without a page).
  assert.equal(furthestStage(row(false, true, false)), 'first_tip');
  assert.equal(furthestStage(row(false, false, true)), 'qualified');
});

test('counts put each referral under one stage, and they add up to All', () => {
  const rows = [
    row(false, false, false),
    row(false, false, false),
    row(true, false, false),
    row(true, true, false),
    row(true, true, false),
    row(true, true, false),
    row(true, true, true),
  ];
  const counts = stageCounts(rows);
  assert.deepEqual(counts, {
    all: 7,
    signed_up: 2,
    page_live: 1,
    first_tip: 3,
    qualified: 1,
  });
  assert.equal(
    counts.signed_up + counts.page_live + counts.first_tip + counts.qualified,
    counts.all,
  );
  assert.deepEqual(stageCounts([]), {
    all: 0,
    signed_up: 0,
    page_live: 0,
    first_tip: 0,
    qualified: 0,
  });
});

test('a pick keeps only its stage, in the server’s order; All keeps everyone', () => {
  const rows = [
    { ...row(true, true, false), name: 'a' },
    { ...row(false, false, false), name: 'b' },
    { ...row(true, true, false), name: 'c' },
  ];
  assert.equal(withStage(rows, 'all'), rows);
  assert.deepEqual(
    withStage(rows, 'first_tip').map((r) => r.name),
    ['a', 'c'],
  );
  assert.deepEqual(withStage(rows, 'qualified'), []);
});

test('the picks: short chip words, and the full words Ops lists', () => {
  assert.deepEqual(
    STAGE_PICKS.map((p) => [p.value, p.chip, p.full]),
    [
      ['all', 'All', 'All'],
      ['signed_up', 'Signed up', 'Signed up, page not live yet'],
      ['page_live', 'Page live', 'Page live, no tip yet'],
      ['first_tip', 'First tip', 'First tip, not qualified yet'],
      ['qualified', 'Qualified', 'Qualified'],
    ],
  );
});

test('the dashboard line says what the pick means, one or many', () => {
  assert.equal(
    peopleSay('all', 12),
    'All 12 people, newest first. Each shows once, under the furthest stage they’ve reached.',
  );
  assert.equal(
    peopleSay('signed_up', 3),
    '3 people signed up. Their page isn’t live yet.',
  );
  assert.equal(
    peopleSay('signed_up', 1),
    '1 person signed up. Their page isn’t live yet.',
  );
  assert.equal(
    peopleSay('page_live', 4),
    '4 people have a live page. No tip yet.',
  );
  assert.equal(
    peopleSay('page_live', 1),
    '1 person has a live page. No tip yet.',
  );
  assert.equal(
    peopleSay('first_tip', 5),
    '5 people got their first tip. Not qualified yet.',
  );
  assert.equal(
    peopleSay('qualified', 0),
    '0 people reached the tipping milestone.',
  );
  assert.equal(
    peopleSay('qualified', 1),
    '1 person reached the tipping milestone.',
  );
  assert.equal(
    peopleNone('qualified'),
    'People who reach the tipping milestone show here.',
  );
  assert.equal(
    peopleNone('signed_up'),
    'People who signed up but whose page isn’t live yet show here.',
  );
  assert.equal(
    peopleNone('page_live'),
    'People whose page is live but who haven’t had a tip yet show here.',
  );
  assert.equal(
    peopleNone('first_tip'),
    'People who got their first tip but haven’t qualified yet show here.',
  );
});

test('the Ops line: all of them, or how many of all at the picked stage', () => {
  assert.equal(opsStageSay('all', 7, 7), 'All 7 referrals, newest first.');
  assert.equal(opsStageSay('all', 1, 1), 'All 1 referral, newest first.');
  assert.equal(
    opsStageSay('first_tip', 2, 7),
    'Showing 2 of 7 · First tip, not qualified yet.',
  );
  assert.equal(opsStageSay('qualified', 0, 7), 'Showing 0 of 7 · Qualified.');
});
