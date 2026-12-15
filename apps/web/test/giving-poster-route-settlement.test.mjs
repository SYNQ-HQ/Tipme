import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/settlement.ts).

test('G6 Settlement: purple, its withdraw sheet on the theme’s colours, so built for light and dark', () => {
  for (const page of [
    '/dashboard/giving/settlement',
    '/dashboard/giving/settlement/',
  ]) {
    assert.equal(sceneFor(page), 'purple', page);
    assert.equal(themeFor(page, 'dark'), 'dark', page);
    assert.equal(themeFor(page, 'light'), 'light', page);
  }
});
