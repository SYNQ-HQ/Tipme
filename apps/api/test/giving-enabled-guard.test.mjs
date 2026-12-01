import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GivingEnabledGuard } from '../dist/giving/giving-enabled.guard.js';

// Ruling G-R5: an unknown path already answers 404, so a route-level test passes without any guard.
// This one tests the guard itself: off throws the 404 NOT_FOUND an unknown path gives, on passes,
// and it reads only the `giving` switch.
const switchesWith = (state) => {
  const asked = [];
  return {
    asked,
    on: async (key) => {
      asked.push(key);
      return state[key] === true;
    },
  };
};

test('with giving off the guard throws 404 NOT_FOUND', async () => {
  const guard = new GivingEnabledGuard(switchesWith({ giving: false }));
  await assert.rejects(guard.canActivate(), (error) => {
    assert.equal(error.getStatus(), 404);
    assert.equal(error.code, 'NOT_FOUND');
    return true;
  });
});

test('with giving on the guard lets the request through', async () => {
  const switches = switchesWith({ giving: true });
  assert.equal(await new GivingEnabledGuard(switches).canActivate(), true);
  assert.deepEqual(switches.asked, ['giving']);
});

test('another switch being on does not open it (business on, giving off)', async () => {
  const guard = new GivingEnabledGuard(
    switchesWith({ business: true, you_collect: true }),
  );
  await assert.rejects(guard.canActivate());
});
