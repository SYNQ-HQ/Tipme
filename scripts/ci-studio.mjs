#!/usr/bin/env node
// Whether a CI run needs the Page Studio render property (`e2e (studio)`: random Studio pages at
// every width, light and dark; about 6.5 runner-minutes). It runs on a pull request or push to dev
// that changes Studio code, on main and on release pull requests into main, on any other run (the
// staging deploy's), and nightly on dev with more pages (.github/workflows/studio-nightly.yml).
// Owner-approved 8 Dec 2026.
//
//   node scripts/ci-studio.mjs decide   writes full, studio, alone_shards, core_shards, core_files and
//                                       e2e_shards=[…] to GITHUB_OUTPUT
//
// A run that isn't `full` has the core browser tests in place of the numbered shards and the @alone
// jobs (scripts/ci-core.mjs).
//
// The studio entry stays one entry of the e2e job's matrix, so `needs.e2e.result` (which
// record-tested-tree checks) is 'success' only when every entry that ran passed. A run that skips
// it changed nothing the random pages run but the shared pieces in SHARED_PATHS, which their own
// specs test on every run.
// When the changed files can't be read, it runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { aloneShards, readAloneCounts } from './ci-alone.mjs';
import { coreFiles, coreShards, fullRun, readTimings } from './ci-core.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/**
 * Path prefixes that make the job run: every file the random pages run (scripts/ci-studio.test.mjs
 * follows the spec's and the lab's imports and fails on one missing here), the Studio fonts and
 * counterexamples it reads, and the job's own definition. Only SHARED_PATHS below is left out.
 */
export const STUDIO_PATHS = [
  // The style renderer and its stylesheets.
  'apps/web/src/components/studio',
  // The dev-only lab the job opens, and the public page's Studio reader.
  'apps/web/src/app/dev/studio-lab/',
  'apps/web/src/lib/public-studio.ts',
  'apps/web/public/fonts/studio/',
  // The document model, styles, limits and colours, and the contracts they import: the link limit
  // and labels (the generator's too), template wording, the tip pill's fit, the cover presets.
  'packages/contracts/src/studio-',
  'packages/contracts/src/social-links.ts',
  'packages/contracts/src/template-copy.ts',
  'packages/contracts/src/tip-pill.ts',
  'packages/contracts/src/covers.ts',
  // The Classic style's markup, and the profile pieces the styles and the lab render: avatar,
  // cover, link badges, the recipient card and the share button.
  'apps/web/src/components/profile/standard-profile.tsx',
  'apps/web/src/components/profile/link-badge.tsx',
  'apps/web/src/components/profile/cover.tsx',
  'apps/web/src/components/profile/cover-image.tsx',
  'apps/web/src/components/profile/recipient-card.tsx',
  'apps/web/src/components/avatar.tsx',
  'apps/web/src/components/share-profile.tsx',
  'apps/web/src/lib/avatar-source.ts',
  'apps/web/src/lib/own-cover.ts',
  'apps/web/src/lib/cover-view.ts',
  // The random-page generator, its seed rule and the counterexamples it replays.
  'packages/contracts/test/support/studio-arbitrary.mjs',
  'packages/contracts/test/support/pbt.mjs',
  'packages/contracts/test/fixtures/studio-regressions.json',
  // The spec and its probes.
  'tests/e2e/studio-styles-random.spec.ts',
  'tests/e2e/studio-probes.ts',
  // The job itself.
  '.github/workflows/ci.yml',
  '.github/workflows/studio-nightly.yml',
  'scripts/ci-studio.mjs',
];

/**
 * The only code the random pages run that does not make the job run: shared pieces the lab renders
 * around a Studio page, each used across the app and tested by its own specs, which run on every
 * pull request (as do the numbered shards' Studio specs). scripts/ci-studio.test.mjs follows the
 * job's imports and fails on any other file that the paths above miss.
 */
export const SHARED_PATHS = [
  // The tip form.
  'apps/web/src/components/appreciation-form.tsx',
  // The header.
  'apps/web/src/components/brand.tsx',
  // Amounts in naira.
  'apps/web/src/components/money.tsx',
  // "Report this page".
  'apps/web/src/components/report-page.tsx',
  // The e2e helpers every spec uses (the random spec takes its accessibility check).
  'tests/e2e/helpers.ts',
];

/** The e2e matrix's numbered shards; the @alone jobs and, when needed, studio follow them. */
export const NUMBERED_SHARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The compare API lists at most this many files; a list this long may be cut off. */
const COMPARE_LIMIT = 300;

export function touchesStudio(files) {
  return files.some((file) =>
    STUDIO_PATHS.some((path) => file.startsWith(path)),
  );
}

