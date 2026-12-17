import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DASHBOARD_PREVIEW_TICKET_MS,
  dashboardPreviewKey,
  readDashboardPreviewTicket,
  signDashboardPreviewTicket,
} from '../dist/dashboard/dashboard-preview-ticket.js';

// The web server can't read the API's session cookie, so a listed person carries a ticket in the
// web's own cookie. It is sealed (opaque: no readable user id), names the list entry it was issued
// for and when, and lasts 30 days from its last renewal.

const key = dashboardPreviewKey('a'.repeat(32));
const NOW = Date.UTC(2026, 11, 13, 12);
const DAY = 86_400_000;

const issue = (over = {}) => ({
  entryId: randomUUID(),
  userId: randomUUID(),
  issuedAt: NOW,
  ...over,
});

test('a ticket reads back its person, entry and issue time with the same key', () => {
  const facts = issue();
  const ticket = signDashboardPreviewTicket(key, facts);
  assert.match(ticket, /^[A-Za-z0-9_-]+$/, 'one cookie- and header-safe token');
  assert.deepEqual(readDashboardPreviewTicket(key, ticket, NOW), facts);
  assert.equal(
    readDashboardPreviewTicket(
      dashboardPreviewKey('b'.repeat(32)),
      ticket,
      NOW,
    ),
    null,
  );
});

test('a ticket is opaque: neither id can be read from it', () => {
  const facts = issue();
  const ticket = signDashboardPreviewTicket(key, facts);
  const decoded = Buffer.from(ticket, 'base64url').toString('latin1');
  for (const id of [facts.userId, facts.entryId]) {
    assert.ok(!ticket.includes(id));
    assert.ok(!decoded.includes(id));
    assert.ok(
      !ticket.includes(Buffer.from(id).toString('base64url').slice(0, 12)),
    );
  }
  // Two tickets for the same facts differ (a fresh nonce each time).
  assert.notEqual(ticket, signDashboardPreviewTicket(key, facts));
});

test('a ticket lasts 30 days from when it was issued, and no longer', () => {
  assert.equal(DASHBOARD_PREVIEW_TICKET_MS, 30 * DAY);
  const ticket = signDashboardPreviewTicket(key, issue());
  assert.ok(readDashboardPreviewTicket(key, ticket, NOW + 30 * DAY));
  assert.equal(
    readDashboardPreviewTicket(key, ticket, NOW + 30 * DAY + 1),
    null,
  );
  // One dated well ahead of the clock was not issued by us.
  assert.equal(readDashboardPreviewTicket(key, ticket, NOW - DAY), null);
});

test('the key is not the secret itself, and differs from other uses of it', () => {
  assert.notDeepEqual(key, Buffer.from('a'.repeat(32)));
  assert.equal(key.length, 32);
});

test('anything altered, missing or malformed reads as nobody', () => {
  const ticket = signDashboardPreviewTicket(key, issue());
  const flip = (i) =>
    ticket.slice(0, i) + (ticket[i] === 'A' ? 'B' : 'A') + ticket.slice(i + 1);
  for (const value of [
    '',
    ticket.slice(0, -2),
    `${ticket}.x`,
    flip(0),
    flip(20),
    flip(ticket.length - 3),
    'not a ticket',
    'a'.repeat(500),
    undefined,
    null,
  ])
    assert.equal(
      readDashboardPreviewTicket(key, value, NOW),
      null,
      String(value),
    );
});

test('sealed facts that are not ids read as nobody', () => {
  const ticket = signDashboardPreviewTicket(
    key,
    issue({ userId: 'not-a-uuid' }),
  );
  assert.equal(readDashboardPreviewTicket(key, ticket, NOW), null);
});
