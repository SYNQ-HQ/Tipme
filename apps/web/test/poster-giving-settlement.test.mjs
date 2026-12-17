import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  emphasis,
  isGivingSettlementPath,
  partDot,
  settlementTape,
  slipLean,
  withdrawalTag,
} from '../src/lib/poster-giving-settlement.ts';

// G6, Settlement and withdraw (the Giving board, 15 Dec 2026, on the purple scene).

test('isGivingSettlementPath: the settlement page only, never the Giving home or a gift', () => {
  assert.equal(isGivingSettlementPath('/dashboard/giving/settlement'), true);
  assert.equal(isGivingSettlementPath('/dashboard/giving/settlement/'), true);
  assert.equal(isGivingSettlementPath('/dashboard/giving'), false);
  assert.equal(isGivingSettlementPath('/dashboard/giving/transactions'), false);
  assert.equal(
    isGivingSettlementPath('/dashboard/giving/settlement/abc'),
    false,
  );
});

test('withdrawalTag: on its way amber with a dot, paid green, part paid amber, failed red', () => {
  assert.deepEqual(withdrawalTag('on_the_way'), { tone: 'warn', dot: true });
  assert.deepEqual(withdrawalTag('paid'), { tone: 'ok', dot: false });
  assert.deepEqual(withdrawalTag('part_paid'), { tone: 'warn', dot: false });
  assert.deepEqual(withdrawalTag('failed'), { tone: 'bad', dot: false });
});

test('partDot: a sent part green, a failed or reversed one red, anything else amber', () => {
  assert.equal(partDot('green'), 'ok');
  assert.equal(partDot('red'), 'bad');
  assert.equal(partDot('amber'), 'warn');
  assert.equal(partDot('purple'), 'warn');
});

test('slipLean: the board’s four leans, round and round', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(slipLean), [-2.4, 1.8, -1.2, 2.6, -2.4]);
});

test('settlementTape: the two newest withdrawals in their words, then Paid out; no withdrawals, Paid out alone', () => {
  const words = {
    on_the_way: 'On its way',
    paid: 'Paid',
    part_paid: 'Part paid',
    failed: 'Failed',
  };
  const rows = [
    { groupId: 'a', status: 'on_the_way', amountMinor: '5000000' },
    { groupId: 'b', status: 'paid', amountMinor: '40000000' },
    { groupId: 'c', status: 'failed', amountMinor: '100' },
  ];
  assert.deepEqual(settlementTape(rows, '90000000', words, 'Paid out'), [
    { id: 'a', label: 'On its way', minor: '5000000' },
    { id: 'b', label: 'Paid', minor: '40000000' },
    { id: 'paid-out', label: 'Paid out', minor: '90000000' },
  ]);
  assert.deepEqual(settlementTape([], '0', words, 'Paid out'), [
    { id: 'paid-out', label: 'Paid out', minor: '0' },
  ]);
  assert.deepEqual(settlementTape(null, '7', words, 'Paid out'), [
    { id: 'paid-out', label: 'Paid out', minor: '7' },
  ]);
});

test('emphasis: today’s sentence split around the board’s highlighted words, or left whole', () => {
  assert.deepEqual(
    emphasis('All time. Given less fees is it.', 'Given less fees'),
    {
      before: 'All time. ',
      em: 'Given less fees',
      after: ' is it.',
    },
  );
  assert.deepEqual(emphasis('No such words.', 'Given less fees'), {
    before: 'No such words.',
    em: '',
    after: '',
  });
});
