import path from 'node:path';
import base from '../../playwright.config';

/** Lab LCP sample (`pnpm perf:lab`, after `pnpm test:e2e` has built the stack). Not a field measurement. */
const root = path.resolve(__dirname, '../..');
export default {
  ...base,
  testDir: __dirname,
  testMatch: 'lcp.spec.ts',
  // Not the base config's shard reporter: its path is relative to the repo root, and a lab sample
  // is never sharded.
  reporter: 'list',
  globalSetup: path.join(root, 'tests/e2e/global-setup.ts'),
  // The phone-sized project, without its @mobile filter: the lab sample is not tagged.
  projects: [{ ...base.projects![1], grep: undefined }],
  webServer: (base.webServer as { cwd?: string }[]).map((server) => ({
    ...server,
    cwd: path.join(root, server.cwd ?? '.'),
  })),
};
