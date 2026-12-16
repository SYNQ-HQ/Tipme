import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The signature check the webhooks guide tells developers to copy, run as they would run it.
const guide = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'content',
    'docs',
    'guides',
    'webhooks.mdx',
  ),
  'utf8',
);
const sample = /```js\n([\s\S]*?)```/.exec(guide)?.[1];
const file = join(
  mkdtempSync(join(tmpdir(), 'tipme-docs-sample-')),
  'verify.mjs',
);
writeFileSync(file, sample ?? '');
const { verifyTipMeSignature } = await import(pathToFileURL(file).href);

const body = '{"id":"evt_1","type":"tip.paid"}';
const now = 1_765_900_000_000;
const t = now / 1000;
const sign = (secret, at = t, raw = body) =>
  createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex');

test('the guide has one JavaScript sample exporting verifyTipMeSignature', () => {
  assert.ok(sample);
  assert.equal(typeof verifyTipMeSignature, 'function');
});

test('a delivery signed with the secret passes', () => {
  assert.equal(
    verifyTipMeSignature(body, `t=${t},v1=${sign('new')}`, 'new', now),
    true,
  );
});

test('while a secret rolls, either of two v1 values passes', () => {
  const header = `t=${t},v1=${sign('old')},v1=${sign('new')}`;
  assert.equal(verifyTipMeSignature(body, header, 'old', now), true);
  assert.equal(verifyTipMeSignature(body, header, 'new', now), true);
  assert.equal(verifyTipMeSignature(body, header, 'other', now), false);
});

test('a missing, empty or garbled header is refused without throwing', () => {
  for (const header of [
    undefined,
    null,
    '',
    't=',
    'v1=abc',
    'garbage',
    `t=${t},v1=zz`,
    `t=${t}`,
  ])
    assert.equal(
      verifyTipMeSignature(body, header, 'new', now),
      false,
      String(header),
    );
});

test('a changed body or an old or future timestamp is refused', () => {
  assert.equal(
    verifyTipMeSignature(`${body} `, `t=${t},v1=${sign('new')}`, 'new', now),
    false,
  );
  for (const at of [t - 301, t + 301])
    assert.equal(
      verifyTipMeSignature(body, `t=${at},v1=${sign('new', at)}`, 'new', now),
      false,
      String(at),
    );
});
