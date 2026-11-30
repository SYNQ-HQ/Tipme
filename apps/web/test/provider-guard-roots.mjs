import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The folders the provider-name guard (no-provider-names.test.mjs) reads, shared so other copy
// tests can check that the words they own are inside it.
const webRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(webRoot, '..', '..');
export const PROVIDER_GUARD_ROOTS = [
  join(webRoot, 'src'),
  join(repoRoot, 'packages/mail/src'),
  join(repoRoot, 'packages/contracts/src'),
];
