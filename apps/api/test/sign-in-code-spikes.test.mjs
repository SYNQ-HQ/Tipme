import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignInCodeSpikes } from '../dist/auth/sign-in-code-spikes.js';

// Security re-review M-4 (PR #407): if the staff issue fails to open when the hour's count first
// steps past the threshold, a later request over the threshold opens it. Once it is open, later
// requests do not write again.

/** Just enough Redis for the spike counter: INCR + EXPIRE in a MULTI, GET and SET. */
function fakeRedis() {
  const values = new Map();
  return {
    values,
    multi() {
      const ops = [];
      const chain = {
        incr(key) {
          ops.push(() => {
            const next = Number(values.get(key) ?? 0) + 1;
            values.set(key, String(next));
            return next;
          });
          return chain;
        },
        expire() {
          ops.push(() => 1);
          return chain;
        },
        async exec() {
          return ops.map((op) => [null, op()]);
        },
      };
      return chain;
    },
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value) {
      values.set(key, value);
      return 'OK';
    },
  };
}

const quietLogger = { warn() {}, info() {}, error() {}, debug() {} };
const config = {
  QUEUE_PREFIX: 'unit',
  RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR: 3,
};

/** Spikes whose issue write fails the first `failures` times, recording every attempt. */
function spikesWith(failures) {
  const attempts = [];
  class Recording extends SignInCodeSpikes {
    async openSpikeIssue(hour) {
      attempts.push(hour);
      if (attempts.length <= failures) throw new Error('database unavailable');
    }
  }
  return {
    attempts,
    spikes: new Recording(fakeRedis(), config, { db: {} }, quietLogger),
  };
}

const now = new Date('2026-12-09T08:15:00Z');

test('a failed issue write is retried by the next request over the threshold', async () => {
  const { attempts, spikes } = spikesWith(1);
  for (let n = 1; n <= 3; n++) await spikes.sentToNoAccount(now);
  assert.equal(attempts.length, 0, 'at the threshold, nothing yet');
  await spikes.sentToNoAccount(now);
  assert.equal(attempts.length, 1, 'the first try, which fails');
  await spikes.sentToNoAccount(now);
  assert.equal(attempts.length, 2, 'retried by the next request');
});

test('once the issue is open, later requests in that hour do not write again', async () => {
  const { attempts, spikes } = spikesWith(0);
  for (let n = 1; n <= 10; n++) await spikes.sentToNoAccount(now);
  assert.equal(attempts.length, 1);
});
