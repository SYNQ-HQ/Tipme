// Fixture for scripts/test-integration.test.mjs: a file whose process exits part-way. Node drops
// its buffered results and reports one pass named after the file, with exit code 0.
import { test } from 'node:test';

test('first', () => {});
test('second exits the process', () => {
  process.exit(0);
});
test('third never runs', () => {});
