import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  PUBLIC_API_ERROR_CODES,
  PUBLIC_API_ERRORS,
} from '../../../packages/contracts/src/public-api/errors.ts';
import { OPENAPI_SOURCE } from '../lib/openapi-source.mjs';
import { publicDocument } from '../lib/public-document.mjs';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');
const doc = publicDocument(JSON.parse(read(OPENAPI_SOURCE)));
const operations = Object.values(doc.paths).flatMap((item) =>
  ['get', 'post'].filter((m) => item[m]).map((m) => item[m]),
);
/** The codes one operation's page shows, by status. */
const shown = (operation) =>
  Object.fromEntries(
    Object.entries(operation.responses)
      .filter(([status]) => /^[45]/.test(status))
      .map(([status, answer]) => [
        status,
        Object.keys(answer.content['application/json'].examples),
      ]),
  );
const codes = (id) =>
  Object.values(shown(operations.find((o) => o.operationId === id))).flat();

test('every route shows its own refusals, each with a whole example answer', () => {
  assert.ok(operations.length >= 10);
  for (const operation of operations) {
    for (const status of ['401', '403', '429', '500', '503'])
      assert.ok(shown(operation)[status], `${operation.operationId} ${status}`);
    for (const [status, answer] of Object.entries(operation.responses)) {
      const { examples } = answer.content['application/json'];
      if (!/^[45]/.test(status)) continue;
      for (const [code, { value }] of Object.entries(examples)) {
        assert.equal(PUBLIC_API_ERRORS[code].status, Number(status), code);
        assert.equal(value.error.code, code);
        assert.equal(value.error.message, PUBLIC_API_ERRORS[code].message);
        assert.equal(
          value.error.doc_url,
          `https://docs.usetipme.xyz/errors#${code}`,
        );
        // `fields` only comes with a validation error (apps/api/src/public/errors.ts).
        assert.equal('fields' in value.error, code === 'VALIDATION_FAILED');
        assert.ok(answer.description.includes(`(/errors#${code})`), code);
      }
    }
  }
});

test('a 404 is shown where something can be missing, and only there', () => {
  const missing = operations
    .filter((o) => shown(o)['404'])
    .map((o) => o.operationId)
    .sort();
  assert.deepEqual(missing, [
    'Checkouts.create',
    'Checkouts.read',
    'Events.read',
    'Pages.page',
    'Tips.read',
  ]);
});

// Codes for connected apps: the errors page says that part isn't open yet, so the routes leave them out.
const FOR_APPS = /^(APP_|GRANT_REVOKED$)/;

// A new refusal in the API's own code has to reach the page of its route.
test('the pages keep up with the refusals in the API’s code', () => {
  const thrown = (...files) =>
    files.flatMap((file) =>
      [
        ...read(`../api/src/public/${file}`).matchAll(
          /PublicApiException\(\s*'([A-Z_]+)'/g,
        ),
      ].map((m) => m[1]),
    );
  for (const [files, ids] of [
    [
      [
        'checkouts.controller.ts',
        'live-checkouts.service.ts',
        'idempotency.ts',
      ],
      ['Checkouts.create', 'Checkouts.read'],
    ],
    [['pages.controller.ts'], ['Pages.page']],
    [
      ['tips.controller.ts', 'reads.ts'],
      ['Tips.list', 'Tips.read'],
    ],
    [
      ['events.controller.ts', 'reads.ts'],
      ['Events.list', 'Events.read'],
    ],
    [['payouts.controller.ts', 'reads.ts'], ['Payouts.list']],
    [['balance.controller.ts'], ['Balance.read']],
    [['me.controller.ts'], ['Me.me']],
  ])
    for (const code of new Set(thrown(...files)))
      if (!FOR_APPS.test(code))
        assert.ok(
          ids.some((id) => codes(id).includes(code)),
          `${code} from ${files[0]}`,
        );
  for (const operation of operations)
    for (const code of thrown('guards.ts', 'rate-limit.ts'))
      if (
        !FOR_APPS.test(code) &&
        !['NOT_FOUND', 'KEY_KIND_NOT_ALLOWED', 'INSUFFICIENT_SCOPE'].includes(
          code,
        )
      )
        assert.ok(
          codes(operation.operationId).includes(code),
          `${operation.operationId} ${code}`,
        );
  // Between them the pages show every code that isn't about apps.
  const all = new Set(operations.flatMap((o) => codes(o.operationId)));
  assert.deepEqual(
    PUBLIC_API_ERROR_CODES.filter((c) => !FOR_APPS.test(c) && !all.has(c)),
    [],
  );
});
