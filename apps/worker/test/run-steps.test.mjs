import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { UnrecoverableError } from 'bullmq';
import { databaseFailureFields, jobFailure } from '../dist/job-retry.js';
import { runSteps, stepsFailure } from '../dist/run-steps.js';

test('a step that fails does not stop the ones after it, and is named', async () => {
  const ran = [];
  const failures = [];
  const result = await runSteps(
    [
      { name: 'payments', run: async () => (ran.push('payments'), { a: 1 }) },
      {
        name: 'payouts',
        run: async () => {
          ran.push('payouts');
          throw new TypeError('provider words');
        },
      },
      { name: 'issues', run: async () => (ran.push('issues'), { c: 3 }) },
    ],
    (step, error) => failures.push([step, error.name]),
  );
  assert.deepEqual(ran, ['payments', 'payouts', 'issues']);
  assert.deepEqual(failures, [['payouts', 'TypeError']]);
  assert.deepEqual(result, { fields: { a: 1, c: 3 }, failed: ['payouts'] });
});

test('steps run one after another, in order', async () => {
  const order = [];
  const slow = (name) => ({
    name,
    run: async () => {
      order.push(`${name} starts`);
      await new Promise((resolve) => setImmediate(resolve));
      order.push(`${name} ends`);
      return {};
    },
  });
  await runSteps([slow('one'), slow('two')], () => undefined);
  assert.deepEqual(order, ['one starts', 'one ends', 'two starts', 'two ends']);
});

test('counts with the same name are added up, as for several providers', async () => {
  const { fields } = await runSteps(
    [
      { name: 'pro.mock', run: async () => ({ pro_checked: 2, kinds: ['x'] }) },
      { name: 'pro.bachs', run: async () => ({ pro_checked: 3 }) },
    ],
    () => undefined,
  );
  assert.deepEqual(fields, { pro_checked: 5, kinds: ['x'] });
});

const full = Object.assign(new Error('sorry, too many clients'), {
  code: '53300',
});

test('a run whose step met a full database says so and gets another try', () => {
  // Wherever it comes among the failures: another step's own bug must not hide it.
  for (const errors of [[full], [new TypeError('bug'), full]]) {
    const failure = stepsFailure('reconcile_steps_failed', errors);
    assert.equal(failure.message, 'reconcile_steps_failed');
    assert.deepEqual(databaseFailureFields(failure), {
      db_failure: 'sqlstate',
      sql_state: '53300',
    });
    assert.equal(jobFailure('reconcile.payments', failure), failure);
  }
});

test('a run whose steps failed for any other reason still fails once', () => {
  const bug = new TypeError('bug');
  const failure = stepsFailure('reconcile_steps_failed', [bug]);
  assert.equal(failure.cause, bug);
  assert.deepEqual(databaseFailureFields(failure), {});
  assert.ok(
    jobFailure('reconcile.payments', failure) instanceof UnrecoverableError,
  );
});

test('the payment safety check runs under a lock, in steps, and a failed step fails the run', () => {
  const source = readFileSync(
    new URL('../src/job-worker.ts', import.meta.url),
    'utf8',
  );
  const tick = source.slice(source.indexOf('if (job.name === RECONCILE_JOB)'));
  const block = tick.slice(0, tick.indexOf("return 'reconciled';"));
  assert.match(block, /runUnlessRunning\(/);
  assert.match(block, /:lock:\$\{RECONCILE_JOB\}/);
  assert.match(block, /runSteps\(/);
  assert.match(block, /'reconcile\.step_failed'/);
  assert.match(block, /throw stepsFailure\('reconcile_steps_failed', errors\)/);
  // The issues for staff are opened by a step of their own, after everything that may fail.
  assert.ok(
    block.indexOf('runIssueDetectors') > block.indexOf('expireStaleTips'),
  );
});
