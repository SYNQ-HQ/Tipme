import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phpExample } from '../lib/php-example.ts';

const value = (v) => ({ value: v });

test('a read in PHP: the address, the key, and a check that the call worked', () => {
  assert.equal(
    phpExample({
      method: 'get',
      url: 'https://open.usetipme.xyz/v1/me',
      header: { Authorization: value('Bearer <token>') },
      cookie: {},
    }),
    `<?php

$ch = curl_init('https://open.usetipme.xyz/v1/me');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer <token>',
    ],
]);

$response = curl_exec($ch);
if ($response === false) {
    throw new RuntimeException(curl_error($ch));
}

echo $response;`,
  );
});

test('a send in PHP: the method, the JSON type and the body as a PHP array', () => {
  const code = phpExample({
    method: 'post',
    url: 'https://open.usetipme.xyz/v1/checkouts',
    header: { 'Idempotency-Key': value('order-1') },
    cookie: {},
    bodyMediaType: 'application/json',
    body: {
      amount: '500000',
      note: "Ada's \\ tip",
      live: false,
      none: null,
      events: ['tip.paid'],
      metadata: {},
    },
  });
  assert.match(code, /CURLOPT_CUSTOMREQUEST => 'POST',/);
  assert.match(code, /'Content-Type: application\/json',/);
  assert.ok(
    code.includes(`    CURLOPT_POSTFIELDS => json_encode([
        'amount' => '500000',
        'note' => 'Ada\\'s \\\\ tip',
        'live' => false,
        'none' => null,
        'events' => [
            'tip.paid',
        ],
        'metadata' => new stdClass(),
    ]),`),
    code,
  );
});

test('a method without a body sends none', () => {
  const code = phpExample({
    method: 'delete',
    url: 'https://x',
    header: {},
    cookie: {},
  });
  assert.match(code, /CURLOPT_CUSTOMREQUEST => 'DELETE',/);
  assert.doesNotMatch(code, /POSTFIELDS|HTTPHEADER/);
});
