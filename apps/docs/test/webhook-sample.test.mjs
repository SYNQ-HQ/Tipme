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
const sample = /```js(?: [^\n]*)?\n([\s\S]*?)```/.exec(guide)?.[1];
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

// Full-object bodies (owner, 18 Dec 2026): the guide shows the event with its object, says the status
// is as it was when the event was sent, and names the version header.
test('the guide shows a body carrying the whole object, never data.object_id', () => {
  const example = /## What we send[\s\S]*?```json\n([\s\S]*?)```/.exec(
    guide,
  )?.[1];
  assert.ok(example);
  const body = JSON.parse(example);
  assert.deepEqual(Object.keys(body), [
    'object',
    'id',
    'mode',
    'type',
    'created_at',
    'data',
  ]);
  assert.equal(body.data.object.object, 'checkout');
  assert.equal(body.data.object.message, null);
  assert.doesNotMatch(guide, /object_id/);
  assert.match(
    guide,
    /the object's status when the event was sent; GET the object for the latest/,
  );
  assert.match(guide, /`TipMe-Webhook-Version`\s*\|\s*`2026-12-16`/);
  assert.match(guide, /`data\.object` is `null`/);
});

// Names stay in webhooks (owner, 18 Dec 2026: "keep names in webhooks"): the guide shows a name and
// says it is the one the supporter chose to show, possibly null. Review m4: the body matches GET for a
// key without tips.messages:read, and a ping is not a normal event object.
test('the guide shows a supporter name and says it may be null', () => {
  const example = /## What we send[\s\S]*?```json\n([\s\S]*?)```/.exec(
    guide,
  )?.[1];
  const body = JSON.parse(example);
  assert.equal(typeof body.data.object.supporter_name, 'string');
  assert.ok(body.data.object.supporter_name.length > 0);
  assert.match(
    guide,
    /`supporter_name` is the name the supporter chose to show[^.]*and may be `null`/,
  );
});

test('the guide says which GET view the body matches, and that a ping is not a normal event', () => {
  assert.match(
    guide,
    /`GET \/v1\/events\/\{id\}` shows it to a key without `tips\.messages:read`/,
  );
  assert.match(guide, /not a normal event object/);
});
