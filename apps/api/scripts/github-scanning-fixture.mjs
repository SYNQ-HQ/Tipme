#!/usr/bin/env node
// GitHub secret scanning, before enrolment (public API step 10, docs/runbooks/github-secret-scanning.md):
// stands in for GitHub so staging's endpoint can be checked end to end.
//
//   node apps/api/scripts/github-scanning-fixture.mjs keys <dir>
//     Makes a P-256 key pair in <dir>: private.pem (keep it there) and public_keys.json, shaped like
//     https://api.github.com/meta/public_keys/secret_scanning. Host public_keys.json where staging can
//     fetch it and point GITHUB_SECRET_SCANNING_KEYS_URL at it.
//
//   TIPME_FIXTURE_TOKEN=<a staging test key> node apps/api/scripts/github-scanning-fixture.mjs send <dir> <endpoint>
//     Signs a one-item batch with <dir>/private.pem and posts it to <endpoint>, as GitHub would. The
//     token comes from the environment, never the command line (shell history). Without it, a token
//     TipMe never made is sent, which must come back false_positive.
//
// Never point `send` at production with a live key you need: a live secret key reported is revoked.
import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** GitHub's key id is the hex SHA-256 of the public key's DER (SPKI). */
export function keyIdentifierOf(publicKeyPem) {
  const der = createPublicKey(publicKeyPem).export({
    type: 'spki',
    format: 'der',
  });
  return createHash('sha256').update(der).digest('hex');
}

export function makeKeys(dir) {
  mkdirSync(dir, { recursive: true });
  const { publicKey, privateKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  writeFileSync(join(dir, 'private.pem'), privateKey, { mode: 0o600 });
  const list = {
    public_keys: [
      {
        key_identifier: keyIdentifierOf(publicKey),
        key: publicKey,
        is_current: true,
      },
    ],
  };
  writeFileSync(
    join(dir, 'public_keys.json'),
    `${JSON.stringify(list, null, 2)}\n`,
  );
  return list.public_keys[0].key_identifier;
}

/** The body and headers GitHub would send for one token. */
export function signedReport(privateKeyPem, token) {
  const body = Buffer.from(
    JSON.stringify([
      {
        token,
        type: token.startsWith('tm_live_')
          ? 'tipme_live_secret_key'
          : 'tipme_test_secret_key',
        url: 'https://github.com/example-dev/fixture/blob/0000000/.env',
        source: 'commit',
      },
    ]),
  );
  const publicKeyPem = createPublicKey(privateKeyPem).export({
    type: 'spki',
    format: 'pem',
  });
  return {
    body,
    headers: {
      'content-type': 'application/json',
      'github-public-key-identifier': keyIdentifierOf(publicKeyPem),
      'github-public-key-signature': sign('sha256', body, {
        key: privateKeyPem,
        dsaEncoding: 'der',
      }).toString('base64'),
    },
  };
}

async function main([command, dir, endpoint]) {
  if (command === 'keys' && dir) {
    const id = makeKeys(dir);
    console.log(
      `Wrote ${join(dir, 'private.pem')} and public_keys.json (key id ${id}).`,
    );
    return 0;
  }
  if (command === 'send' && dir && endpoint) {
    const token =
      process.env.TIPME_FIXTURE_TOKEN ?? `tm_test_sk_${'0'.repeat(43)}aaaaaa`;
    const { body, headers } = signedReport(
      readFileSync(join(dir, 'private.pem'), 'utf8'),
      token,
    );
    const response = await fetch(endpoint, { method: 'POST', headers, body });
    console.log(response.status, await response.text());
    return response.ok ? 0 : 1;
  }
  console.error(
    'Usage: github-scanning-fixture.mjs keys <dir> | send <dir> <endpoint> (token in TIPME_FIXTURE_TOKEN)',
  );
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exitCode = await main(process.argv.slice(2));
