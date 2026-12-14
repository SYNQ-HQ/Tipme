# Runbook: CI shards dealt by recorded time

CI splits the slow suites over parallel jobs by how long each test took in recent green runs, not by
count or file position, so the jobs finish close together. This page says how that works, how to read
it, when to refresh the recorded times, and how to roll it back.

## What is split, and how

| Suite                                     | Jobs                                    | Unit dealt                                                                                                                                          | Code                                                                           |
| ----------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| e2e, numbered shards                      | `e2e (1)` to `e2e (10)`                 | One spec file in one project. A file heavier than half a fair share is split by test, unless it is serial                                           | `scripts/ci-shard-reporter.mjs` (a Playwright reporter), `scripts/run-e2e.mjs` |
| e2e, `@alone` tests                       | `e2e (alone-1)` … `e2e (alone-N)`       | N from 1 to 4 by recorded time (`scripts/ci-alone.mjs`); whole files, one test at a time in each job                                                | `scripts/run-e2e.mjs`, `scripts/ci-alone.mjs`                                  |
| e2e, Page Studio render tests             | `e2e (studio)`                          | Not split. Joins the matrix only when needed (below)                                                                                                | `scripts/ci-studio.mjs`                                                        |
| integration                               | `integration (1)` to `integration (4)`  | One test file; each shard runs its own explicit file list                                                                                           | `scripts/test-integration.mjs`                                                 |
| e2e burn-in (changed spec files, 5 times) | `e2e-burn-in-shard (1)`, `(alone-1)`, … | As the numbered shards, and each test's five repeats always stay in one job. At most 4 entries on a normal pull request; up to 12 for a merge train | `scripts/ci-burn-in.mjs`                                                       |

The packing is longest first: each unit goes into the least-loaded shard (`scripts/shard-plan.mjs`). The
weights come from the committed files `scripts/timings/e2e.json` and `scripts/timings/integration.json`.
Every shard computes the same plan from the same commit, arguments and timings, and prints its
fingerprint (the plan digest).

## The checks that keep a split complete

A wrong plan must fail loudly, never leave tests unrun on a green run.

- **P1, before anything runs:** the plan holds every test (e2e) or every integration file exactly once.
  Otherwise the shard fails with `time-shard: plan holds k of T tests` or `integration plan: the union
…`.
- **P2, after the shard runs:** every planned test ended, or every assigned integration file reported a
  test of its own, and nothing else did. Each shard writes a ledger (`e2e-ledger/`, `integration-ledger/`)
  of what it planned and ran. Node's own pass for a file that reported no test (it has none, or its
  process exited part-way; the ledger marks it `"real": false`) does not count, so such a file fails P2.
- **P3, burn-in:** with `--repeat-each=5`, every planned test has all five repeats in this job.
- **The reporter ran:** a sharded e2e stage with no ledger fails with "the shard reporter did not run".
  A `--reporter` flag replaces the config's reporters and would bring back Playwright's own split, so
  CI's e2e commands must not use one (a unit test checks; so is `--last-failed`).
- **Across shards, in the `unit` job:** `scripts/e2e-sharding.test.mjs` lists CI's numbered shards as
  separate processes, exactly as CI runs them, and checks their union is the whole suite with one
  digest. These tests are never path-filtered.

Stale or missing timings make shards uneven, never incomplete: the checks use the live list of tests,
not the timings file. A file with no recorded time weighs the median.

## Reading a run

Each e2e shard's log (and the job summary) has a line like:

```
time-shard 3/10: 141 of 1454 tests, est 743 s; bins 743,744,…; largest unit 305 s; plan fda0f799fa9a; split files 0; unknown files: desktop|countdown.spec.ts (share 0.4%)
```

- All ten numbered shards of one run must show the same `plan` digest.
- The `k` values add up to `T`, the suite's size.
- `unknown files` names files with no recorded time and their share of the estimate.

Integration shards print `integration i/4: k of 318 files, est S s; bins …; plan …`. Burn-in's plan job
prints its entries with their estimates.

