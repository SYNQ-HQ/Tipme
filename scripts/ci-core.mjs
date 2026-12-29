#!/usr/bin/env node
// How much of the browser suite a CI run needs (owner, 28 Dec 2026: "eliminate" the checks that make
// a pull request take 16 to 60 minutes). On the way into main, and in the staging deploy's own run,
// everything. On any other pull request, and on a push to dev whose tree no pull request tested, the
// core tests: paying, withdrawing and signing in, plus the browser tests the pull request changes.
// The whole suite and the load test also run every night on dev (.github/workflows/e2e-nightly.yml).
//
//   node scripts/ci-core.mjs files   prints CORE_FILES (space separated), one per line, each checked
//
// scripts/ci-studio.mjs decide plans the jobs, before anything is installed: Node built-ins only.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { median } from './shard-plan.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/** Money and sign-in, today's screens and the redesigned ones. */
export const CORE_SPECS = [
  // Signing in and up, and getting back in.
  'accounts',
  'sign-in-code-lockout',
  'sign-in-before-hydration',
  'recovery',
  'dashboard-redesign-signin',
  'dashboard-redesign-signup',
  // Paying, refunding, and the emergency stop.
  'checkout',
  'hosted-checkout-page',
  'own-checkout-pay',
  'dashboard-redesign-pay',
  'tip-refund',
  'live-payments-hold',
  'pro-buy',
  'giving-gift',
  // Getting the money out.
  'get-paid',
  'withdraw',
  'withdrawal-controls',
  'dashboard-redesign-withdraw',
  'you-collect-journey',
  'business-money',
].map((name) => `tests/e2e/${name}.spec.ts`);

/** At most this many core jobs, for a pull request that changes very many browser tests. */
export const MAX_CORE_SHARDS = 8;
/** Recorded test-seconds per core job: about 4 minutes of tests after setup and the web build. */
const JOB_SECONDS = 450;
/** A file's weight when no file has a recorded time. */
const FALLBACK_SECONDS = 30;

/** A spec file name that may reach Playwright's command line. */
const SPEC = /^tests\/e2e\/(?:[\w-]+\/)*[\w.-]+\.spec\.ts$/;

/** Whether a run tests everything. */
export function fullRun({ event, ref, baseRef }) {
  if (event === 'pull_request') return baseRef === 'main';
  if (event === 'push') return ref !== 'refs/heads/dev';
  return true;
}

/** The core tests and the changed ones that are still on disk; `changed` null means unknown. */
export function coreFiles(
  changed,
  onDisk = (file) => existsSync(join(root, file)),
) {
  const added = (changed ?? []).filter(
    (file) => SPEC.test(file) && onDisk(file),
  );
  return [...new Set([...CORE_SPECS, ...added])];
}

/** How many jobs those files need, by recorded time (scripts/timings/e2e.json). */
export function coreShards(files, timings) {
  const recorded = new Map();
  for (const [key, { seconds }] of Object.entries(timings.files ?? {})) {
    const [project, file] = key.split('|');
    // @alone tests have a job of their own.
    if (project === 'desktop-alone' || !(seconds > 0)) continue;
    recorded.set(file, (recorded.get(file) ?? 0) + seconds);
  }
  const usual = median([...recorded.values()]) ?? FALLBACK_SECONDS;
  const total = files.reduce(
    (sum, file) =>
      sum + (recorded.get(file.replace(/^tests\/e2e\//, '')) ?? usual),
    0,
  );
  return Math.min(MAX_CORE_SHARDS, Math.max(1, Math.ceil(total / JOB_SECONDS)));
}

/** The timings the plan reads. */
export const readTimings = () =>
  JSON.parse(readFileSync(join(root, 'scripts/timings/e2e.json'), 'utf8'));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = (process.env.CORE_FILES ?? '').split(' ').filter(Boolean);
  const bad = files.filter(
    (file) => !SPEC.test(file) || !existsSync(join(root, file)),
  );
  if (process.argv[2] !== 'files' || files.length === 0 || bad.length > 0) {
    console.error(
      bad.length > 0
        ? `not a browser test here: ${bad.join(', ')}`
        : 'usage: CORE_FILES="tests/e2e/…" node scripts/ci-core.mjs files',
    );
    process.exit(2);
  }
  console.log(files.join('\n'));
}
