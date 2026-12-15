import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardLite, hasWebGL } from '../src/lib/dashboard-lite.ts';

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

test('hasWebGL: checked before three.js is fetched, and the probe context is let go', () => {
  let lost = 0;
  const gl = {
    getExtension: (name) =>
      name === 'WEBGL_lose_context' ? { loseContext: () => (lost += 1) } : null,
  };
  const doc = (context) => ({
    createElement: () => ({ getContext: () => context }),
  });
  assert.equal(hasWebGL(doc(gl)), true);
  assert.equal(lost, 1);
  assert.equal(hasWebGL(doc(null)), false);
  assert.equal(
    hasWebGL({
      createElement: () => ({
        getContext: () => {
          throw new Error('blocked');
        },
      }),
    }),
    false,
  );
});
