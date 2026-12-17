import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditSay, isGivingAuditPath } from '../src/lib/poster-giving-audit.ts';

// The poster Audit log's decisions (the Giving board's G9 on the base scene), as pure functions.

test('isGivingAuditPath: the audit log only', () => {
  assert.equal(isGivingAuditPath('/dashboard/giving/audit'), true);
  assert.equal(isGivingAuditPath('/dashboard/giving/audit/'), true);
  assert.equal(isGivingAuditPath('/dashboard/giving'), false);
  assert.equal(isGivingAuditPath('/dashboard/giving/audit/x'), false);
  assert.equal(isGivingAuditPath('/dashboard/giving/transactions'), false);
});

test('auditSay: today’s lead, with the board’s highlight on “and when”', () => {
  assert.deepEqual(
    auditSay('Who changed what on this organisation, and when.'),
    {
      before: 'Who changed what on this organisation, ',
      em: 'and when',
      after: '.',
    },
  );
  assert.deepEqual(auditSay('Who changed what.'), {
    before: 'Who changed what.',
    em: '',
    after: '',
  });
});
