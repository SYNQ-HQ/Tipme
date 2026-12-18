import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KeyLeakAlerts } from '../dist/public/key-leak-alerts.js';

// A secret key used from a browser emails its owner at most once a day (public API step 6a). The
// Redis mark that spares the database is set only once the mail is queued (review of #542, M5), so a
// failed queue never silences the alert for a day.

function fakes() {
  const marks = new Map();
  const redis = {
    async exists(key) {
      return marks.has(key) ? 1 : 0;
    },
    async set(key, value) {
      marks.set(key, value);
      return 'OK';
    },
  };
  let queueWorks = false;
  let queued = 0;
  const database = {
    db: {
      async transaction() {
        if (!queueWorks) throw new Error('queue down');
        queued++;
        return true;
      },
    },
  };
  const logger = { warn() {} };
  const alerts = new KeyLeakAlerts(
    database,
    redis,
    { QUEUE_PREFIX: 'test' },
    {},
    logger,
  );
  return {
    alerts,
    marks,
    queued: () => queued,
    mend: () => {
      queueWorks = true;
    },
  };
}

const key = { uuid: '00000000-0000-4000-8000-000000000001', publicId: 'key_x' };

test('the mark is set only after the mail is queued', async () => {
  const { alerts, marks, queued, mend } = fakes();
  await alerts.secretKeyInBrowser(key);
  assert.equal(marks.size, 0, 'a failed queue leaves no mark');
  mend();
  await alerts.secretKeyInBrowser(key);
  assert.equal(queued(), 1);
  assert.equal(marks.size, 1);
  await alerts.secretKeyInBrowser(key);
  assert.equal(queued(), 1, 'marked: no second mail today');
});
