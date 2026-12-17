import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/gift.ts).

test('G4 Gift detail: the calm base scene, built for light and dark', () => {
  for (const page of [
    '/dashboard/giving/gifts/abc',
    '/dashboard/giving/gifts/abc/',
  ]) {
    assert.equal(sceneFor(page), null, page);
    assert.equal(themeFor(page, 'dark'), 'dark', page);
    assert.equal(themeFor(page, 'light'), 'light', page);
  }
});