## When to refresh the timings

Refresh when any of these holds:

- a shard summary shows unknown files worth more than 10% of its estimate;
- the numbered e2e shards' finish times spread by more than 1.5 minutes (slowest minus fastest tests
  phase) on 3 green runs in a row;
- it has been two weeks.

```sh
node scripts/ci-timings.mjs refresh --dry-run           # what would change, from the last 3 green runs
node scripts/ci-timings.mjs refresh                     # write scripts/timings/*.json
node scripts/ci-timings.mjs refresh --runs 123,456,789  # from these runs
```

It reads the ledgers that green `ci.yml` runs uploaded (dev pushes, or pull requests into dev; artifacts
`e2e-ledger-*` and `integration-ledger-*`, kept 14 days) with read-only `gh`. It takes passing results
only, the median over the runs, and drops files no longer in the repo. Open a normal pull request with
the result, so the full CI runs on it.

The ledgers hold test titles, file names and durations, nothing else. The repository is public, so any
signed-in GitHub user can download them.

## e2e (studio): only when Studio changes, and nightly

The Page Studio render property (random Studio pages at every width, light and dark; about 6.5
runner-minutes) is an entry of the e2e matrix only when the run can find something new
(`scripts/ci-studio.mjs`, owner-approved 8 Dec 2026):

- a pull request into dev, or a push to dev, that changes a path in `STUDIO_PATHS` (the Studio renderer,
  the lab, the Studio contracts and fonts, the random-page generator and its counterexamples, the spec and
  its probes, and the job's own files). `scripts/ci-studio.test.mjs` derives the Studio files from the
  spec's and the lab's imports and fails if one is missing from the list;
- every push to main, every release pull request into main, and every other run (the staging deploy's);
- whenever the changed files can't be read in full;
- nightly on dev with 600 pages instead of 150 (`.github/workflows/studio-nightly.yml`, seeded from dev's
  commit as every run is from its own). A schedule runs from main's copy of the workflow, so the nightly
  starts once the file reaches main; run it by hand from the Actions tab before that.

The trigger is every file the random pages run: the Studio-named code, and what it imports (the link
limit and labels the generator uses, template wording, the tip pill, the cover presets, the Classic
style's markup in `standard-profile.tsx`, and the avatar, cover, link-badge, recipient-card and share
pieces). `scripts/ci-studio.test.mjs` follows the spec's and the lab's imports and fails on any file
the list misses. The only exceptions are the shared pieces in `SHARED_PATHS` (the tip form, the
header, money, the report form and the e2e helpers): their own specs, and the numbered shards' Studio
specs, run on every pull request, and the nightly and main runs cover the rest.

The entry stays inside the e2e job, so `needs.e2e.result` is `success` only when every entry that ran
passed: a run that leaves it out records its tree as before, and a Studio change records nothing unless
the entry passed (`scripts/ci-reuse.test.mjs`). Leaving it out frees one of the 20 concurrent jobs for
the burn-in. To run it on every run again, make `studioNeeded` return true.

## e2e (alone-k)

The `@alone` tests run one at a time on one worker, so one job for all of them grew with every new
`@alone` test: #486 (322 of them) was cut off at the 20 minutes with 136 done and none failed. The
changes job now splits them (`scripts/ci-studio.mjs decide` calls `scripts/ci-alone.mjs`, before
anything is built): it counts each spec file's `@alone` title lines (or the recorded count, when a
loop makes more), weighs them by `scripts/timings/e2e.json` (an unrecorded file at the recorded median
per test), and plans one job per `ALONE_JOB_SECONDS` (540 test-seconds, about 12 minutes a job), from
1 to `MAX_ALONE_SHARDS` (4). Each `alone-k` entry runs `pnpm test:e2e --alone --shard=k/N`; the shard
reporter deals whole files by recorded time, so a serial file stays whole, and each job has its own
database. Dev's 28 `@alone` tests (about 345 test-seconds) are one job, as before.

Every entry past the first waits for a free runner under the 20-job limit, which static, unit, security
and load give back within minutes. If a 4-job split still ends last by minutes, raise
`MAX_ALONE_SHARDS` or lower `ALONE_JOB_SECONDS`, and refresh the timings so new files are weighed by
their own time.

## The burn-in tail

The burn-in should end within about a minute of the suite. In its only sample so far, #395's proof run
(48050334233), it ended 3.9 minutes after the last suite job: its second entry waited 5.3 minutes for a
runner under the 20-job limit, and each suite entry carried about 960 test-seconds, because the cap of 4
entries bound before the 600 test-second budget did. Over the first 10 pull request runs with a burn-in,
note how long after the last suite job the last burn-in entry ends. If it is more than a minute in 3 or
more of them, tune `SUITE_BUDGET` or `NORMAL_ENTRIES` in `scripts/ci-burn-in.mjs`.

## Burn-in skips comment-only edits

`node scripts/ci-burn-in.mjs changed` drops a changed spec whose edit is only comments or whitespace: it
runs exactly as before. Both checks must agree, and anything either is unsure of is burnt in: `git diff -w`
with comment lines and blank lines left out removes and adds the same text (a re-wrap at most), and the
file's code tokens outside comments are unchanged (strings, templates and regular expressions are whole
tokens, so a space dropped inside one is a change). A comment added after code on the same line, a new
file and a renamed file are burnt in. The plan job's summary names the files it left out.

