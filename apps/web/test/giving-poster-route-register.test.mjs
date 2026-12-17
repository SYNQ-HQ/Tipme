import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneFor, themeFor } from '../src/lib/dashboard-nav.ts';

// The frame around one Giving poster screen (lib/giving-poster-routes/register.ts).

test('G8 Register an organisation: the calm base scene, built for light and dark', () => {
  for (const page of [
    '/dashboard/giving/register',
    '/dashboard/giving/register/',
  ]) {
    assert.equal(sceneFor(page), null, page);
    assert.equal(themeFor(page, 'dark'), 'dark', page);
    assert.equal(themeFor(page, 'light'), 'light', page);
  }
});