/**
 * @param {object} p
 * @param {string} p.event github.event_name
 * @param {string} p.ref github.ref
 * @param {string} [p.baseRef] github.base_ref (pull requests)
 * @param {string[] | null} p.files the changed files, or null when unknown
 */
export function studioNeeded({ event, ref, baseRef, files }) {
  if (event === 'pull_request') {
    if (baseRef === 'main') return true;
  } else if (event === 'push') {
    if (ref !== 'refs/heads/dev') return true;
  } else {
    return true;
  }
  if (!Array.isArray(files)) return true;
  return touchesStudio(files);
}

/**
 * The e2e matrix: the numbered shards, `alone-1` … `alone-N` (scripts/ci-alone.mjs) and, when
 * needed, `studio`. With `core`, the number of core jobs: `core-1` … `core-N` and `core-alone`, the
 * core files' @alone tests, instead of the whole suite.
 */
export function e2eShards(studio, alone = 1, core = 0) {
  if (core > 0)
    return [
      ...Array.from({ length: core }, (_, i) => `core-${i + 1}`),
      'core-alone',
      ...(studio ? ['studio'] : []),
    ];
  const lone = Array.from({ length: alone }, (_, i) => `alone-${i + 1}`);
  return [...NUMBERED_SHARDS, ...lone, ...(studio ? ['studio'] : [])];
}

const lines = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function gh(path, ...extra) {
  return execFileSync('gh', ['api', path, ...extra], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The run's changed files, or null when they can't be read in full. */
function changedFiles(env) {
  const repo = env.GITHUB_REPOSITORY;
  try {
    if (env.GITHUB_EVENT_NAME === 'pull_request') {
      if (!/^\d+$/.test(env.PR ?? '')) return null;
      return lines(
        gh(
          `repos/${repo}/pulls/${env.PR}/files`,
          '--paginate',
          '-q',
          '.[].filename',
        ),
      );
    }
    if (env.GITHUB_EVENT_NAME === 'push') {
      const before = env.BEFORE ?? '';
      const after = env.GITHUB_SHA ?? '';
      if (!/^[0-9a-f]{40}$/.test(before) || /^0+$/.test(before)) return null;
      if (!/^[0-9a-f]{40}$/.test(after)) return null;
      const files = lines(
        gh(
          `repos/${repo}/compare/${before}...${after}`,
          '-q',
          '.files[].filename',
        ),
      );
      return files.length >= COMPARE_LIMIT ? null : files;
    }
  } catch (error) {
    console.error(`Could not read the changed files: ${error.message}`);
  }
  return null;
}

function decide(env = process.env) {
  const event = env.GITHUB_EVENT_NAME ?? '';
  const ref = env.GITHUB_REF ?? '';
  const baseRef = env.GITHUB_BASE_REF ?? '';
  // Only a pull request into dev or a push to dev can skip; nothing else needs the file list.
  const filtered =
    (event === 'pull_request' && baseRef !== 'main') ||
    (event === 'push' && ref === 'refs/heads/dev');
  const files = filtered ? changedFiles(env) : null;
  const studio = studioNeeded({ event, ref, baseRef, files });
  const why = !filtered
    ? `${event || 'this'} run on ${baseRef || ref}: always`
    : files === null
      ? 'changed files unknown: run it'
      : studio
        ? 'Studio code changed'
        : `no Studio code among ${files.length} changed files`;
  console.log(`Page Studio random pages: ${studio ? 'run' : 'skip'} (${why}).`);
  const alone = aloneShards({
    counts: readAloneCounts(join(root, 'tests/e2e')),
    timings: readTimings(),
  });
  const full = fullRun({ event, ref, baseRef });
  const core = coreFiles(files);
  const shards = coreShards(core, readTimings());
  console.log(
    full
      ? 'Everything runs.'
      : `The core browser tests: ${core.length} files in ${shards} job(s), and their @alone tests.`,
  );
  console.log(
    `@alone tests: ${alone.shards} job(s), ~${Math.round(alone.est)} test-s` +
      (alone.unknown.length
        ? ` (${alone.unknown.length} files with no recorded time)`
        : '') +
      '.',
  );
  const out =
    `full=${full}\nstudio=${studio}\nalone_shards=${alone.shards}\n` +
    `core_shards=${shards}\ncore_files=${core.join(' ')}\n` +
    `e2e_shards=${JSON.stringify(e2eShards(studio, alone.shards, full ? 0 : shards))}\n`;
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, out);
  else process.stdout.write(out);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === 'decide') decide();
  else {
    console.error('usage: node scripts/ci-studio.mjs decide');
    process.exit(2);
  }
}
