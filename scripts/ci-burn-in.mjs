#!/usr/bin/env node
// Plans the e2e burn-in (each changed spec file five times, no retries) over parallel CI jobs by
// recorded time (scripts/timings/e2e.json, docs/runbooks/ci-shard-timings.md).
//
//   node scripts/ci-burn-in.mjs plan    prints count, shards, suite_shards, alone_shards for GITHUB_OUTPUT
//   node scripts/ci-burn-in.mjs files   prints every changed spec file, one per line, after checking each
//   node scripts/ci-burn-in.mjs changed prints the changed spec files to burn in, one per line: SPECS
//                                       less those whose edit since BASE is only comments or whitespace,
//                                       and, on a release/* branch into dev, less those only its merge
//                                       commits brought in (HEAD_REF, BASE_REF, HEAD_SHA)
//
// Both read the space-separated changed spec files from SPECS. `plan` also reads BASE_REF, the
// pull request's target branch: a release PR into main plans 0 entries, as every spec in it was
// already burnt in on its way into dev (owner decision, 15 Nov 2026). CI_TIMINGS overrides the
// timings file (tests only).
//
// Entries are numbered suite shares ("1".."B": pnpm test:e2e <files> --shard=i/B) and @alone
// shares ("alone-1".."alone-A": pnpm test:e2e --alone <files> --shard=a/A). Every entry gets every
// changed file; the projects in playwright.config.ts choose its tests, and the shard reporter
// (ci-shard-reporter.mjs) keeps each test's five repeats in one job. Longest entry first, so it
// takes the first free runner.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { median } from './shard-plan.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/** As many entries as the e2e suite has shards and more, so a merge train fits in 40 minutes. */
export const MAX_SHARDS = 12;
/**
 * Entries on a normal pull request: the runners that static, unit, security and load free in the
 * first five minutes, under the account's 20 concurrent jobs.
 */
export const NORMAL_ENTRIES = 4;
/** Test-seconds per suite entry on a normal pull request: about 5 minutes on 2 workers. */
export const SUITE_BUDGET = 600;
/** Test-seconds per suite entry past the normal budget (merge trains): about 13 minutes. */
export const TRAIN_BUDGET = 1500;
/** Test-seconds per @alone entry (one worker): 20 minutes. */
export const ALONE_BUDGET = 1200;
const REPEATS = 5;
/** A changed file with no recorded time when no file has one: about today's median. */
const FALLBACK_FILE_SECONDS = 30;
const FALLBACK_ALONE_SECONDS = 20;

/** The summary line for a release PR into main. */
export const RELEASE_SKIP_NOTE =
  'Release PR into main: burn-in skipped; specs were burnt in on dev';

/** The summary line for a release branch into dev, before the specs it leaves out. */
export const RELEASE_MERGED_NOTE =
  'Release branch into dev: not burnt in (brought in by merge commits, burnt in on their own PRs):';

/** A changed file name that may reach Playwright's command line. */
const SPEC = /^tests\/e2e\/(?:[\w-]+\/)*[\w.-]+\.spec\.ts$/;

/** Whether a spec file has @alone tests (checked against Playwright's own list by a test). */
export function hasAlone(text) {
  return text.includes('@alone');
}

/**
 * @param {object} p
 * @param {string[]} p.specs changed spec files (repository paths)
 * @param {{files: Record<string, {seconds: number}>}} p.timings
 * @param {(file: string) => string} p.readText
 * @param {boolean} [p.release] a release PR into main
 */
