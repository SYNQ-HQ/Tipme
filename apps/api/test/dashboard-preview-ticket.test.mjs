import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  dashboardPreviewKey,
  readDashboardPreviewTicket,
  signDashboardPreviewTicket,
} from '../dist/dashboard/dashboard-preview-ticket.js';

// The web server can't read the API's session cookie, so a listed person carries a signed ticket in
// the web's own cookie; the API reads the person from it and answers from the list as it is then.

const key = dashboardPreviewKey('a'.repeat(32));

test('a ticket names its person and reads back only with the same key', () => {
  const user = randomUUID();
  const ticket = signDashboardPreviewTicket(key, user);
  assert.match(ticket, /^[A-Za-z0-9_.-]+$/, 'cookie- and header-safe');
  assert.equal(readDashboardPreviewTicket(key, ticket), user);
  assert.equal(
    readDashboardPreviewTicket(dashboardPreviewKey('b'.repeat(32)), ticket),
    null,
  );
});

test('the key is not the secret itself, and differs from other uses of it', () => {
  assert.notDeepEqual(key, Buffer.from('a'.repeat(32)));
  assert.equal(key.length, 32);
});

test('anything altered, missing or malformed reads as nobody', () => {
  const user = randomUUID();
  const ticket = signDashboardPreviewTicket(key, user);
  const [body, mac] = ticket.split('.');
  const other = signDashboardPreviewTicket(key, randomUUID());
  for (const value of [
    '',
    body,
    `${body}.`,
    `.${mac}`,
    `${body}.${mac}.x`,
    `${other.split('.')[0]}.${mac}`,
    `${body}.${(mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)}`,
    'not a ticket',
    undefined,
    null,
  ])
    assert.equal(readDashboardPreviewTicket(key, value), null, String(value));
});

test('a signed value that is not a user id reads as nobody', () => {
  const ticket = signDashboardPreviewTicket(key, 'not-a-uuid');
  assert.equal(readDashboardPreviewTicket(key, ticket), null);
});
