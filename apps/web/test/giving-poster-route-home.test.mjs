import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/home.ts).

test('G1 Giving home: ink (Giving board Q1), the same in light and dark, so the frame stays light', () => {
  for (const page of ['/dashboard/giving', '/dashboard/giving/']) {
    assert.equal(sceneFor(page), 'ink', page);
    assert.equal(themeFor(page, 'dark'), 'light', page);
  }
});
