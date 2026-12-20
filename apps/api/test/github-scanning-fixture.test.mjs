import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifyGithubSignature } from '../dist/public/github-signature.js';
import { makeKeys, signedReport } from '../scripts/github-scanning-fixture.mjs';

// Public API step 10, Task 7: the stand-in for GitHub signs exactly as GitHub does, so a staging
// check with it proves the endpoint before enrolment.

test('the fixture writes a GitHub-shaped key list and signs a report the endpoint accepts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-fixture-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = makeKeys(dir);
  assert.equal(statSync(join(dir, 'private.pem')).mode & 0o777, 0o600);
  const list = JSON.parse(readFileSync(join(dir, 'public_keys.json'), 'utf8'));
  assert.equal(list.public_keys[0].key_identifier, id);
  const token = `tm_test_sk_${'0'.repeat(49)}`;
  const { body, headers } = signedReport(
    readFileSync(join(dir, 'private.pem'), 'utf8'),
    token,
  );
  assert.equal(headers['github-public-key-identifier'], id);
  assert.equal(
    verifyGithubSignature(
      body,
      headers['github-public-key-signature'],
      list.public_keys[0].key,
    ),
    true,
  );
  const [item] = JSON.parse(body.toString());
  assert.equal(item.type, 'tipme_test_secret_key');
  assert.equal(item.token, token);
});
