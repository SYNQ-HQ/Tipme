import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { CollectBankController } from '../../apps/api/dist/profiles/collect-bank.controller.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  ADA,
  NET,
  OLD,
  closeBench,
  database,
  freshBench,
  moved,
  offer,
  openBench,
  paidTip,
  q,
  where,
} from './collect-move-bench.mjs';

/*
 * Taking up a move with money on the old account, through the bank form (ADR-0016's amendment, part 2).
 * TipMe's own record of whether that account can send money may be days old, so our payment partner is
 * asked before the code is spent or anything moves.
 */

before(openBench);
after(closeBench);
beforeEach(freshBench);

const SECRET = 'test-auth-code-secret-at-least-32-chars!';

function formWith(payoutCapability) {
  const asked = [];
  const quiet = () => {};
  const controller = new CollectBankController(
    {
      PAYMENT_PROVIDER: 'bachs-sandbox',
      WEB_ORIGIN: 'http://127.0.0.1:3000',
      AUTH_CODE_SECRET: SECRET,
    },
    { db: database.db },
    {
      name: 'bachs-sandbox',
      async payoutCapability(reference) {
        asked.push(reference);
        return payoutCapability();
      },
      async resolveBankAccount() {
        return { accountName: 'ADA OKON' };
      },
      async listBanks() {
        return [{ code: '058', name: 'Guaranty Trust Bank' }];
      },
    },
    { info: quiet, warn: quiet, error: quiet },
    ops.mailSealing(Buffer.alloc(32, 9)),
    { async invalidate() {} },
  );
  return { controller, asked };
}
const bank = {
  legalName: { first: 'Ada', last: 'Okon' },
  bankCode: '058',
  accountNumber: '0123456789',
};
const lookUp = ({ controller }, moveId) =>
  controller.lookup({ userId: ADA.userId }, { ...bank, moveId });
const active = async () => ({ status: 'active', requirementsDue: [] });
const codeOf = (error) => error.code ?? error.getResponse?.().error?.code;

test('the partner is asked whether the old account can send, before anything moves', async () => {
  await paidTip();
  const { moveId } = await offer();
  const stopped = formWith(async () => ({
    status: 'restricted',
    requirementsDue: [],
  }));
  for (const tried of [
    () => lookUp(stopped, moveId),
    () =>
      stopped.controller.add(
        { userId: ADA.userId },
        { ...bank, moveId, confirmed: true, emailCode: '123456' },
      ),
  ])
    await assert.rejects(tried(), (error) => {
      assert.equal(codeOf(error), 'COLLECT_MOVE_CANNOT_SEND', error.stack);
      return true;
    });
  assert.deepEqual(stopped.asked, [OLD, OLD]);
  // No answer is not a yes.
  const silent = formWith(async () => {
    throw new Error('no answer');
  });
  await assert.rejects(lookUp(silent, moveId), (error) => {
    assert.equal(error.getStatus?.(), 503, error.stack);
    return true;
  });
  assert.deepEqual(await where(), moved({ available: NET }));

  const fine = formWith(active);
  const { data } = await lookUp(fine, moveId);
  assert.equal(data.bankName, 'ADA OKON');
  assert.deepEqual(fine.asked, [OLD]);
});

test('with nothing on the old account the partner isn’t asked', async () => {
  const tip = await paidTip();
  await database.db.transaction((tx) =>
    ops.reverseTip(tx, {
      tipId: tip.tipId,
      partnerReversalId: 'refund.re_all',
      refundedMinor: NET,
    }),
  );
  const { moveId } = await offer();
  const form = formWith(async () => ({
    status: 'restricted',
    requirementsDue: [],
  }));
  await lookUp(form, moveId);
  assert.deepEqual(form.asked, []);
  assert.equal((await q('SELECT id FROM payment_account_archive')).length, 0);
});
