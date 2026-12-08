// Fixture for scripts/test-integration.test.mjs: shared cases a test file runs (like
// packages/mail/test/fixtures/health-store-cases.mjs); node reports them at this file.
import { test } from 'node:test';

export function sharedCases() {
  test('shared case', () => {});
}
