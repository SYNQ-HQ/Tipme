// Fixture for scripts/test-integration.test.mjs: top-level tests, a subtest and a suite.
import { describe, test } from 'node:test';

test('one', () => {});
test('two', async (t) => {
  await t.test('inner', () => {});
});
describe('grp', () => {
  test('three', () => {});
  test.skip('skipped', () => {});
});
