import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// The e2e suite's UI checks (axe and exact-look assertions) sit behind one switch, TIPME_UI_CHECKS
// (tests/e2e/ui-checks.ts). The owner turned them off while the UI is redone (10 Dec 2026): "We
// should ignore for now even. We have no idea how the final ui would be yet." Turning them back on
// is one line in ci.yml's e2e env: TIPME_UI_CHECKS: enforce.

async function load(t) {
  try {
    return await import('../tests/e2e/ui-checks.ts');
  } catch (error) {
    // On CI a Node that can't load .ts would turn this test into a silent skip: fail there instead.
    if (error.code !== 'ERR_UNKNOWN_FILE_EXTENSION' || process.env.CI)
      throw error;
    t.skip('this Node cannot load .ts files');
    return null;
  }
}

test('the UI checks are ignored unless TIPME_UI_CHECKS is exactly enforce', async (t) => {
  const checks = await load(t);
  if (!checks) return;
  assert.equal(checks.uiChecks(undefined), 'ignore');
  assert.equal(checks.uiChecks(''), 'ignore');
  assert.equal(checks.uiChecks('ignore'), 'ignore');
  // Anything else is a typo, not a request: the revamp default stays.
  assert.equal(checks.uiChecks('ENFORCE'), 'ignore');
  assert.equal(checks.uiChecks('enforce'), 'enforce');
});

test('the switch reads TIPME_UI_CHECKS', async (t) => {
  const checks = await load(t);
  if (!checks) return;
  assert.equal(checks.UI_CHECKS, checks.uiChecks(process.env.TIPME_UI_CHECKS));
});

test("ci.yml's e2e job documents the line that turns the UI checks back on, and leaves them off", () => {
  const ci = readFileSync(
    new URL('../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  );
  const lines = ci.split('\n').filter((l) => l.includes('TIPME_UI_CHECKS'));
  assert.ok(
    lines.some((l) => /^\s*#\s*TIPME_UI_CHECKS: enforce$/.test(l)),
    'a commented-out TIPME_UI_CHECKS: enforce line',
  );
  // During the revamp nothing sets it: every mention is a comment.
  for (const line of lines) assert.match(line, /^\s*#/, line.trim());
});
