#!/usr/bin/env node
// Whether a CI run needs the Page Studio render property (`e2e (studio)`: random Studio pages at
// every width, light and dark; about 6.5 runner-minutes). It runs on a pull request or push to dev
// that changes Studio code, on main and on release pull requests into main, on any other run (the
// staging deploy's), and nightly on dev with more pages (.github/workflows/studio-nightly.yml).
// Owner-approved 8 Dec 2026.
//
//   node scripts/ci-studio.mjs decide   writes studio=true|false and e2e_shards=[…] to GITHUB_OUTPUT
//
// The studio entry stays one entry of the e2e job's matrix, so `needs.e2e.result` (which
// record-tested-tree checks) is 'success' only when every entry that ran passed. A run that skips
// it changed no Studio code, so the tree it records was tested as far as this job could test it.
// When the changed files can't be read, it runs.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Path prefixes that make the job run: what the random-page job is built from and named for Studio
 * (scripts/ci-studio.test.mjs derives them from the spec's and the lab's imports), the Studio fonts
 * and counterexamples it reads, and the job's own definition. Shared code the lab also renders (the
 * tip form, money, the header) is not here: the numbered shards' Studio specs run on every pull
 * request, and the nightly and main runs cover the rest.
 */
export const STUDIO_PATHS = [
  // The style renderer and its stylesheets.
  'apps/web/src/components/studio',
  // The dev-only lab the job opens, and the public page's Studio reader.
  'apps/web/src/app/dev/studio-lab/',
  'apps/web/src/lib/public-studio.ts',
  'apps/web/public/fonts/studio/',
  // The document model, styles, limits and colours.
  'packages/contracts/src/studio-',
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

/** The e2e matrix without the studio entry: ten numbered shards and the @alone tests. */
export const E2E_SHARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 'alone'];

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

export function e2eShards(studio) {
  return studio ? [...E2E_SHARDS, 'studio'] : [...E2E_SHARDS];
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
  const out = `studio=${studio}\ne2e_shards=${JSON.stringify(e2eShards(studio))}\n`;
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
