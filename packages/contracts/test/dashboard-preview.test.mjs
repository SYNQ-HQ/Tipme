import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DASHBOARD_PREVIEW_COOKIE,
  DASHBOARD_PREVIEW_HEADER,
  myDashboardPreviewSetSchema,
  opsDashboardPreviewAddSchema,
  opsDashboardPreviewRemoveSchema,
} from '../dist/index.js';

// Preview emails for the new dashboard (owner, 13 Dec 2026): staff list a few emails on the
// dashboard_poster switch; a listed person flips between the new dashboard and today's.

const REASON = 'Testing the new dashboard on staging';

test('staff add an email with a reason, and nothing else', () => {
  assert.equal(
    opsDashboardPreviewAddSchema.safeParse({
      email: 'tester@example.com',
      reason: REASON,
    }).success,
    true,
  );
  assert.equal(
    opsDashboardPreviewAddSchema.safeParse({ email: 'tester@example.com' })
      .success,
    false,
    'a reason is required',
  );
  assert.equal(
    opsDashboardPreviewAddSchema.safeParse({
      email: 'tester@example.com',
      reason: REASON,
      on: true,
    }).success,
    false,
    'strict',
  );
  assert.equal(
    opsDashboardPreviewAddSchema.safeParse({
      email: `${'a'.repeat(260)}@example.com`,
      reason: REASON,
    }).success,
    false,
    'too long for an address',
  );
});

test('staff remove an email with a reason', () => {
  assert.equal(
    opsDashboardPreviewRemoveSchema.safeParse({ reason: REASON }).success,
    true,
  );
  assert.equal(opsDashboardPreviewRemoveSchema.safeParse({}).success, false);
});

test('a listed person sends only their choice', () => {
  assert.equal(
    myDashboardPreviewSetSchema.safeParse({ useNew: false }).success,
    true,
  );
  assert.equal(
    myDashboardPreviewSetSchema.safeParse({ useNew: 'no' }).success,
    false,
  );
  assert.equal(
    myDashboardPreviewSetSchema.safeParse({ useNew: true, email: 'x' }).success,
    false,
  );
});

test('the web cookie and the header that carries it to the API have fixed names', () => {
  assert.equal(DASHBOARD_PREVIEW_COOKIE, 'tipme_dashboard_preview');
  assert.equal(DASHBOARD_PREVIEW_HEADER, 'x-tipme-dashboard-preview');
});
