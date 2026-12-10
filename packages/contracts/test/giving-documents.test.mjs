import assert from 'node:assert/strict';
import { test } from 'node:test';
import { documentBytesMatch } from '../dist/giving.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const TYPES = ['application/pdf', 'image/png', 'image/jpeg'];

test('documentBytesMatch knows each type by its first bytes', () => {
  assert.equal(
    documentBytesMatch('application/pdf', Buffer.from('%PDF-1.4\n')),
    true,
  );
  assert.equal(documentBytesMatch('image/png', PNG), true);
  assert.equal(
    documentBytesMatch('image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    true,
  );
  const html = Buffer.from('<html><script>');
  for (const type of TYPES) assert.equal(documentBytesMatch(type, html), false);
  assert.equal(documentBytesMatch('application/pdf', PNG), false);
  for (const type of TYPES)
    assert.equal(documentBytesMatch(type, new Uint8Array()), false);
});
