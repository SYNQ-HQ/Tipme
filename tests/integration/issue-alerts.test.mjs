import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { loadWorkerConfig } from '../../apps/worker/dist/config.js';
import { startJobWorker } from '../../apps/worker/dist/job-worker.js';
import { openIssue } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  AUTH_CODE_SECRET,
  MAIL_SEAL_KEY,
  REDIS_URL,
  uniquePrefix,
} from './helpers.mjs';

// The whole way: an issue in the database, the two workers production runs, the alert route.
let database;
let route;
const workers = [];
const posted = [];

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  route = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      posted.push(JSON.parse(body).text);
      response.end('ok');
    });
  });
  route.listen(0, '127.0.0.1');
  await once(route, 'listening');
});
after(async () => {
  await Promise.all(workers.map((worker) => worker.close()));
  route.closeAllConnections();
  await new Promise((resolve) => route.close(resolve));
  await database.close();
});

test('two workers tell staff about a new money issue once, with its link', async () => {
  const { id } = await openIssue(database.db, {
    dedupeKey: `payout_failed.${randomUUID()}`,
    kind: 'payout_failed',
    subject: {},
    now: new Date(),
    note: 'Words that stay in Ops.',
  });
  const config = loadWorkerConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    DATABASE_URL: database.url,
    REDIS_URL,
    QUEUE_PREFIX: uniquePrefix(),
    AUTH_CODE_SECRET,
    MAIL_SEAL_KEY,
    WEB_ORIGIN: 'https://www.usetipme.example',
    ALERT_WEBHOOK_URL: `http://127.0.0.1:${route.address().port}/alerts`,
  });
  workers.push(
    ...(await Promise.all([startJobWorker(config), startJobWorker(config)])),
  );
  const deadline = Date.now() + 15_000;
  while (posted.length === 0 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 100));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.deepEqual(posted, [
    `Money issue in Ops: Withdrawal failed. https://www.usetipme.example/ops/issues/${id}`,
  ]);
});