export function planBurnIn({ specs, timings, readText, release = false }) {
  const none = {
    entries: [],
    suite: 0,
    alone: 0,
    est: 0,
    aloneEst: 0,
    predicted: {},
  };
  if (release || specs.length === 0) return none;
  const recorded = timings.files ?? {};
  const suiteFiles = new Map();
  const aloneFiles = new Map();
  for (const [key, { seconds } = {}] of Object.entries(recorded)) {
    // 0 s (a file whose tests were all skipped in the refresh, or under 0.05 s), a negative or a
    // missing time is unusable: the file weighs the median, like a file with no record.
    if (!(Number.isFinite(seconds) && seconds > 0)) continue;
    const [project, file] = key.split('|');
    const into = project === 'desktop-alone' ? aloneFiles : suiteFiles;
    into.set(file, (into.get(file) ?? 0) + seconds);
  }
  const medianSuite = median([...suiteFiles.values()]) ?? FALLBACK_FILE_SECONDS;
  const medianAlone =
    median([...aloneFiles.values()]) ?? FALLBACK_ALONE_SECONDS;
  let est = 0;
  let aloneEst = 0;
  let anyAlone = false;
  for (const spec of specs) {
    const file = spec.replace(/^tests\/e2e\//, '');
    est += REPEATS * (suiteFiles.get(file) ?? medianSuite);
    if (hasAlone(readText(spec))) {
      anyAlone = true;
      aloneEst += REPEATS * (aloneFiles.get(file) ?? medianAlone);
    }
  }
  const alone = anyAlone
    ? Math.min(4, Math.max(1, Math.ceil(aloneEst / ALONE_BUDGET)))
    : 0;
  // With a changed spec the estimate is positive, so there is at least one suite entry:
  // e2e-burn-in passes when the plan has none. (An entry that gets no tests, for an @alone-only
  // file, is legitimate: P2 allows an empty share when there are fewer units than shards.)
  if (!(Number.isFinite(est) && est > 0))
    throw new Error(`burn-in estimate ${est} for ${specs.join(' ')}`);
  let suite;
  if (est <= (NORMAL_ENTRIES - alone) * TRAIN_BUDGET)
    suite = Math.min(
      Math.max(1, NORMAL_ENTRIES - alone),
      Math.max(1, Math.ceil(est / SUITE_BUDGET)),
    );
  else suite = Math.min(MAX_SHARDS - alone, Math.ceil(est / TRAIN_BUDGET));
  const predicted = {};
  const order = [];
  for (let i = 1; i <= suite; i++) {
    predicted[String(i)] = est / suite;
    order.push({ entry: String(i), kind: 0, index: i });
  }
  for (let i = 1; i <= alone; i++) {
    predicted[`alone-${i}`] = aloneEst / alone;
    order.push({ entry: `alone-${i}`, kind: 1, index: i });
  }
  order.sort(
    (a, b) =>
      predicted[b.entry] - predicted[a.entry] ||
      a.kind - b.kind ||
      a.index - b.index,
  );
  return {
    entries: order.map((o) => o.entry),
    suite,
    alone,
    est,
    aloneEst,
    predicted,
  };
}

// Comment-only and whitespace-only edits (draft #393 changed only comments in three specs and still
// planned about 2,890 test-seconds). Such a file runs exactly as before, so it is not burnt in. Two
// checks must both agree, and anything either is unsure of is burnt in:
//   1. `git diff -w`, with comment lines (and blank lines) left out, removes and adds the same text
//      once whitespace is dropped: what is left is a re-wrap at most. A comment after code on the
//      same line is not a comment line, so it counts as a change.
//   2. The file's code tokens, outside comments and whitespace, are the same before and after.
//      Strings, templates and regular expressions are whole tokens, so whitespace or `//` inside
//      one is part of the code (`git diff -w` alone would miss a space dropped from a string).

const REGEX_AFTER_WORD = new Set([
  'return',
  'typeof',
  'instanceof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'yield',
  'await',
]);
const REGEX_AFTER_PUNCT = new Set([...'(,=:[!&|?{};+-*%<>~^}']);

/**
 * The file's code as tokens: words, single punctuation marks, and strings, templates (cut at each
 * `${` and its `}`) and regular expressions whole. Comments and whitespace are left out. Null when
 * the text ends inside a string, template, regex or comment: unsure.
 */
export function codeTokens(text) {
  const tokens = [];
  /** One counter per open `${`: the `{` nesting inside that template expression. */
  const templates = [];
  let i = 0;
  const n = text.length;
  const regexAllowed = () => {
    const last = tokens.at(-1);
    if (last === undefined) return true;
    if (last.endsWith('${')) return true;
    if (REGEX_AFTER_WORD.has(last)) return true;
    // TypeScript's non-null `x!` (after a word, `)` or `]`) ends a value, as `x` would.
    if (last === '!') {
      const before = tokens.at(-2);
      if (
        before !== undefined &&
        !REGEX_AFTER_WORD.has(before) &&
        (/^[\w$]+$/.test(before) || before === ')' || before === ']')
      )
        return false;
    }
    return last.length === 1 && REGEX_AFTER_PUNCT.has(last);
  };
  /** Reads template text from i (just past '`' or a closing '}') up to '`' or '${'. */
  const templateRun = (start) => {
    while (i < n) {
      const c = text[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '`') {
        i += 1;
        tokens.push(text.slice(start, i));
        return true;
      }
      if (c === '$' && text[i + 1] === '{') {
        i += 2;
        tokens.push(text.slice(start, i));
        templates.push(0);
        return true;
      }
      i += 1;
    }
    return false;
  };
  while (i < n) {
    const c = text[i];
    const next = text[i + 1];
    if (/\s/.test(c)) {
      i += 1;
    } else if (c === '/' && next === '/') {
      while (i < n && text[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return null;
      i = end + 2;
    } else if (c === "'" || c === '"') {
      const start = i;
      i += 1;
      while (i < n && text[i] !== c) {
        if (text[i] === '\n') return null;
        i += text[i] === '\\' ? 2 : 1;
      }
      if (i >= n) return null;
      i += 1;
      tokens.push(text.slice(start, i));
    } else if (c === '`') {
      const start = i;
      i += 1;
      if (!templateRun(start)) return null;
    } else if (c === '}' && templates.length && templates.at(-1) === 0) {
      templates.pop();
      const start = i;
      i += 1;
      if (!templateRun(start)) return null;
    } else if (c === '/' && regexAllowed()) {
      const start = i;
      let inClass = false;
      i += 1;
      for (;;) {
        if (i >= n || text[i] === '\n') return null;
        const r = text[i];
        if (r === '\\') i += 2;
        else {
          i += 1;
          if (r === '[') inClass = true;
          else if (r === ']') inClass = false;
          else if (r === '/' && !inClass) break;
        }
      }
      while (i < n && /[a-z]/i.test(text[i])) i += 1;
      tokens.push(text.slice(start, i));
    } else if (/[\w$]/.test(c)) {
      const start = i;
      while (i < n && /[\w$]/.test(text[i])) i += 1;
      tokens.push(text.slice(start, i));
    } else {
      if (templates.length) {
        if (c === '{') templates[templates.length - 1] += 1;
        else if (c === '}') templates[templates.length - 1] -= 1;
      }
      tokens.push(c);
      i += 1;
    }
  }
  return templates.length ? null : tokens;
}

const COMMENT_LINE = /^(\/\/|\/\*|\*)/;

/**
 * Whether a `git diff -w -U0` of one file removes and adds the same text once comment lines, blank
 * lines and whitespace are left out.
 */
export function diffIsRewrapOrComments(diff) {
  const side = { '-': '', '+': '' };
  for (const line of diff.split('\n')) {
    const mark = line[0];
    if (mark !== '-' && mark !== '+') continue;
    if (line.startsWith('--- ') || line.startsWith('+++ ')) continue;
    const content = line.slice(1).trim();
    if (content === '' || COMMENT_LINE.test(content)) continue;
    side[mark] += content.replace(/\s+/g, '');
  }
  return side['-'] === side['+'];
}

/** Both checks above: true only when the edit is surely comments or whitespace alone. */
export function onlyCommentsOrWhitespace({ before, after, diff }) {
  if (!diffIsRewrapOrComments(diff)) return false;
  const was = codeTokens(before);
  const now = codeTokens(after);
  if (!was || !now || was.length !== now.length) return false;
  return was.every((token, index) => token === now[index]);
}

/**
 * Splits the changed spec files into those to burn in and those whose edit since `base` is only
 * comments or whitespace. `git(...args)` returns git's output and throws when git fails. A file
 * missing at `base` (new, or renamed: its imports may now mean other files) is burnt in, as is any
 * file git can't compare.
 */
export function changedSpecs({ base, specs, git }) {
  const burn = [];
  const skipped = [];
  for (const spec of specs) {
    let quiet = false;
    try {
      quiet = onlyCommentsOrWhitespace({
        before: git('show', `${base}:${spec}`),
        after: git('show', `HEAD:${spec}`),
        diff: git(
          'diff',
          '-w',
          '-U0',
          '--no-color',
          '--no-ext-diff',
          base,
          'HEAD',
          '--',
          spec,
        ),
      });
    } catch {
      quiet = false;
    }
    (quiet ? skipped : burn).push(spec);
  }
  return { burn, skipped };
}

/**
 * A release branch into dev (head `release/...`, base `dev`): it combines pull requests that each
 * passed the burn-in on their own, merged in with merge commits (owner decision, 14 Dec 2026, after
 * #486's burn-in of 18 such PRs ran out of time). Every other PR is burnt in as before.
 */
export function isReleaseIntoDev(headRef, baseRef) {
  return (
    typeof headRef === 'string' &&
    /^release\/./.test(headRef) &&
    baseRef === 'dev'
  );
}

/**
 * On a release branch into dev, splits the changed spec files into those the branch's own commits
 * touched (`git log --first-parent --no-merges base..head`: burnt in) and those only its merge
 * commits brought in (left out). `head` must be the pull request's head commit, not CI's merge
 * commit. When git fails (an unknown commit, no history) every spec is burnt in.
 */
export function releaseOwnSpecs({ base, head, specs, git }) {
  let own;
  try {
    own = new Set(
      git(
        'log',
        '--first-parent',
        '--no-merges',
        '--name-only',
        '--format=',
        `${base}..${head}`,
        '--',
        'tests/e2e/*.spec.ts',
      )
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    );
  } catch {
    return { burn: [...specs], skipped: [] };
  }
  const burn = [];
  const skipped = [];
  for (const spec of specs) (own.has(spec) ? burn : skipped).push(spec);
  return { burn, skipped };
}

function specs() {
  return (process.env.SPECS ?? '').split(/\s+/).filter(Boolean);
}

function summarise(line) {
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  console.error(line);
}

function main([command]) {
  if (command === 'plan') {
    const release = process.env.BASE_REF === 'main';
    if (release) summarise(RELEASE_SKIP_NOTE);
    const timings = JSON.parse(
      readFileSync(
        process.env.CI_TIMINGS || join(root, 'scripts/timings/e2e.json'),
        'utf8',
      ),
    );
    const plan = planBurnIn({
      specs: specs(),
      timings,
      readText: (file) => readFileSync(join(root, file), 'utf8'),
      release,
    });
    if (plan.entries.length)
      summarise(
        `Burn-in plan: ${plan.entries.length} entries, longest first: ` +
          plan.entries
            .map((e) => `${e} (~${Math.round(plan.predicted[e])} test-s)`)
            .join(', ') +
          `; suite ${Math.round(plan.est)} test-s over ${plan.suite}, @alone ${Math.round(plan.aloneEst)} over ${plan.alone}`,
      );
    const lines =
      `count=${plan.entries.length}\nshards=${JSON.stringify(plan.entries)}\n` +
      `suite_shards=${plan.suite}\nalone_shards=${plan.alone}\n`;
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, lines);
    else process.stdout.write(lines);
    return 0;
  }
  if (command === 'changed') {
    let list = specs();
    const base = process.env.BASE ?? '';
    const git = (...args) =>
      execFileSync('git', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 16 * 1024 * 1024,
      });
    // Without the PR's head commit (CI checks out a merge commit) the narrowing is unsure: skipped.
    const head = process.env.HEAD_SHA ?? '';
    if (
      base &&
      head &&
      isReleaseIntoDev(process.env.HEAD_REF, process.env.BASE_REF)
    ) {
      const own = releaseOwnSpecs({ base, head, specs: list, git });
      summarise(`${RELEASE_MERGED_NOTE} ${own.skipped.join(' ') || '(none)'}`);
      list = own.burn;
    }
    const { burn, skipped } = base
      ? changedSpecs({ base, specs: list, git })
      : { burn: list, skipped: [] };
    if (skipped.length)
      summarise(
        `Not burnt in (only comments or whitespace changed): ${skipped.join(' ')}`,
      );
    process.stdout.write(burn.map((file) => `${file}\n`).join(''));
    return 0;
  }
  if (command === 'files') {
    const files = specs();
    const bad = files.filter((file) => !SPEC.test(file) || file.includes('..'));
    if (bad.length) {
      console.error(`not a spec file under tests/e2e: ${bad.join(' ')}`);
      return 2;
    }
    process.stdout.write(files.map((file) => `${file}\n`).join(''));
    return 0;
  }
  console.error(
    'usage: ci-burn-in.mjs plan | files | changed  (SPECS, and BASE for changed, in the environment)',
  );
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
