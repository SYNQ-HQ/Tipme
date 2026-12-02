import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkRoles, type CareerRole } from './role-file.ts';

export type { CareerRole, CareerSection } from './role-file.ts';

/**
 * Open roles: one Markdown file each in apps/web/content/careers, which the owner edits on GitHub
 * (how-to in that folder's README.md). A new role is a new file; no code changes. Candidates
 * apply by email, so TipMe stores no applicant data.
 *
 * Read from disk on the server. The files reach the self-hosted standalone build through
 * `outputFileTracingIncludes` in next.config.ts, and the server runs from apps/web (next start,
 * and the standalone server.js, which changes into its own apps/web folder), so the folder is
 * found from the working directory. A file with a problem stops the build with the checks'
 * message (the same checks run as a test on every pull request).
 */
export function careersDir(): string {
  const here = join(
    /* turbopackIgnore: true */ process.cwd(),
    'content',
    'careers',
  );
  // A test run from the repository root.
  const fromRoot = join(
    /* turbopackIgnore: true */ process.cwd(),
    'apps',
    'web',
    'content',
    'careers',
  );
  return existsSync(here) || !existsSync(fromRoot) ? here : fromRoot;
}

export function loadRoles(dir: string): CareerRole[] {
  const files = readdirSync(dir)
    .filter((name) => /\.md$/i.test(name) && name.toLowerCase() !== 'readme.md')
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
  const { roles, problems } = checkRoles(files);
  if (problems.length)
    throw new Error(
      `The careers role files need fixing (apps/web/content/careers):\n${problems.join('\n')}`,
    );
  return roles;
}

let cached: CareerRole[] | undefined;

/** The roles, read once per server process (a deploy brings any edit). */
export function careerRoles(): readonly CareerRole[] {
  cached ??= loadRoles(careersDir());
  return cached;
}
