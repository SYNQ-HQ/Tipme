import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bannerIcon } from '../src/lib/poster-banners.ts';

// The poster Home's notices as the reference's banners (plan 2026-12-12-dashboard-home-fidelity,
// Task 5): each takes the icon of what it is about.

test('bannerIcon picks the icon from the notice', () => {
  assert.equal(bannerIcon('recovery_email'), 'shield');
  assert.equal(bannerIcon('add_recovery_email'), 'shield');
  assert.equal(bannerIcon('recovery_email_changed'), 'shield');
  assert.equal(bannerIcon('identity_check_needed'), 'lock');
  assert.equal(bannerIcon('withdraw-check'), 'lock');
  assert.equal(bannerIcon('verify_email'), 'lock');
  assert.equal(bannerIcon('page_offline'), 'pause');
  assert.equal(bannerIcon('collect_paused'), 'pause');
  assert.equal(bannerIcon('bank_missing'), 'info');
});
