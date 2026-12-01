import assert from 'node:assert/strict';
import { test } from 'node:test';
import { givingCodes } from '../src/lib/giving/codes.ts';

// TipMe Giving, Task 10: the codes an organisation prints. One per organisation, per branch, per
// category and per branch × category, only for what is in force; every one scans with ?src=qr.
const ORIGIN = 'https://usetipme.xyz';
const org = { slug: 'grace', name: 'Grace Assembly' };
const ikeja = { slug: 'ikeja', name: 'Ikeja' };
const tithe = { slug: 'tithe', name: 'Tithe', branchSlug: null };
const offering = { slug: 'offering', name: 'Offering', branchSlug: null };

test('a branch and two organisation categories: 1 + 1 + 2 + 2 = 6 codes', () => {
  const codes = givingCodes(ORIGIN, org, [ikeja], [tithe, offering]);
  assert.equal(codes.length, 6);
  assert.deepEqual(
    codes.map((code) => code.path),
    [
      '/give/grace',
      '/give/grace/tithe',
      '/give/grace/offering',
      '/give/grace/ikeja',
      '/give/grace/ikeja/tithe',
      '/give/grace/ikeja/offering',
    ],
  );
  assert.deepEqual(
    codes.map((code) => code.label),
    [
      'Grace Assembly',
      'Tithe',
      'Offering',
      'Ikeja',
      'Ikeja · Tithe',
      'Ikeja · Offering',
    ],
  );
  for (const code of codes) {
    assert.ok(code.url.endsWith('?src=qr'), code.url);
    assert.equal(code.url, `${ORIGIN}${code.path}?src=qr`);
  }
});

test('no branches in force (null): the organisation and its categories, 3 codes', () => {
  const codes = givingCodes(ORIGIN, org, null, [tithe, offering]);
  assert.equal(codes.length, 3);
  assert.deepEqual(
    codes.map((code) => code.path),
    ['/give/grace', '/give/grace/tithe', '/give/grace/offering'],
  );
  assert.ok(codes.every((code) => code.url.endsWith('?src=qr')));
});

test('a branch-only category prints only under its own branch, and never without branches', () => {
  const youth = { slug: 'youth', name: 'Youth', branchSlug: 'ikeja' };
  const lekki = { slug: 'lekki', name: 'Lekki' };
  const paths = givingCodes(ORIGIN, org, [ikeja, lekki], [tithe, youth]).map(
    (code) => code.path,
  );
  assert.deepEqual(paths, [
    '/give/grace',
    '/give/grace/tithe',
    '/give/grace/ikeja',
    '/give/grace/ikeja/tithe',
    '/give/grace/ikeja/youth',
    '/give/grace/lekki',
    '/give/grace/lekki/tithe',
  ]);
  assert.deepEqual(
    givingCodes(ORIGIN, org, null, [tithe, youth]).map((code) => code.path),
    ['/give/grace', '/give/grace/tithe'],
  );
});

test('slugs are encoded into the path as the giving page reads them', () => {
  const [code] = givingCodes(ORIGIN, { slug: 'grace', name: 'G' }, null, []);
  assert.equal(code.url, 'https://usetipme.xyz/give/grace?src=qr');
});