## Release branches into dev burn in only their own commits

A pull request whose head branch starts with `release/` and whose base is `dev` combines pull requests
that each passed the burn-in on their own (owner decision, 14 Dec 2026: #486 merged 18 such dashboard
PRs and its `alone-1`/`alone-2` entries hit the 40-minute limit in run 49378550607 with no test failed).
On such a PR, `changed` first keeps only the specs the release branch's own commits touched:
`git log --first-parent --no-merges <merge-base>..<PR head> -- 'tests/e2e/*.spec.ts'`. Specs that came
in only through merge commits are left out and named in the plan job's summary. A spec a merged PR
changed and a release-branch commit changed again is burnt in. The comment-only check then runs on what
is left. When nothing is left, the plan has 0 entries and `e2e-burn-in` passes, as for a PR with no
spec change. The plan job passes the PR's head commit (`HEAD_SHA`), because CI checks out GitHub's merge
commit; without it, or when git fails, every changed spec is burnt in.

Two limits: anything merged in with a merge commit is left out, including a local branch that never ran
CI on its own (merge those as plain commits, or cherry-pick them, to have them burnt in), and edits made
while resolving a merge conflict are not counted as the release branch's own. Every other PR, a
release PR into `main` included, is planned as before.

## Rolling back

- **Even-weight split, all checks kept:** commit `{ "files": {} }` as `scripts/timings/e2e.json` and
  `scripts/timings/integration.json`. Every test or file then weighs the same.
- **Burn-in only:** revert `scripts/ci-burn-in.mjs`, its test and its `ci.yml` hunk.
- **Release-branch narrowing only:** drop the `HEAD_REF`, `BASE_REF` and `HEAD_SHA` lines from the
  plan job's `specs` step; `changed` then burns in every changed spec again.
- **Everything:** revert, newest first, every pull request that built this: the later fixes to these
  files, then #395 (burn-in planning, this page), then #391 (the time-dealt shards, ledgers and timings).
  This lists their merges:
  `git log --oneline --first-parent dev -- scripts/shard-plan.mjs scripts/ci-ledger-node.mjs docs/runbooks/ci-shard-timings.md`.
  The twelve count-split e2e shards, `--test-shard` integration shards and two-files-per-shard burn-in
  then come back together.
- **#391 cannot be reverted on its own while #395 is in:** `scripts/ci-burn-in.mjs` imports
  `scripts/shard-plan.mjs`, reads `scripts/timings/e2e.json` and relies on the shard reporter to keep each
  test's repeats in one job (P3). Without them `e2e-burn-in-plan` fails.
