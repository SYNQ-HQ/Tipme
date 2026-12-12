import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardLite } from '../src/lib/dashboard-lite.ts';

// Lite mode on the poster dashboard (MOTION §9): no 3D, no pit physics, no sparks.

test('dashboardLite follows the landing’s lite rules', () => {
  assert.equal(dashboardLite({ search: '', coarse: false }), false);
  assert.equal(
    dashboardLite({ search: '', coarse: false, webdriver: true }),
    true,
  );
  assert.equal(dashboardLite({ search: '?lite=1', coarse: false }), true);
  assert.equal(
    dashboardLite({ search: '?lite=0', coarse: false, webdriver: true }),
    false,
  );
  assert.equal(
    dashboardLite({ search: '', coarse: false, saveData: true }),
    true,
  );
  assert.equal(
    dashboardLite({ search: '', coarse: true, hardwareConcurrency: 4 }),
    true,
  );
});
