import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { assertBuildMatchesLane } from '../tests/lane.mjs';
import { checkLedger } from './shard-plan.mjs';

/*
 * The browser suite in two stages. Playwright shards only top-level projects, so a project that
 * depends on the others makes every shard run them all; and @alone tests remove other staff, so
 * nothing may run beside them. So they are a separate run, chosen in playwright.config.ts.
 *
 *   test:e2e              everything: the suite, then @alone (even if the suite failed)
 *   test:e2e --shard=1/3  one share of the suite, no @alone (CI runs those as their own job)
 *   test:e2e --alone      only @alone (with --shard, one share of them)
 *
 * Other arguments go to Playwright. A filter may match nothing in one stage, which isn't a failure.
 *
 * Each stage writes a ledger of what it planned and ran (scripts/ci-shard-reporter.mjs, path in
 * E2E_LEDGER). After a sharded stage the ledger is checked: the shard reporter ran, every planned
 * test ended and nothing else did, and with --repeat-each every test's repeats stayed in this
 * shard. docs/runbooks/ci-shard-timings.md.
 */
// `pnpm test:e2e` builds first, so this holds; it catches running this script on someone else's build.
try {
  assertBuildMatchesLane((path) =>
    existsSync(path) ? readFileSync(path, 'utf8') : undefined,
  );
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const args = process.argv.slice(2).filter((arg) => arg !== '--');
const onlyAlone = args.includes('--alone');
const others = args.filter((arg) => arg !== '--alone');
// NEGATIVE PROOF (b), never merged: on GitHub Actions a sharded run gets --reporter=dot, which
// replaces the config's reporters, so the shard reporter never runs. Local checks are unchanged.
if (
  process.env.GITHUB_ACTIONS === 'true' &&
  others.some((arg) => arg.startsWith('--shard'))
)
  others.push('--reporter=dot');
const sharded = others.some((arg) => arg.startsWith('--shard'));

/** The value of `--name=value` or `--name value`. */
function option(name) {
  const at = others.findIndex(
    (arg) => arg === name || arg.startsWith(`${name}=`),
  );
  if (at < 0) return undefined;
  return others[at].includes('=') ? others[at].split('=')[1] : others[at + 1];
}
const shard = option('--shard');
const repeatEach = Number(option('--repeat-each') ?? 1);

function stage(name, env, extra = []) {
  const ledger = `e2e-ledger/${name}-${shard ? shard.replace('/', '-of-') : 'all'}.json`;
  rmSync(ledger, { force: true });
  const { status, signal } = spawnSync(
    'playwright',
    ['test', ...extra, ...others],
    { stdio: 'inherit', env: { ...process.env, ...env, E2E_LEDGER: ledger } },
  );
  if (signal) process.kill(process.pid, signal);
  const code = status ?? 1;
  if (!sharded) return code;
  const read = existsSync(ledger)
    ? JSON.parse(readFileSync(ledger, 'utf8'))
    : undefined;
  try {
    for (const line of checkLedger({
      ledger: read,
      shard,
      repeatEach,
      exitCode: code,
    }))
      console.error(`${name} ${shard}: ${line}`);
  } catch (error) {
    console.error(`${name} ${shard}: ${error.message}`);
    return 1;
  }
  if (read && code === 0)
    console.error(
      `${name} ${shard}: ledger ok, all ${read.planned.length} planned tests ended (plan ${read.digest})`,
    );
  return code;
}

const alone = { E2E_ALONE: '1' };
const filtered = ['--pass-with-no-tests'];
if (onlyAlone) process.exit(stage('alone', alone));
if (sharded) process.exit(stage('suite', {}));
const suite = stage('suite', {}, filtered);
const lone = stage('alone', alone, filtered);
process.exit(suite || lone);
