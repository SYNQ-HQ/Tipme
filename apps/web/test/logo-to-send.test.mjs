import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logoToSend } from '../src/lib/logo-to-send.ts';

const LIMIT = 5 * 1024 * 1024;
const blob = (type, size = 10) => new Blob([new Uint8Array(size)], { type });

test('a PNG or WebP that fits is sent as it is, so a see-through logo stays see-through', async () => {
  for (const type of ['image/png', 'image/webp']) {
    const picture = blob(type);
    const ready = await logoToSend(picture);
    assert.equal(ready.ok && ready.file, picture);
  }
});

test('one still too large after it is made smaller is refused, in words', async () => {
  assert.deepEqual(await logoToSend(blob('image/jpeg', LIMIT + 1)), {
    ok: false,
    message: 'That photo is over 5 MB. Please choose a smaller one.',
  });
});
