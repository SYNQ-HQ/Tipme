import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPhoneAlerts } from '../dist/phone-alerts-loop.js';

const settle = (ms) => new Promise((done) => setTimeout(done, ms));

test('a pass that fails is logged by name, tried again, and stops when asked', async () => {
  const logged = [];
  let closed = 0;
  const loop = startPhoneAlerts({
    // Every read and write is refused.
    db: new Proxy(
      {},
      {
        get: () => () => {
          throw new TypeError('secret words');
        },
      },
    ),
    senders: {
      ios: { send: async () => 'sent', close: () => (closed += 1) },
      android: null,
    },
    logger: { warn: (entry) => logged.push(entry), info() {} },
    intervalMs: 5,
  });
  await settle(60);
  await loop.stop();
  const passes = logged.length;
  assert.ok(passes >= 2, `${passes} passes`);
  assert.equal(logged[0].event, 'phone_alerts.pass_failed');
  assert.ok(!JSON.stringify(logged).includes('secret words'));
  assert.equal(closed, 1);
  await settle(30);
  assert.equal(logged.length, passes);
});
