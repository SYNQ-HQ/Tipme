import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/reports.ts).

test('G5 Reports: purple, the same in light and dark (Giving board Q1), so the frame stays light', () => {
  for (const page of [
    '/dashboard/giving/reports',
    '/dashboard/giving/reports/',
  ]) {
    assert.equal(sceneFor(page), 'purple', page);
    assert.equal(themeFor(page, 'dark'), 'light', page);
  }
});
