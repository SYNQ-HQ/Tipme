import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageByPage } from '../dist/operations/page-by-page.js';

const failWith = (error, on) => {
  const done = [];
  const work = async (page) => {
    if (page === on) throw error;
    done.push(page);
  };
  return { done, work };
};

test('a page that fails is told about and skipped, and the rest go on', async () => {
  const bad = new Error('bad data');
  const { done, work } = failWith(bad, 2);
  const failures = [];
  await pageByPage([1, 2, 3], work, (error) => failures.push(error));
  assert.deepEqual(done, [1, 3]);
  assert.deepEqual(failures, [bad]);
});

test('the database being away stops the run', async () => {
  const away = Object.assign(new Error('shutting down'), { code: '57P01' });
  const { done, work } = failWith(away, 2);
  await assert.rejects(pageByPage([1, 2, 3], work), away);
  assert.deepEqual(done, [1]);
});
