import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/codes.ts).

test('G10 Print your codes: lilac like My QR, the same in light and dark (board Q1), so the frame stays light', () => {
  for (const page of [
    '/dashboard/giving/codes/print',
    '/dashboard/giving/codes/print/',
  ]) {
    assert.equal(sceneFor(page), 'lilac', page);
    assert.equal(themeFor(page, 'dark'), 'light', page);
  }
  // The Business print page is still today's.
  assert.equal(sceneFor('/dashboard/business/codes/print'), null);
});
